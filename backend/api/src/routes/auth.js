const router = require('express').Router();
const logger = require('../config/logger');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const { Op, UniqueConstraintError } = require('sequelize');
const { authenticate } = require('../middleware/auth');
const rateLimit = require('express-rate-limit');
const { sequelize, User, LawyerProfile, PhoneOtp, DesktopLink, DeviceToken } = require('../models');
const { isEmailConfigured, sendPasswordResetEmail, sendVerificationEmail } = require('../services/emailService');
const smsService = require('../services/smsService');
const { distributedRateLimit } = require('../middleware/distributedRateLimit');
const { disconnectUserSockets, disconnectSession } = require('../socket/io');
const { hashOf, revoke, signAccessToken } = require('../services/accessToken');
const twoFactor = require('../services/twoFactorService');
const {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  createVerificationCode,
  matchesVerificationCode,
} = require('../services/emailVerificationService');
const LEGAL_VERSION = '2026-08-13';
const productionMax = (value) => process.env.NODE_ENV === 'production' ? value : 1000;
const normalizedEmailKey = (req) => String(req.body?.email || '').trim().toLowerCase() || req.ip;
const normalizedPhoneKey = (req) => smsService.normalizePhone(req.body?.phone) || req.ip;
const loginAccountLimiter = distributedRateLimit({ prefix: 'login-account', windowSeconds: 15 * 60, max: productionMax(20), keyGenerator: normalizedEmailKey });
const phoneRequestLimiter = distributedRateLimit({ prefix: 'phone-request', windowSeconds: 60 * 60, max: productionMax(5), keyGenerator: normalizedPhoneKey });
const phoneVerifyLimiter = distributedRateLimit({ prefix: 'phone-verify', windowSeconds: 15 * 60, max: productionMax(10), keyGenerator: normalizedPhoneKey });
const forgotAccountLimiter = distributedRateLimit({ prefix: 'forgot-account', windowSeconds: 60 * 60, max: productionMax(5), keyGenerator: normalizedEmailKey });
const resetTokenLimiter = distributedRateLimit({ prefix: 'reset-token', windowSeconds: 60 * 60, max: productionMax(10), keyGenerator: (req) => req.body?.token || req.ip });
const resetCheckLimiter = distributedRateLimit({ prefix: 'reset-check-ip', windowSeconds: 60 * 60, max: productionMax(30), keyGenerator: (req) => req.ip });
const resendUserLimiter = distributedRateLimit({ prefix: 'resend-user', windowSeconds: 60 * 60, max: productionMax(5), keyGenerator: (req) => req.userId || req.ip });
const emailVerifyLimiter = distributedRateLimit({ prefix: 'email-verify-user', windowSeconds: 15 * 60, max: productionMax(10), keyGenerator: (req) => req.userId || req.ip });
// Счёт по человеку, а не по tempToken: повторный ввод пароля даёт новый tempToken и обнулял бы попытки
const twoFactorAccountLimiter = distributedRateLimit({ prefix: 'twofa-login', windowSeconds: 15 * 60, max: 10, keyGenerator: (req) => req.challenge.id });
router.use('/linkedin', require('./linkedin-auth'));

// Выделенный строгий лимит на ввод 2FA-кода — защита от перебора TOTP
// (по адресу считаем только неудачные: за одним адресом мобильной сети много людей).
const twoFactorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 10 : 100,
  skipSuccessfulRequests: true,
  message: { error: 'Слишком много попыток кода, попробуйте позже' },
});

// Лимитер на эндпоинты, рассылающие письма / перебираемые (register, forgot,
// resend). Считает ВСЕ попытки (не только неудачные) — общий /api/auth лимитер
// их пропускает из-за skipSuccessfulRequests → возможен email-бомбинг/enumeration.
const emailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 15 : 200,
  message: { error: 'Слишком много запросов, попробуйте позже' },
});

// Короткоживущий токен-вызов между «пароль верный» и «код 2FA верный»
const signTwoFactorChallenge = (user) => {
  return jwt.sign(
    { id: user.id, twofa: 'pending' },
    process.env.JWT_SECRET,
    { expiresIn: '5m' }
  );
};

const consumePhoneOtp = (phone, code, onValid) => sequelize.transaction(async (transaction) => {
  const otp = await PhoneOtp.findOne({ where: { phone }, transaction, lock: transaction.LOCK.UPDATE });
  if (!otp) return { status: 400, error: 'Сначала запросите код' };
  if (new Date(otp.expiresAt) < new Date()) {
    await otp.destroy({ transaction });
    return { status: 400, error: 'Код истёк, запросите новый' };
  }
  if (otp.attempts >= 5) {
    await otp.destroy({ transaction });
    return { status: 429, error: 'Слишком много попыток, запросите новый код' };
  }
  if (otp.code !== code) {
    otp.attempts += 1;
    if (otp.attempts >= 5) {
      await otp.destroy({ transaction });
      return { status: 429, error: 'Слишком много попыток, запросите новый код' };
    }
    await otp.save({ transaction });
    return { status: 400, error: 'Неверный код' };
  }
  const result = await onValid(transaction);
  if (result?.error) return result;
  await otp.destroy({ transaction });
  return { status: 200, result };
});

// POST /api/auth/register
router.post('/register', emailLimiter, async (req, res, next) => {
  try {
    const schema = Joi.object({
      email: Joi.string().trim().lowercase().email().max(254).required(),
      password: Joi.string().min(8).max(72).custom((password, helpers) => (
        Buffer.byteLength(password, 'utf8') <= 72 ? password : helpers.error('string.maxBytes')
      )).messages({ 'string.maxBytes': 'Пароль должен занимать не более 72 байт' }).required(),
      name: Joi.string().trim().min(2).max(100).required(),
      phone: Joi.string().trim().max(30).empty('').optional(),
      role: Joi.string().valid('client', 'lawyer').default('client'),
      specialization: Joi.string().trim().min(1).max(100).optional(),
      specializations: Joi.array().items(Joi.string().trim().min(1).max(100)).max(12).optional(),
      acceptedTerms: Joi.boolean().valid(true).required(),
      legalVersion: Joi.string().valid(LEGAL_VERSION).required(),
    });
    // Пароль ≥8 — усиление против подбора (было 6).

    const { error, value } = schema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    if (value.phone) {
      return res.status(400).json({
        error: 'Добавьте телефон после регистрации и подтвердите его кодом из SMS',
        code: 'PHONE_VERIFICATION_REQUIRED',
      });
    }

    const { specialization, specializations, phone: _rawPhone, acceptedTerms: _acceptedTerms, legalVersion, ...userData } = value;
    const raw = Array.isArray(specializations) && specializations.length
      ? specializations
      : (specialization ? [specialization] : []);
    const specs = [...new Set(raw.map((s) => String(s).trim()).filter(Boolean))].slice(0, 12);
    if (value.role === 'lawyer' && specs.length === 0) {
      return res.status(400).json({ error: 'Укажите хотя бы одну специализацию', code: 'SPECIALIZATION_REQUIRED' });
    }

    const user = await sequelize.transaction(async (transaction) => {
      const exists = await User.findOne({ where: { email: { [Op.iLike]: value.email } }, transaction });
      if (exists) {
        const conflict = new Error('Email уже зарегистрирован');
        conflict.status = 409;
        conflict.code = 'EMAIL_EXISTS';
        throw conflict;
      }
      const created = await User.create({
        ...userData,
        phone: null,
        legalAcceptedAt: new Date(),
        legalVersion,
      }, { transaction });

      if (value.role === 'lawyer') {
        await LawyerProfile.create({
          userId: created.id,
          specialization: specs[0],
          specializations: specs,
          price: 0,
          isAvailable: false,
          verificationStatus: 'draft',
        }, { transaction });
      }
      const verification = createVerificationCode(created.id, created.email);
      created.set(verification);
      await created.save({ transaction });
      return { created, verificationCode: verification.code };
    });

    let verificationDelivery = 'sent';
    try {
      const delivery = await sendVerificationEmail(user.created.email, user.verificationCode);
      if (delivery?.skipped) throw new Error('EMAIL_UNAVAILABLE');
    } catch (emailErr) {
      verificationDelivery = 'failed';
      logger.error('Failed to send verification email:', emailErr.message);
      await User.update({
        verificationToken: null,
        verificationTokenExpiry: null,
        verificationAttempts: 0,
        verificationSentAt: null,
      }, { where: { id: user.created.id, verificationToken: user.created.verificationToken } });
    }

    const token = signAccessToken(user.created);

    res.status(201).json({
      user: user.created.toJSON(),
      token,
      role: user.created.role,
      verificationRequired: true,
      verificationDelivery,
    });
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: err.message, code: err.code });
    if (err instanceof UniqueConstraintError) {
      const phoneConflict = err.errors?.some((item) => item.path === 'phone');
      return res.status(409).json(phoneConflict
        ? { error: 'Этот номер телефона уже используется', code: 'PHONE_EXISTS' }
        : { error: 'Email уже зарегистрирован', code: 'EMAIL_EXISTS' });
    }
    next(err);
  }
});

// ─── ВХОД/РЕГИСТРАЦИЯ ПО ТЕЛЕФОНУ (SMS-код) ──────────────────

// POST /api/auth/phone/request — запросить одноразовый код на номер
router.post('/phone/request', emailLimiter, phoneRequestLimiter, async (req, res, next) => {
  try {
    const phone = smsService.normalizePhone(req.body.phone);
    if (!phone) return res.status(400).json({ error: 'Неверный формат номера (пример: +998901234567)' });

    const code = String(crypto.randomInt(100000, 1000000)); // 6-значный, крипто-стойкий
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);  // 5 минут

    // Один активный код на номер: перезаписываем предыдущий.
    const existing = await PhoneOtp.findOne({ where: { phone } });
    if (existing) await existing.update({ code, expiresAt, attempts: 0 });
    else await PhoneOtp.create({ phone, code, expiresAt, attempts: 0 });

    const result = await smsService.sendSms(phone, `MaslaXat: код подтверждения ${code}. Действует 5 минут.`);

    // Если провайдер подключён, но отправка не удалась — не врём «отправлено».
    // Пусть клиент повторит (код уже сохранён; повтор перезапишет его).
    if (!result.sent && (process.env.NODE_ENV === 'production' || smsService.isConfigured())) {
      await PhoneOtp.destroy({ where: { phone, code } });
      return res.status(502).json({ error: 'Не удалось отправить SMS. Попробуйте ещё раз через минуту.' });
    }

    // В dev без реального SMS-провайдера возвращаем код, чтобы можно было тестировать.
    // В проде код НИКОГДА не возвращается — только реальная SMS.
    const devReturn = process.env.NODE_ENV !== 'production' && !smsService.isConfigured();
    res.json({ success: true, message: 'Код отправлен', ...(devReturn ? { devCode: code } : {}) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/phone/verify — проверить код: вход (номер есть) или регистрация клиента
router.post('/phone/verify', twoFactorLimiter, phoneVerifyLimiter, async (req, res, next) => {
  try {
    const phone = smsService.normalizePhone(req.body.phone);
    const code = String(req.body.code || '').trim();
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!phone || !code) return res.status(400).json({ error: 'Укажите номер и код' });

    let user;
    const consumed = await consumePhoneOtp(phone, code, async (transaction) => {
      user = await User.findOne({
        where: { phone, phoneVerifiedAt: { [Op.ne]: null } },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (user) return { user, created: false };
      // Код уже проверен под блокировкой, но не сжигаем его, пока клиент не
      // передал обязательные поля регистрации.
      if (name.length < 2) return { status: 400, error: 'Укажите имя для регистрации', needName: true };
      if (req.body.acceptedTerms !== true || req.body.legalVersion !== LEGAL_VERSION) {
        return { status: 400, error: 'Примите условия использования', needLegal: true };
      }
      const unverifiedHolder = await User.findOne({ where: { phone }, transaction, lock: transaction.LOCK.UPDATE });
      if (unverifiedHolder) {
        return {
          status: 409,
          error: 'Номер требует подтверждения из существующего аккаунта',
          code: 'PHONE_LINK_REQUIRED',
        };
      }
      const randomPassword = crypto.randomBytes(16).toString('hex');
      const genEmail = `${phone.replace(/\D/g, '')}@phone.maslaxat.uz`;
      user = await User.create({ name, phone, phoneVerifiedAt: new Date(), email: genEmail, role: 'client', password: randomPassword, isVerified: true, isActive: true, legalAcceptedAt: new Date(), legalVersion: LEGAL_VERSION }, { transaction });
      return { user, created: true };
    });
    if (consumed.error) {
      const { status, ...body } = consumed;
      return res.status(status).json(body);
    }
    const { created } = consumed.result;

    return issueFor(user, res, created ? 201 : 200, { created });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', loginAccountLimiter, async (req, res, next) => {
  try {
    const schema = Joi.object({
      email: Joi.string().email().required(),
      password: Joi.string().required(),
    });

    const { error, value } = schema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    // Вход — регистронезависимо по email (iLike), чтобы регистр не мешал входу.
    const user = await User.findOne({ where: { email: { [Op.iLike]: String(value.email).trim() } } });
    if (!user) {
      return res.status(401).json({ error: 'Неверный email или пароль' });
    }

    const isValid = await user.comparePassword(value.password);
    if (!isValid) {
      return res.status(401).json({ error: 'Неверный email или пароль' });
    }

    return issueFor(user, res);
  } catch (err) {
    next(err);
  }
});

// ─── Вход в программу для компьютера через сайт ─────────────────
// Программа показывает код и открывает сайт; юрист, уже вошедший любым способом (пароль, Google, Telegram, 2FA),
// подтверждает тот же код; программа забирает вход по секрету, который в адрес не попадает.
const DESKTOP_TTL = 10 * 60 * 1000;
const CODE_ABC = 'BCDFGHJKLMNPQRSTVWXZ23456789'; // без похожих 0/O, 1/I
const desktopStartLimiter = distributedRateLimit({ prefix: 'desktop-start', windowSeconds: 15 * 60, max: productionMax(20), keyGenerator: (req) => req.ip });
// за одним адресом бывает целый офис: до 10 минут опроса раз в 3 с на каждого входящего
const desktopPollLimiter = distributedRateLimit({ prefix: 'desktop-poll', windowSeconds: 15 * 60, max: productionMax(1200), keyGenerator: (req) => req.ip });
const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const userCodeOf = () => {
  const pick = () => Array.from(crypto.randomBytes(4), (b) => CODE_ABC[b % CODE_ABC.length]).join('');
  return `${pick()}-${pick()}`;
};

router.post('/desktop/start', desktopStartLimiter, async (req, res, next) => {
  try {
    await DesktopLink.destroy({ where: { expiresAt: { [Op.lt]: new Date(Date.now() - DESKTOP_TTL) } } }); // старые не копим
    const pollToken = crypto.randomBytes(32).toString('hex');
    const link = await DesktopLink.create({ userCode: userCodeOf(), pollHash: sha256(pollToken), expiresAt: new Date(Date.now() + DESKTOP_TTL) });
    return res.json({ userCode: link.userCode, pollToken, expiresIn: DESKTOP_TTL / 1000, interval: 3 });
  } catch (err) {
    if (err instanceof UniqueConstraintError) return res.status(503).json({ error: 'Попробуйте ещё раз' }); // совпал код: редкость
    return next(err);
  }
});

router.post('/desktop/approve', authenticate, async (req, res, next) => {
  try {
    if (req.user.role !== 'lawyer') return res.status(403).json({ error: 'Программа для компьютера — для юристов', code: 'NOT_LAWYER' });
    const code = String(req.body?.code || '').trim().toUpperCase();
    const [hit] = await DesktopLink.update({ userId: req.user.id, approvedAt: new Date() }, {
      where: { userCode: code, approvedAt: null, expiresAt: { [Op.gt]: new Date() } },
    });
    if (!hit) return res.status(410).json({ error: 'Код устарел или уже использован. Нажмите «Войти через браузер» в программе ещё раз.', code: 'CODE_GONE' });
    return res.json({ ok: true });
  } catch (err) { return next(err); }
});

router.post('/desktop/poll', desktopPollLimiter, async (req, res, next) => {
  try {
    const link = await DesktopLink.findOne({ where: { pollHash: sha256(req.body?.pollToken || '') } });
    if (!link || link.usedAt || link.expiresAt < new Date()) return res.status(410).json({ error: 'Код устарел', code: 'CODE_GONE' });
    if (!link.approvedAt) return res.status(202).json({ pending: true });
    const [taken] = await DesktopLink.update({ usedAt: new Date() }, { where: { id: link.id, usedAt: null } }); // вход выдаётся один раз
    if (!taken) return res.status(410).json({ error: 'Код устарел', code: 'CODE_GONE' });
    const user = await User.findByPk(link.userId);
    if (!user || user.role !== 'lawyer') return res.status(403).json({ error: 'Программа для компьютера — для юристов', code: 'NOT_LAWYER' });
    if (!user.isActive) return res.status(403).json({ error: 'Аккаунт заблокирован' });
    // второй шаг (2FA) юрист уже прошёл на сайте, когда входил туда
    return res.json({ user: user.toJSON(), token: signAccessToken(user), role: user.role });
  } catch (err) { return next(err); }
});

// POST /api/auth/login/2fa — второй шаг входа: проверка кода TOTP или резервного
const readChallenge = (req, res, next) => {
  const { tempToken, code } = req.body || {};
  if (!tempToken || !code) return res.status(400).json({ error: 'Требуется код' });
  try {
    req.challenge = jwt.verify(tempToken, process.env.JWT_SECRET);
  } catch (e) {
    return res.status(401).json({ error: 'Сессия входа истекла, войдите заново' });
  }
  if (req.challenge.twofa !== 'pending') return res.status(401).json({ error: 'Недействительный токен' });
  return next();
};
router.post('/login/2fa', twoFactorLimiter, readChallenge, twoFactorAccountLimiter, async (req, res, next) => {
  try {
    const { code } = req.body;
    // Под блокировкой: один резервный код в двух одновременных запросах даёт один вход
    const { user, error, status } = await sequelize.transaction(async (transaction) => {
      const found = await User.findByPk(req.challenge.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!found || !found.twoFactorEnabled) return { status: 401, error: 'Недействительный токен' };
      if (!found.isActive) return { status: 403, error: 'Аккаунт заблокирован' };
      if (twoFactor.verifyToken(found.twoFactorSecret, code)) return { user: found };
      const remaining = twoFactor.consumeBackupCode(found.twoFactorBackupCodes, code);
      if (!remaining) return { status: 400, error: 'Неверный код' };
      await found.update({ twoFactorBackupCodes: remaining }, { transaction });
      return { user: found };
    });
    if (error) return res.status(status).json({ error });

    const token = signAccessToken(user);
    res.json({ user: user.toJSON(), token, role: user.role });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout — завершить этот вход. Повтор и уже недействительный токен — тоже успех: человек вышел
router.post('/logout', async (req, res, next) => {
  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    let decoded;
    try { decoded = jwt.verify(token, process.env.JWT_SECRET); } catch { return res.json({ success: true }); }
    // Телефон перестаёт звонить этому человеку в том же запросе: после выхода прав на это уже нет
    const tokens = (Array.isArray(req.body?.devices) ? req.body.devices : []).filter((t) => typeof t === 'string').slice(0, 5);
    if (tokens.length && !decoded.twofa) await DeviceToken.destroy({ where: { token: tokens, userId: decoded.id } });
    await revoke(token, decoded.exp);
    disconnectSession(hashOf(token));
    return res.json({ success: true });
  } catch (err) { return next(err); }
});

// ─── СОЦ-ВХОД (fail-safe: без ключей провайдеры отключены) ───
const socialAuth = require('../services/socialAuthService');
const telegramBot = require('../services/telegramBot');

// GET /api/auth/social/config — какие провайдеры включены (для показа кнопок)
router.get('/social/config', (req, res) => {
  res.json(socialAuth.config());
});

// Общий помощник: выдать токен для найденного/созданного пользователя
function issueFor(user, res, status = 200, extra = {}) {
  if (!user.isActive) {
    return res.status(403).json({ error: 'Аккаунт заблокирован' });
  }
  if (user.twoFactorEnabled) {
    return res.status(status).json({
      twoFactorRequired: true,
      tempToken: signTwoFactorChallenge(user),
      ...extra,
    });
  }
  const token = signAccessToken(user);
  return res.status(status).json({ user: user.toJSON(), token, role: user.role, ...extra });
}

// Новый человек из соц-входа. Юрист сразу получает черновик анкеты и заполняет её в кабинете:
// в каталоге его нет, пока анкету не проверит администратор.
const createSocialUser = (fields, role) => sequelize.transaction(async (transaction) => {
  const user = await User.create({
    ...fields,
    role: role === 'lawyer' ? 'lawyer' : 'client',
    isVerified: true,
    password: crypto.randomBytes(24).toString('hex'),
    legalAcceptedAt: new Date(),
    legalVersion: LEGAL_VERSION,
  }, { transaction });
  if (user.role === 'lawyer') {
    await LawyerProfile.create({ userId: user.id, specialization: 'Не указана', specializations: [], price: 0, isAvailable: false, verificationStatus: 'draft' }, { transaction });
  }
  return user;
});

// Найти человека по номеру у провайдера, затем по подтверждённой почте; иначе создать клиента или юриста.
// null — аккаунта нет, а условия не приняты.
async function socialUser(idField, data, body, retry = true) {
  let user = await User.findOne({ where: { [idField]: data[idField] } });
  if (user) return user;
  user = await User.findOne({ where: { email: data.email } });
  if (user) {
    if (user.role === 'admin') throw Object.assign(new Error('ADMIN_LINK'), { adminLink: true }); // к администратору по одной почте не привязываем
    // Почту этого аккаунта никто не подтверждал: его мог завести посторонний на чужой адрес.
    // Настоящий владелец пришёл через провайдера — прежний пароль, сессии и 2FA больше не действуют.
    if (!user.isVerified) {
      user.password = crypto.randomBytes(24).toString('hex');
      user.passwordChangedAt = new Date();
      user.twoFactorEnabled = false;
      user.twoFactorSecret = null;
      user.twoFactorBackupCodes = [];
      user.isVerified = true;
    }
    if (!user[idField]) user[idField] = data[idField];
    if (user.changed()) await user.save();
    return user;
  }
  if (body.acceptedTerms !== true || body.legalVersion !== LEGAL_VERSION) return null;
  try {
    return await createSocialUser({ email: data.email, name: data.name, avatar: data.avatar || null, [idField]: data[idField] }, body.role);
  } catch (err) {
    if (retry && err instanceof UniqueConstraintError) return socialUser(idField, data, body, false); // второй такой же запрос успел раньше
    throw err;
  }
}

const socialError = (err, res, next) => (err.adminLink ? res.status(403).json({ error: 'Войдите по email и паролю' }) : next(err));

// Вход через Google из приложения. Google не пускает вход во встроенном окне, поэтому приложение открывает страницу сайта
// в системном браузере и держит у себя verifier; страница присылает сюда accessToken и sha256(verifier), получает одноразовый код
// на 2 минуты и отдаёт его приложению ссылкой emaslaxat://. Токен в адрес не попадает, а код без verifier бесполезен.
const googleApp = require('../services/oauthTransactionStore');
const isHex64 = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);

// POST /api/auth/google/app-code — { accessToken, challenge } → { code }
router.post('/google/app-code', async (req, res, next) => {
  try {
    if (!socialAuth.googleEnabled()) return res.status(503).json({ error: 'Вход через Google недоступен' });
    if (!isHex64(req.body.challenge)) return res.status(400).json({ error: 'Начните вход в приложении заново' });
    const data = await socialAuth.verifyGoogleAccessToken(req.body.accessToken);
    if (!data) return res.status(401).json({ error: 'Не удалось подтвердить аккаунт Google' });
    const code = crypto.randomBytes(32).toString('base64url');
    await googleApp.put('google-app', code, { data, challenge: req.body.challenge }, 120);
    return res.json({ code });
  } catch (err) {
    return next(err);
  }
});

// Код из ссылки + verifier этой попытки → данные Google; null — код чужой, истёк или уже использован
async function googleFromApp({ appCode, verifier }) {
  if (typeof appCode !== 'string' || typeof verifier !== 'string' || verifier.length > 200) return null;
  const ticket = await googleApp.consume('google-app', appCode);
  // challenge проверен при записи (64 hex), hash тоже 64 hex — длины равны
  return ticket && crypto.timingSafeEqual(Buffer.from(ticket.challenge), Buffer.from(googleApp.hash(verifier))) ? ticket.data : null;
}

// POST /api/auth/google — вход по Google: { accessToken } из своего окна, { credential } (ID-token) или { appCode, verifier } из приложения
router.post('/google', async (req, res, next) => {
  try {
    if (!socialAuth.googleEnabled()) return res.status(503).json({ error: 'Вход через Google недоступен' });
    if (req.body.appCode) {
      const fromApp = await googleFromApp(req.body);
      if (!fromApp) return res.status(400).json({ error: 'Вход через Google устарел. Нажмите «Продолжить с Google» ещё раз' });
      req.body.accessToken = undefined;
      req.body.credential = undefined;
      const user = await socialUser('googleId', fromApp, req.body);
      if (!user) return res.status(400).json({ error: 'Примите условия использования', needLegal: true });
      return issueFor(user, res);
    }
    const data = req.body.accessToken
      ? await socialAuth.verifyGoogleAccessToken(req.body.accessToken)
      : await socialAuth.verifyGoogleToken(req.body.credential);
    if (!data) return res.status(401).json({ error: 'Не удалось подтвердить аккаунт Google' });
    const user = await socialUser('googleId', data, req.body);
    if (!user) return res.status(400).json({ error: 'Примите условия использования', needLegal: true });
    return issueFor(user, res);
  } catch (err) {
    socialError(err, res, next);
  }
});

// POST /api/auth/apple — вход по id_token Sign in with Apple.
// user (имя) Apple отдаёт браузеру только при первом входе и без подписи, поэтому берём из него только имя.
router.post('/apple', async (req, res, next) => {
  try {
    if (!socialAuth.appleEnabled()) return res.status(503).json({ error: 'Вход через Apple недоступен' });
    const data = await socialAuth.verifyAppleToken(req.body.idToken, req.body.nonce);
    if (!data) return res.status(401).json({ error: 'Не удалось подтвердить аккаунт Apple' });
    const known = await User.findOne({ where: { appleId: data.appleId } });
    if (known) return issueFor(known, res);
    if (!data.email) return res.status(400).json({ error: 'Apple не передала почту. Войдите другим способом' });
    const part = (value) => (typeof value === 'string' ? value.trim().slice(0, 50) : '');
    const { firstName, lastName } = req.body.user?.name || {};
    const name = [part(firstName), part(lastName)].filter(Boolean).join(' ') || data.email.split('@')[0];
    const user = await socialUser('appleId', { ...data, name }, req.body);
    if (!user) return res.status(400).json({ error: 'Примите условия использования', needLegal: true });
    return issueFor(user, res);
  } catch (err) {
    socialError(err, res, next);
  }
});

// POST /api/auth/telegram — вход по данным окна Telegram или мини-приложения ({ initData })
router.post('/telegram', async (req, res, next) => {
  try {
    if (!socialAuth.telegramEnabled()) return res.status(503).json({ error: 'Вход через Telegram недоступен' });
    const { acceptedTerms, legalVersion, role, initData, ...telegramPayload } = req.body; // подпись Telegram считается только по его полям
    const data = initData ? socialAuth.verifyTelegramApp(initData) : socialAuth.verifyTelegramAuth(telegramPayload);
    if (!data) return res.status(401).json({ error: 'Не удалось подтвердить аккаунт Telegram' });

    const user = await socialUser('telegramId', { ...data, email: `tg${data.telegramId}@telegram.local` }, { acceptedTerms, legalVersion, role });
    // Мини-приложение при открытии само спрашивает, знаем ли мы человека: «ещё нет» для него не ошибка
    if (!user) return res.status(initData ? 200 : 400).json({ error: 'Примите условия использования', needLegal: true });
    if (user.telegramBlockedAt) await user.update({ telegramBlockedAt: null }); // вошёл через Telegram — снова пробуем писать
    return issueFor(user, res);
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/telegram/link — привязать Telegram к своему аккаунту: вход одной кнопкой и уведомления от бота
router.post('/telegram/link', authenticate, async (req, res, next) => {
  try {
    const { initData, ...payload } = req.body;
    const data = initData ? socialAuth.verifyTelegramApp(initData) : socialAuth.verifyTelegramAuth(payload);
    if (!data) return res.status(400).json({ error: 'Не удалось подтвердить аккаунт Telegram' });
    return res.json({ user: (await telegramBot.bind(req.userId, data.telegramId)).toJSON() });
  } catch (err) {
    return err.refused ? res.status(err.status).json({ error: err.message }) : next(err);
  }
});

// DELETE /api/auth/telegram/link — отключить Telegram от аккаунта
router.delete('/telegram/link', authenticate, async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    // Вошёл через Telegram, другого входа нет: отключим — и человек не попадёт в свой кабинет
    if (/@telegram\.local$/.test(user.email) && !user.googleId && !user.appleId) return res.status(409).json({ error: 'Это ваш единственный вход. Выключите уведомления, если они не нужны' });
    await user.update({ telegramId: null, telegramBlockedAt: null });
    return res.json({ user: user.toJSON() });
  } catch (err) {
    return next(err);
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, {
      include: req.userRole === 'lawyer' ? [{ model: LawyerProfile, as: 'profile' }] : [],
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/phone/confirm — подтвердить телефон ЗАЛОГИНЕННОМУ пользователю
// (в отличие от /phone/verify, который логинит/регистрирует). Привязывает номер к
// текущему аккаунту и ставит isVerified=true. Дедуп: номер не должен быть у другого.
router.post('/phone/confirm', authenticate, phoneVerifyLimiter, async (req, res, next) => {
  try {
    const phone = smsService.normalizePhone(req.body.phone);
    const code = String(req.body.code || '').trim();
    if (!phone || !code) return res.status(400).json({ error: 'Укажите номер и код' });

    let user;
    const consumed = await consumePhoneOtp(phone, code, async (transaction) => {
      const candidates = await User.findAll({
        where: { [Op.or]: [{ id: req.userId }, { phone }] },
        order: [['id', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      user = candidates.find((candidate) => candidate.id === req.userId);
      const taken = candidates.find((candidate) => candidate.phone === phone && candidate.id !== req.userId);
      if (taken && taken.id !== req.userId) {
        if (taken.phoneVerifiedAt) return { status: 409, error: 'Этот номер уже используется другим аккаунтом' };
        taken.phone = null;
        await taken.save({ transaction });
      }
      if (!user) return { status: 404, error: 'Пользователь не найден' };
      user.phone = phone;
      user.phoneVerifiedAt = new Date();
      user.isVerified = true;
      await user.save({ transaction });
      return { user };
    });
    if (consumed.error) return res.status(consumed.status).json({ error: consumed.error });

    res.json({ success: true, user: user.toJSON() });
  } catch (err) {
    if (err instanceof UniqueConstraintError) {
      return res.status(409).json({
        error: 'Этот номер уже используется другим аккаунтом',
        code: 'PHONE_EXISTS',
      });
    }
    next(err);
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', emailLimiter, forgotAccountLimiter, async (req, res, next) => {
  try {
    if (!isEmailConfigured()) {
      return res.status(503).json({ error: 'Отправка email временно недоступна. Обратитесь в поддержку.', code: 'EMAIL_UNAVAILABLE' });
    }
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'Email обязателен' });
    }

    const user = await User.findOne({ where: { email: { [Op.iLike]: String(email).trim() } } });

    // Always return success to avoid leaking user existence
    if (!user) {
      return res.json({ message: 'Если аккаунт существует, вы получите письмо для сброса пароля' });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetToken = resetToken;
    user.resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();

    // Отправляем письмо fire-and-forget — не ждём, чтобы время ответа не
    // отличалось для существующего/несуществующего email (тайминг-энумерация).
    sendPasswordResetEmail(email, resetToken).catch((emailErr) => {
      logger.error('Failed to send reset email:', emailErr.message);
    });

    res.json({ message: 'Если аккаунт существует, вы получите письмо для сброса пароля' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password/check — жива ли ссылка, до ввода пароля. Токен не расходует.
// POST, а не GET: токен не попадает в логи адресов.
router.post('/reset-password/check', resetCheckLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const user = token && await User.findOne({
      where: { resetToken: token, resetTokenExpiry: { [Op.gt]: new Date() } },
      attributes: ['id'],
    });
    res.json({ valid: Boolean(user) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', resetTokenLimiter, async (req, res, next) => {
  try {
    const schema = Joi.object({
      token: Joi.string().required(),
      password: Joi.string().min(8).required(),
    });

    const { error, value } = schema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const changed = await sequelize.transaction(async (transaction) => {
      const user = await User.findOne({
        where: { resetToken: value.token, resetTokenExpiry: { [Op.gt]: new Date() } },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) return false;
      user.password = value.password;
      user.resetToken = null;
      user.resetTokenExpiry = null;
      user.passwordChangedAt = new Date();
      await user.save({ transaction });
      return user;
    });
    if (!changed) return res.status(400).json({ error: 'Недействительная или просроченная ссылка для сброса', code: 'RESET_TOKEN_INVALID' });
    disconnectUserSockets(changed.id);

    // Сразу входим, тем же путём, что обычный вход: блокировка и 2FA действуют.
    return issueFor(changed, res, 200, { message: 'Пароль успешно изменён' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-email — подтверждение коротким кодом из письма.
router.post('/verify-email', authenticate, emailVerifyLimiter, async (req, res, next) => {
  try {
    const { error, value } = Joi.object({ code: Joi.string().pattern(/^\d{6}$/).required() }).validate(req.body);
    if (error) return res.status(400).json({ error: 'Введите 6-значный код', code: 'OTP_INVALID' });

    const result = await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(req.userId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user) return { status: 404, error: 'Пользователь не найден' };
      if (user.isVerified) return { status: 200, user };
      if (!user.verificationToken || !user.verificationTokenExpiry
        || new Date(user.verificationTokenExpiry) <= new Date()) {
        user.verificationToken = null;
        user.verificationTokenExpiry = null;
        user.verificationSentAt = null;
        await user.save({ transaction });
        return { status: 400, error: 'Код истёк. Запросите новый код.', code: 'OTP_EXPIRED' };
      }
      if ((user.verificationAttempts || 0) >= OTP_MAX_ATTEMPTS) {
        return { status: 429, error: 'Слишком много попыток. Запросите новый код.', code: 'OTP_ATTEMPTS_EXCEEDED' };
      }
      if (!matchesVerificationCode(user, value.code)) {
        user.verificationAttempts = (user.verificationAttempts || 0) + 1;
        if (user.verificationAttempts >= OTP_MAX_ATTEMPTS) {
          user.verificationToken = null;
          user.verificationTokenExpiry = null;
          user.verificationSentAt = null;
        }
        await user.save({ transaction });
        return user.verificationAttempts >= OTP_MAX_ATTEMPTS
          ? { status: 429, error: 'Слишком много попыток. Запросите новый код.', code: 'OTP_ATTEMPTS_EXCEEDED' }
          : { status: 400, error: 'Неверный код', code: 'OTP_INVALID' };
      }
      user.isVerified = true;
      user.verificationToken = null;
      user.verificationTokenExpiry = null;
      user.verificationAttempts = 0;
      user.verificationSentAt = null;
      await user.save({ transaction });
      return { status: 200, user };
    });

    if (result.error) return res.status(result.status).json({ error: result.error, code: result.code });
    return res.json({ message: 'Email успешно подтверждён', user: result.user.toJSON() });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/verify-email/:token — временная совместимость со старыми письмами.
router.get('/verify-email/:token', async (req, res, next) => {
  try {
    const verified = await sequelize.transaction(async (transaction) => {
      const user = await User.findOne({
        where: {
          verificationToken: req.params.token,
          verificationTokenExpiry: { [Op.gt]: new Date() },
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) return false;
      user.isVerified = true;
      user.verificationToken = null;
      user.verificationTokenExpiry = null;
      user.verificationAttempts = 0;
      user.verificationSentAt = null;
      await user.save({ transaction });
      return true;
    });

    if (!verified) {
      return res.status(400).json({ error: 'Недействительная или просроченная ссылка подтверждения' });
    }

    res.json({ message: 'Email успешно подтверждён' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/resend-verification
router.post('/resend-verification', emailLimiter, authenticate, resendUserLimiter, async (req, res, next) => {
  try {
    const tokenState = await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(req.userId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user) return { status: 404, error: 'Пользователь не найден' };
      if (user.isVerified) return { status: 400, error: 'Email уже подтверждён' };

      const elapsed = user.verificationSentAt ? Date.now() - new Date(user.verificationSentAt).getTime() : Infinity;
      if (elapsed < OTP_RESEND_COOLDOWN_MS) {
        return {
          status: 429,
          error: 'Новый код можно запросить через минуту',
          code: 'OTP_RESEND_COOLDOWN',
          retryAfter: Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000),
        };
      }
      const verification = createVerificationCode(user.id, user.email);
      user.set(verification);
      await user.save({ transaction });
      return { email: user.email, ...verification };
    });
    if (tokenState.error) {
      if (tokenState.retryAfter) res.set('Retry-After', String(tokenState.retryAfter));
      return res.status(tokenState.status).json({ error: tokenState.error, code: tokenState.code, retryAfter: tokenState.retryAfter });
    }

    try {
      const delivery = await sendVerificationEmail(tokenState.email, tokenState.code);
      if (delivery?.skipped) throw new Error('EMAIL_UNAVAILABLE');
    } catch (emailError) {
      if (emailError.message !== 'EMAIL_UNAVAILABLE') {
        logger.error('Failed to resend verification email:', emailError.message);
      }
      await User.update({
        verificationToken: null,
        verificationTokenExpiry: null,
        verificationAttempts: 0,
        verificationSentAt: null,
      }, { where: { id: req.userId, verificationToken: tokenState.verificationToken } });
      return res.status(503).json({ error: 'Отправка email временно недоступна', code: 'EMAIL_UNAVAILABLE' });
    }

    res.json({ message: 'Новый код отправлен', retryAfter: 60 });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

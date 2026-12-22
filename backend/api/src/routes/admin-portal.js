const router = require('express').Router();
const { Op } = require('sequelize');
const fs = require('fs');
const {
  sequelize, User, LawyerProfile, LawyerExperience, LawyerEducation, LawyerCertificate,
  LawyerProfileStatusHistory, Consultation, Review, Specialization, SupportTicket,
  Promo, PromoRedemption, AdminEvent, Subscription, LawyerDocument, Withdrawal, Payment, FinancialEvent, ConsultationMeeting, MeetingEvent, ZoomConnection,
} = require('../models');
const { authenticate, authorize } = require('../middleware/auth');
const { recomputeLawyerRating } = require('../services/ratingService');
const { withLawyerCounts } = require('../services/specializationStats');
const notifications = require('../services/notificationService');
const { computeProfileCompleteness } = require('../services/lawyerProfileCompleteness');
const { disconnectUserSockets } = require('../socket/io');
const { setPlan } = require('../services/subscriptionService');
const promoService = require('../services/promoService');

const PLAN_CODES = ['basic', 'pro'];

// All routes require admin authentication
router.use(authenticate, authorize('admin'));

// ─── RECENT ACTIVITY ────────────────────────────────────────

// GET /activity/recent — recent platform activity
router.get('/activity/recent', async (req, res, next) => {
  try {
    const { limit = 10 } = req.query;

    // Gather recent consultations as activity
    const recentConsultations = await Consultation.findAll({
      include: [
        { model: User, as: 'client', attributes: ['id', 'name'] },
        { model: User, as: 'lawyer', attributes: ['id', 'name'] },
      ],
      order: [['createdAt', 'DESC']],
      limit: parseInt(limit),
    });

    // Текст и дату собирает фронт по текущему языку: раньше бэкенд отдавал готовые
    // русские строки и дату 'ru-RU', и админ с UZ/EN интерфейсом всё равно видел
    // «Новый юрист: …» и «12 авг.». Отсюда — только данные.
    const STATUS_TO_TYPE = {
      pending: 'consultation_pending',
      accepted: 'consultation_accepted',
      completed: 'consultation_completed',
      cancelled: 'consultation_cancelled',
    };

    const activity = recentConsultations.map((c) => ({
      type: STATUS_TO_TYPE[c.status] || 'consultation_other',
      status: c.status,
      clientName: c.client?.name || null,
      lawyerName: c.lawyer?.name || null,
      userName: c.client?.name || null,
      createdAt: c.createdAt,
      ts: new Date(c.createdAt).getTime(), // сырой timestamp для сортировки
    }));

    // Also add recent user registrations
    const recentUsers = await User.findAll({
      order: [['createdAt', 'DESC']],
      limit: 5,
      attributes: ['id', 'name', 'role', 'createdAt'],
    });

    recentUsers.forEach((u) => {
      activity.push({
        type: 'user_registration',
        role: u.role,
        userName: u.name,
        createdAt: u.createdAt,
        ts: new Date(u.createdAt).getTime(),
      });
    });

    // Sort by raw timestamp (newest first) — раньше сортировали по локализованной строке (NaN)
    activity.sort((a, b) => b.ts - a.ts);

    // ts — служебное поле для сортировки, наружу не отдаём
    res.json(activity.slice(0, parseInt(limit)).map(({ ts, ...rest }) => rest));
  } catch (err) {
    next(err);
  }
});

// ─── USERS MANAGEMENT ───────────────────────────────────────

// GET /users — list all users
router.get('/users', async (req, res, next) => {
  try {
    const { role, search, page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    const where = {};
    if (role) where.role = role;
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } },
      ];
    }

    // Счётчики считаем по ВСЕЙ таблице, а не по выданной странице: KPI-карточки
    // на фронте раньше брались из users.length и при limit=50 показывали «Всего: 50».
    const [{ count, rows }, all, clients, lawyers, blocked] = await Promise.all([
      User.findAndCountAll({
        where,
        attributes: ['id', 'name', 'email', 'role', 'isActive', 'isVerified', 'twoFactorEnabled', 'createdAt'],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset,
      }),
      User.count(),
      User.count({ where: { role: 'client' } }),
      User.count({ where: { role: 'lawyer' } }),
      User.count({ where: { isActive: false } }),
    ]);

    res.json({
      users: rows,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
      counts: { all, clients, lawyers, blocked },
    });
  } catch (err) {
    next(err);
  }
});

// GET /users/:id — user details
router.get('/users/:id', async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id, {
      include: [{ model: LawyerProfile, as: 'profile' }],
    });
    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }
    res.json(user);
  } catch (err) {
    next(err);
  }
});

// POST /users/:id/reset-link — одноразовая ссылка сброса пароля, когда почта не доходит.
// Пароли админ не видит (их нет: только хеш). Ссылку он передаёт человеку сам, по телефону или в Telegram.
// Риск: кто получил ссылку, тот войдёт в аккаунт. Поэтому 30 минут, одна, человек получает уведомление,
// выдача пишется в журнал, а на админа ссылку выдать нельзя. 2FA и блокировка действуют и после неё.
router.post('/users/:id/reset-link', async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    if (user.role === 'admin') return res.status(403).json({ error: 'Администратору ссылку не выдаём' });
    const token = require('crypto').randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await user.update({ resetToken: token, resetTokenExpiry: expiresAt });
    require('../config/logger').info('admin reset link issued', { adminId: req.userId, userId: user.id });
    await AdminEvent.create({ adminId: req.userId, action: 'user.resetLink', targetType: 'user', targetId: user.id });
    await notifications.createNotification(user.id, 'password_reset_link', 'Ссылка для смены пароля',
      'Администратор выдал ссылку для смены пароля. Если вы её не просили, напишите в поддержку.', {});
    res.json({ url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${token}`, expiresAt });
  } catch (err) {
    next(err);
  }
});

// POST /users/:id/reset-2fa — человек потерял и телефон, и резервные коды. Пароль остаётся, прежние входы заканчиваются.
// Риск: вместе со ссылкой смены пароля это полный доступ к аккаунту. Поэтому журнал, уведомление человеку, и не для админов.
router.post('/users/:id/reset-2fa', async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    if (user.role === 'admin') return res.status(403).json({ error: 'Администратору двухэтапный вход не сбрасываем' });
    if (!user.twoFactorEnabled) return res.status(409).json({ error: 'Двухэтапный вход уже выключен' });
    await sequelize.transaction(async (transaction) => {
      await user.update({ twoFactorEnabled: false, twoFactorSecret: null, twoFactorBackupCodes: [], passwordChangedAt: new Date() }, { transaction });
      await AdminEvent.create({ adminId: req.userId, action: 'user.reset2fa', targetType: 'user', targetId: user.id }, { transaction });
    });
    disconnectUserSockets(user.id);
    await notifications.createNotification(user.id, 'two_factor_reset', 'Двухэтапный вход выключен',
      'Его выключил администратор. Если вы не просили, смените пароль и напишите в поддержку. Включить снова можно в настройках.', {});
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// PUT /users/:id/status — toggle active/blocked
router.put('/users/:id/status', async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    user.isActive = req.body.status === 'active';
    await user.save();
    if (!user.isActive) disconnectUserSockets(user.id);

    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
});

// ─── LAWYERS MANAGEMENT ─────────────────────────────────────

// GET /lawyers — list all lawyers with profiles
router.get('/lawyers', async (req, res, next) => {
  try {
    const { verified, status, search, page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    const where = { role: 'lawyer' };
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } },
      ];
    }
    // Фильтр по статусу модерации (на профиле). status — основной параметр
    // (pending/approved/rejected); verified=true/false оставлен для совместимости.
    const profileWhere = {};
    if (['draft', 'pending_review', 'approved', 'rejected', 'suspended'].includes(status)) {
      profileWhere.verificationStatus = status;
    } else if (verified === 'true') {
      profileWhere.verificationStatus = 'approved';
    } else if (verified === 'false') {
      profileWhere.verificationStatus = 'pending_review';
    }

    // Счётчики очереди модерации — по всей таблице, а не по текущей странице.
    const [{ count, rows }, all, approved, pending, rejected] = await Promise.all([
      User.findAndCountAll({
        where,
        include: [{
          model: LawyerProfile,
          as: 'profile',
          where: Object.keys(profileWhere).length ? profileWhere : undefined,
          required: Object.keys(profileWhere).length > 0,
        }],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset,
      }),
      User.count({ where: { role: 'lawyer' } }),
      LawyerProfile.count({ where: { verificationStatus: 'approved' } }),
      LawyerProfile.count({ where: { verificationStatus: 'pending_review' } }),
      LawyerProfile.count({ where: { verificationStatus: 'rejected' } }),
    ]);

    const lawyers = await Promise.all(rows.map(async (lawyer) => ({
      ...lawyer.toJSON(),
      profileCompleteness: await computeProfileCompleteness(lawyer.id),
    })));

    res.json({
      lawyers,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
      counts: { all, approved, pending, rejected },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/lawyers/:id/moderation', async (req, res, next) => {
  try {
    const lawyer = await User.findOne({
      where: { id: req.params.id, role: 'lawyer' },
      attributes: ['id', 'name', 'email', 'phone', 'avatar', 'isVerified', 'isActive'],
      include: [
        { model: LawyerProfile, as: 'profile' },
        { model: LawyerExperience, as: 'lawyerExperiences', separate: true, order: [['displayOrder', 'ASC']] },
        { model: LawyerEducation, as: 'lawyerEducations', separate: true, order: [['displayOrder', 'ASC']] },
        { model: LawyerCertificate, as: 'lawyerCertificates', separate: true, order: [['displayOrder', 'ASC']] },
        { model: LawyerDocument, as: 'lawyerDocuments', separate: true, attributes: ['id', 'type', 'name', 'mimeType', 'size', 'verifiedAt', 'createdAt'] },
      ],
    });
    if (!lawyer?.profile) return res.status(404).json({ error: 'Юрист не найден' });
    const history = await LawyerProfileStatusHistory.findAll({
      where: { lawyerProfileId: lawyer.profile.id },
      include: [{ model: User, as: 'actor', attributes: ['id', 'name', 'role'] }],
      order: [['createdAt', 'DESC']],
    });
    return res.json({ lawyer, history, completeness: await computeProfileCompleteness(lawyer.id) });
  } catch (error) {
    return next(error);
  }
});

// POST /lawyers/:id/approve — approve lawyer verification
router.post('/lawyers/:id/approve', async (req, res, next) => {
  try {
    const user = await User.findOne({
      where: { id: req.params.id, role: 'lawyer' },
      include: [{ model: LawyerProfile, as: 'profile' }],
    });
    if (!user || !user.profile) {
      return res.status(404).json({ error: 'Юрист не найден' });
    }

    if (!['pending_review', 'pending'].includes(user.profile.verificationStatus)) return res.status(409).json({ error: 'Профиль не ожидает проверки' });
    await sequelize.transaction(async (transaction) => {
      const profile = await LawyerProfile.findByPk(user.profile.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!['pending_review', 'pending'].includes(profile.verificationStatus)) throw Object.assign(new Error('STALE_MODERATION'), { status: 409 });
      const completeness = await computeProfileCompleteness(user.id, { transaction });
      if (!completeness.complete) throw Object.assign(new Error('PROFILE_INCOMPLETE'), { status: 400, missing: completeness.missing });
      const fromStatus = profile.verificationStatus;
      profile.verificationStatus = 'approved';
      profile.rejectionReason = null;
      profile.isAvailable = true;
      profile.schedulePolicyAcceptedAt = new Date();
      await profile.save({ transaction });
      // Публично подтверждаем только те файлы, которые существовали в момент
      // решения администратора; последующие загрузки не наследуют доверие автоматически.
      await LawyerDocument.update(
        { verifiedAt: new Date(), verifiedBy: req.userId },
        { where: { userId: user.id, verifiedAt: null }, transaction },
      );
      await LawyerProfileStatusHistory.create({
        lawyerProfileId: profile.id, actorUserId: req.userId,
        fromStatus, toStatus: 'approved', metadata: { source: 'admin_review' },
      }, { transaction });
    });
    disconnectUserSockets(user.id);

    // Уведомляем юриста об одобрении (fail-safe: ошибка уведомления не валит запрос)
    try {
      await notifications.createNotification(
        user.id,
        'verification',
        'Профиль одобрен',
        'Поздравляем! Ваш профиль прошёл проверку — теперь вы видны клиентам в каталоге.',
      );
    } catch (e) { /* notification is best-effort */ }

    await user.reload({ include: [{ model: LawyerProfile, as: 'profile' }] });
    res.json({ success: true, message: 'Юрист одобрен', user });
  } catch (err) {
    if (err.message === 'PROFILE_INCOMPLETE') return res.status(400).json({ error: 'Профиль юриста заполнен не полностью', missing: err.missing });
    if (err.status) return res.status(err.status).json({ error: 'Решение уже принято другим администратором' });
    next(err);
  }
});

// POST /lawyers/:id/reject — reject lawyer (с причиной)
router.post('/lawyers/:id/reject', async (req, res, next) => {
  try {
    const reason = (req.body && typeof req.body.reason === 'string') ? req.body.reason.trim().slice(0, 500) : '';
    if (!reason) return res.status(400).json({ error: 'Укажите причину отклонения' });
    const user = await User.findOne({
      where: { id: req.params.id, role: 'lawyer' },
      include: [{ model: LawyerProfile, as: 'profile' }],
    });
    if (!user || !user.profile) {
      return res.status(404).json({ error: 'Юрист не найден' });
    }

    if (!['pending_review', 'pending'].includes(user.profile.verificationStatus)) return res.status(409).json({ error: 'Профиль не ожидает проверки' });
    await sequelize.transaction(async (transaction) => {
      const profile = await LawyerProfile.findByPk(user.profile.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!['pending_review', 'pending'].includes(profile.verificationStatus)) throw Object.assign(new Error('STALE_MODERATION'), { status: 409 });
      const fromStatus = profile.verificationStatus;
      profile.verificationStatus = 'rejected';
      profile.rejectionReason = reason;
      profile.isAvailable = false;
      await profile.save({ transaction });
      await LawyerProfileStatusHistory.create({
        lawyerProfileId: profile.id, actorUserId: req.userId,
        fromStatus, toStatus: 'rejected', reason, metadata: { source: 'admin_review' },
      }, { transaction });
    });
    disconnectUserSockets(user.id);

    try {
      await notifications.createNotification(
        user.id,
        'verification',
        'Профиль отклонён',
        reason
          ? `Профиль не прошёл проверку: ${reason}. Исправьте и подайте снова.`
          : 'Профиль не прошёл проверку. Проверьте данные и документы и подайте снова.',
      );
    } catch (e) { /* notification is best-effort */ }

    await user.reload({ include: [{ model: LawyerProfile, as: 'profile' }] });
    res.json({ success: true, message: 'Юрист отклонён', user });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: 'Решение уже принято другим администратором' });
    next(err);
  }
});

// GET /lawyers/:id/verification-documents — верификационные документы юриста (для проверки)
router.get('/lawyers/:id/verification-documents', async (req, res, next) => {
  try {
    const docs = await LawyerDocument.findAll({
      where: { userId: req.params.id },
      attributes: ['id', 'type', 'name', 'mimeType', 'size', 'verifiedAt', 'createdAt'],
      order: [['createdAt', 'DESC']],
    });
    res.json({ documents: docs });
  } catch (err) {
    next(err);
  }
});

router.patch('/lawyers/:id/verification-documents/:docId/verify', async (req, res, next) => {
  try {
    const doc = await LawyerDocument.findOne({ where: { id: req.params.docId, userId: req.params.id } });
    if (!doc) return res.status(404).json({ error: 'Документ не найден' });
    await doc.update({ verifiedAt: doc.verifiedAt || new Date(), verifiedBy: req.userId });
    return res.json({ document: { id: doc.id, type: doc.type, verifiedAt: doc.verifiedAt } });
  } catch (error) {
    return next(error);
  }
});

// GET /lawyers/:id/verification-documents/:docId/download — скачать файл документа (только админ)
router.get('/lawyers/:id/verification-documents/:docId/download', async (req, res, next) => {
  try {
    const doc = await LawyerDocument.findOne({
      where: { id: req.params.docId, userId: req.params.id },
    });
    if (!doc || !doc.path || !fs.existsSync(doc.path)) {
      return res.status(404).json({ error: 'Документ не найден' });
    }
    res.download(doc.path, doc.name);
  } catch (err) {
    next(err);
  }
});

// ─── SPECIALIZATIONS ────────────────────────────────────────

// GET /specializations — list all
router.get('/specializations', async (req, res, next) => {
  try {
    const specializations = await Specialization.findAll({
      order: [['name', 'ASC']],
    });
    // lawyerCount из колонки — стухший литерал из сида (у всех «1»). Считаем реально,
    // тем же способом, что и публичный каталог.
    res.json(await withLawyerCounts(specializations));
  } catch (err) {
    next(err);
  }
});

// POST /specializations — create
router.post('/specializations', async (req, res, next) => {
  try {
    const { name, nameUz, nameEn, icon } = req.body;
    const specialization = await Specialization.create({
      name,
      nameUz: nameUz || null,
      nameEn: nameEn || null,
      icon: icon || 'Gavel',
    });
    res.status(201).json(specialization);
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ error: 'Специализация с таким названием уже существует' });
    }
    next(err);
  }
});

// PUT /specializations/:id — update
router.put('/specializations/:id', async (req, res, next) => {
  try {
    const specialization = await Specialization.findByPk(req.params.id);
    if (!specialization) {
      return res.status(404).json({ error: 'Специализация не найдена' });
    }

    const { name, nameUz, nameEn, icon, isActive } = req.body;
    const oldName = specialization.name;
    const renaming = name !== undefined && name !== oldName;

    if (name !== undefined) specialization.name = name;
    if (nameUz !== undefined) specialization.nameUz = nameUz;
    if (nameEn !== undefined) specialization.nameEn = nameEn;
    if (icon !== undefined) specialization.icon = icon;
    if (isActive !== undefined) specialization.isActive = isActive;

    // Специализации хранятся у юристов строками без FK: простое переименование
    // молча осиротило бы все профили со старым названием (юрист выпадал из
    // фильтра каталога). Переносим их в одной транзакции с самим переименованием.
    let migratedProfiles = 0;
    await Specialization.sequelize.transaction(async (t) => {
      await specialization.save({ transaction: t });
      if (renaming) {
        const [affected] = await LawyerProfile.update(
          { specialization: name },
          { where: { specialization: oldName }, transaction: t }
        );
        migratedProfiles = affected;
        // Массив specializations — тот же перенос по элементу массива
        await LawyerProfile.sequelize.query(
          `UPDATE lawyer_profiles
             SET specializations = array_replace(specializations, :oldName, :newName)
           WHERE :oldName = ANY(specializations)`,
          { replacements: { oldName, newName: name }, transaction: t }
        );
      }
    });

    res.json({ ...specialization.toJSON(), migratedProfiles });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') {
      return res.status(400).json({ error: 'Специализация с таким названием уже существует' });
    }
    next(err);
  }
});

// DELETE /specializations/:id — delete
// Удаление используемой специализации осиротило бы профили юристов (FK нет),
// поэтому по умолчанию блокируем и сообщаем, скольких это затронет.
router.delete('/specializations/:id', async (req, res, next) => {
  try {
    const specialization = await Specialization.findByPk(req.params.id);
    if (!specialization) {
      return res.status(404).json({ error: 'Специализация не найдена' });
    }

    const inUse = await LawyerProfile.count({ where: { specialization: specialization.name } });
    if (inUse > 0 && req.query.force !== 'true') {
      return res.status(409).json({
        error: `Специализация используется у ${inUse} юрист(ов). Переименуйте её или отключите вместо удаления.`,
        inUse,
      });
    }

    await specialization.destroy();
    res.json({ success: true, message: 'Специализация удалена', inUse });
  } catch (err) {
    next(err);
  }
});

// ─── CONSULTATIONS MONITORING ───────────────────────────────

// GET /consultations — all consultations
router.get('/consultations', async (req, res, next) => {
  try {
    const { status, page = 1, limit = 50 } = req.query;
    const offset = (page - 1) * limit;

    const where = {};
    if (status && status !== 'all') where.status = status;

    const { count, rows } = await Consultation.findAndCountAll({
      where,
      include: [
        { model: User, as: 'client', attributes: ['id', 'name', 'email'] },
        {
          model: User,
          as: 'lawyer',
          attributes: ['id', 'name', 'email'],
          include: [{ model: LawyerProfile, as: 'profile' }],
        },
      ],
      order: [['createdAt', 'DESC']],
      limit: parseInt(limit),
      offset,
    });

    res.json({
      consultations: rows,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/consultations/:id/meeting-diagnostics', async (req, res, next) => {
  try {
    const consultation = await Consultation.findByPk(req.params.id, {
      attributes: ['id', 'status', 'lifecycleStatus', 'duration', 'scheduledStartAt', 'scheduledEndAt', 'scheduleTimezone', 'meetingProvider', 'lawyerFirstJoinedAt', 'clientFirstJoinedAt', 'conversationStartedAt', 'finalLeftAt', 'graceEndsAt'],
      include: [{
        model: ConsultationMeeting, as: 'meeting',
        attributes: ['id', 'provider', 'externalMeetingId', 'status', 'desiredState', 'pendingOperation', 'attemptCount', 'nextAttemptAt', 'lastAttemptAt', 'lastHttpStatus', 'providerRequestId', 'lastSafeError', 'startedAt', 'endedAt', 'scheduledAt', 'duration'],
        include: [{ model: ZoomConnection, as: 'zoomConnection', attributes: ['status', 'connectedAt', 'tokenExpiresAt', 'lastError'] }],
      }],
    });
    if (!consultation) return res.status(404).json({ error: 'Консультация не найдена' });
    const events = await MeetingEvent.findAll({
      where: { consultationId: consultation.id },
      attributes: ['id', 'eventType', 'participantRole', 'occurredAt', 'correlationId', 'metadata'],
      order: [['occurredAt', 'DESC']], limit: 100,
    });
    return res.json({ consultation, events });
  } catch (error) { return next(error); }
});

router.post('/consultations/:id/meeting/retry', async (req, res, next) => {
  try {
    const consultation = await Consultation.findByPk(req.params.id);
    if (!consultation || consultation.meetingProvider !== 'zoom') return res.status(404).json({ error: 'Zoom-консультация не найдена' });
    const service = require('../services/zoomMeetingService');
    const existing = await ConsultationMeeting.findOne({ where: { consultationId: consultation.id }, attributes: ['externalMeetingId', 'status'] });
    const operation = ['cancelled', 'rejected', 'payment_expired'].includes(consultation.status)
      ? 'cancel'
      : consultation.lifecycleStatus === 'completed' ? 'end'
        : existing?.externalMeetingId ? 'update' : 'create';
    if (!existing && !['accepted'].includes(consultation.status)) return res.status(409).json({ error: 'Повторная операция недоступна в текущем статусе' });
    const meeting = await service.queueOperation(consultation.id, operation);
    setImmediate(() => service.processMeetingOperation(meeting.id).catch(() => {}));
    return res.status(202).json({ status: 'meeting_creating' });
  } catch (error) { return next(error); }
});

router.get('/meeting-metrics', async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [total, ready, failed, backlog, joined, reconnects, connectedConsultations] = await Promise.all([
      ConsultationMeeting.count({ where: { provider: 'zoom', createdAt: { [Op.gte]: since } } }),
      ConsultationMeeting.count({ where: { provider: 'zoom', status: { [Op.in]: ['ready', 'started', 'ended'] }, createdAt: { [Op.gte]: since } } }),
      ConsultationMeeting.count({ where: { provider: 'zoom', status: 'failed', createdAt: { [Op.gte]: since } } }),
      ConsultationMeeting.count({ where: { pendingOperation: { [Op.ne]: null } } }),
      MeetingEvent.count({ where: { eventType: 'join_succeeded', occurredAt: { [Op.gte]: since } } }),
      MeetingEvent.count({ where: { eventType: 'reconnect_started', occurredAt: { [Op.gte]: since } } }),
      Consultation.findAll({ where: { meetingProvider: 'zoom', conversationStartedAt: { [Op.ne]: null }, createdAt: { [Op.gte]: since } }, attributes: ['scheduledStartAt', 'conversationStartedAt'], raw: true }),
    ]);
    const delays = connectedConsultations.map((item) => Math.max(0, (new Date(item.conversationStartedAt) - new Date(item.scheduledStartAt)) / 1000));
    return res.json({
      periodDays: 30, meetingCreateSuccessRate: total ? Math.round((ready / total) * 1000) / 10 : null,
      connectionSuccessRate: total ? Math.round((connectedConsultations.length / total) * 1000) / 10 : null,
      averageConnectionDelaySeconds: delays.length ? Math.round(delays.reduce((sum, value) => sum + value, 0) / delays.length) : null,
      total, ready, failed, backlog, successfulJoins: joined, reconnects,
    });
  } catch (error) { return next(error); }
});

// ─── SUPPORT TICKETS (управление) ───────────────────────────
// GET /admin/support — список обращений
router.get('/support', async (req, res, next) => {
  try {
    const { status, page = 1, limit = 25 } = req.query;
    const offset = (page - 1) * limit;

    // Раньше отдавались первые 100 без пагинации и фильтра: открытые обращения
    // тонули среди закрытых, а всё после 100-го было недостижимо.
    const where = {};
    if (['open', 'in_progress', 'closed'].includes(status)) where.status = status;

    const [{ count, rows }, all, open, inProgress, closed] = await Promise.all([
      SupportTicket.findAndCountAll({
        where,
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset,
      }),
      SupportTicket.count(),
      SupportTicket.count({ where: { status: 'open' } }),
      SupportTicket.count({ where: { status: 'in_progress' } }),
      SupportTicket.count({ where: { status: 'closed' } }),
    ]);

    res.json({
      tickets: rows,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
      counts: { all, open, in_progress: inProgress, closed },
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /admin/support/:id — сменить статус и/или ответить автору обращения
router.patch('/support/:id', async (req, res, next) => {
  try {
    const { status, response } = req.body;
    if (status !== undefined && !['open', 'in_progress', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Недопустимый статус' });
    }
    if (status === undefined && !(typeof response === 'string' && response.trim())) {
      return res.status(400).json({ error: 'Укажите статус или ответ' });
    }
    const ticket = await SupportTicket.findByPk(req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Обращение не найдено' });

    let responded = false;
    if (typeof response === 'string' && response.trim()) {
      ticket.response = response.trim();
      ticket.respondedAt = new Date();
      if (status === undefined) ticket.status = 'closed'; // ответ по умолчанию закрывает тикет
      responded = true;
    }
    if (status !== undefined) ticket.status = status;
    await ticket.save();

    // Уведомляем автора обращения, что поддержка ответила (in-app + web-push)
    if (responded && ticket.userId) {
      const notificationService = require('../services/notificationService');
      notificationService.createNotification(
        ticket.userId,
        'support_reply',
        'Ответ поддержки',
        ticket.response.slice(0, 140),
        { ticketId: ticket.id }
      ).catch(() => {});
    }

    res.json({ success: true, ticket });
  } catch (err) {
    next(err);
  }
});

// ─── REVIEWS (модерация) ────────────────────────────────────
// GET /admin/reviews — все отзывы (с автором и юристом)
router.get('/reviews', async (req, res, next) => {
  try {
    const { visibility, page = 1, limit = 25 } = req.query;
    const offset = (page - 1) * limit;

    // Пагинация вместо жёсткого limit=100: после сотого отзыва модерация была слепа.
    const where = {};
    if (visibility === 'hidden') where.isHidden = true;
    if (visibility === 'visible') where.isHidden = false;

    const [{ count, rows }, all, hidden] = await Promise.all([
      Review.findAndCountAll({
        where,
        include: [
          { model: User, as: 'client', attributes: ['id', 'name'] },
          { model: User, as: 'lawyer', attributes: ['id', 'name'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset,
      }),
      Review.count(),
      Review.count({ where: { isHidden: true } }),
    ]);

    res.json({
      reviews: rows,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
      counts: { all, hidden, visible: all - hidden },
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /admin/reviews/:id — скрыть/показать отзыв (+ пересчёт рейтинга юриста)
router.patch('/reviews/:id', async (req, res, next) => {
  try {
    const review = await Review.findByPk(req.params.id);
    if (!review) return res.status(404).json({ error: 'Отзыв не найден' });
    review.isHidden = Boolean(req.body.isHidden);
    await review.save();
    // Скрытые отзывы не влияют на рейтинг — пересчитываем
    await recomputeLawyerRating(review.lawyerId);
    res.json({ success: true, review });
  } catch (err) {
    next(err);
  }
});

// ─── PROMO CODES ────────────────────────────────────────────
// Три механизма: скидка на запись, план на дни, +N вопросов elex. Заготовки в админке
// («для близких», «подарок», «дни подписки») — это планы с разными настройками.
const PRESET_KIND = { days: 'plan', gift: 'plan', friends: 'plan', discount: 'discount', ai: 'ai' };
const CODE_RE = /^[A-Z0-9-]{4,32}$/;
const today = () => new Date(new Date().toDateString());
const logAdmin = (req, action, target, meta = {}) => AdminEvent.create({ adminId: req.userId, action, targetType: 'promo', targetId: target.id, meta: { code: target.code, ...meta } });

/** Проверяет поля кода. existing — при правке: вид и план у созданного кода не меняются. */
function promoFields(body, existing) {
  const out = {};
  const has = (k) => body[k] !== undefined;
  const kind = existing ? existing.kind : body.kind || (body.plan ? 'plan' : body.preset ? PRESET_KIND[body.preset] : 'discount');
  if (!promoService.KINDS.includes(kind)) return { error: 'Вид кода: скидка, план или вопросы elex' };
  if (!existing) {
    out.kind = kind;
    if (body.preset != null && body.preset !== '') {
      if (PRESET_KIND[body.preset] !== kind) return { error: 'Заготовка не подходит к виду кода' };
      out.preset = body.preset;
    }
  }
  const preset = existing ? existing.preset : out.preset;
  if (kind === 'plan') {
    if (!existing) {
      if (!PLAN_CODES.includes(body.plan)) return { error: 'План: basic или pro' };
      out.plan = body.plan;
    }
    if (!existing || has('planDays')) {
      const days = body.planDays === '' || body.planDays == null ? null : Number(body.planDays);
      if (days != null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) return { error: 'Срок плана — от 1 до 3650 дней или пусто (бессрочно)' };
      out.planDays = days;
    }
  }
  if (kind === 'discount' && (!existing || body.discountPercent != null)) {
    const pct = Number(body.discountPercent);
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) return { error: 'Скидка должна быть от 1 до 100%' };
    out.discountPercent = pct;
  }
  if (kind === 'discount' && body.minAmount != null) {
    if (Number(body.minAmount) < 0) return { error: 'Минимальная сумма не может быть отрицательной' };
    out.minAmount = Number(body.minAmount) || 0;
  }
  if (kind === 'ai' && (!existing || has('aiCredits'))) {
    const n = Number(body.aiCredits);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return { error: 'Вопросов elex — от 1 до 1000' };
    out.aiCredits = n;
  }
  if (has('usageLimit')) {
    const lim = body.usageLimit === '' || body.usageLimit === null ? null : Number(body.usageLimit);
    if (lim != null && !(Number.isInteger(lim) && lim >= 1)) return { error: 'Лимит использований должен быть не меньше 1' };
    // Лимит ниже уже использованного количества сделал бы код мёртвым «задним числом».
    if (existing && lim != null && lim < (existing.usedCount || 0)) return { error: `Лимит нельзя опустить ниже уже использованных (${existing.usedCount})` };
    out.usageLimit = lim;
  }
  if (preset === 'gift' && (!existing || 'usageLimit' in out)) out.usageLimit = 1; // подарок — одному человеку
  if (has('expiresAt')) {
    // Дата в прошлом молча создавала мёртвый код
    if (body.expiresAt && new Date(body.expiresAt) < today()) return { error: 'Дата окончания не может быть в прошлом' };
    out.expiresAt = body.expiresAt || null;
  }
  if (kind === 'discount') {
    if (!existing) out.audience = 'client'; // скидку при записи применяет только клиент
  } else if (has('audience')) {
    if (!promoService.AUDIENCES.includes(body.audience)) return { error: 'Для кого: all, client или lawyer' };
    out.audience = body.audience;
  }
  // План и вопросы — всегда один раз на человека (так устроен учёт), скидку можно разрешить повторно
  if (kind === 'discount' && has('onePerUser')) out.onePerUser = Boolean(body.onePerUser);
  else if (!existing) out.onePerUser = true;
  if (has('note')) out.note = String(body.note || '').trim().slice(0, 200) || null;
  if (has('isActive') && body.isActive != null) out.isActive = Boolean(body.isActive);
  return { values: out };
}

// GET /admin/promos — список промокодов с числом новых людей
router.get('/promos', async (req, res, next) => {
  try {
    const promos = await Promo.findAll({ order: [['createdAt', 'DESC']] });
    const fresh = await promoService.newPeopleCounts(promos);
    res.json(promos.map((p) => ({ ...p.toJSON(), newPeople: fresh[p.id] || 0 })));
  } catch (err) {
    next(err);
  }
});

// GET /admin/promos/new-code — случайный код, который ещё не занят
router.get('/promos/new-code', async (req, res, next) => {
  try {
    for (let i = 0; i < 5; i += 1) {
      const code = promoService.generateCode();
      if (!(await Promo.findOne({ where: { code } }))) return res.json({ code });
    }
    res.status(503).json({ error: 'Не удалось подобрать свободный код, попробуйте ещё раз' });
  } catch (err) {
    next(err);
  }
});

// GET /admin/promos/events — журнал: кто и когда создал, изменил, выключил, удалил код
router.get('/promos/events', async (req, res, next) => {
  try {
    const rows = await AdminEvent.findAll({ where: { targetType: 'promo' }, order: [['createdAt', 'DESC']], limit: 200 });
    const admins = await User.findAll({ where: { id: [...new Set(rows.map((r) => r.adminId).filter(Boolean))] }, attributes: ['id', 'name', 'email'] });
    const byId = new Map(admins.map((a) => [a.id, a]));
    res.json(rows.map((r) => ({ id: r.id, at: r.createdAt, action: r.action, promoId: r.targetId, meta: r.meta, admin: byId.get(r.adminId) || null })));
  } catch (err) {
    next(err);
  }
});

// POST /admin/promos — создать промокод
router.post('/promos', async (req, res, next) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'Укажите код' });
    if (!CODE_RE.test(code)) return res.status(400).json({ error: 'Код — от 4 до 32 знаков: латинские буквы, цифры и дефис' });
    const { error, values } = promoFields(req.body, null);
    if (error) return res.status(400).json({ error });
    const [promo, created] = await Promo.findOrCreate({
      where: { code },
      defaults: { code, ...values, isActive: values.isActive !== false, createdBy: req.userId },
    });
    if (!created) return res.status(409).json({ error: 'Такой промокод уже существует' });
    await logAdmin(req, 'promo.create', promo, { kind: promo.kind, preset: promo.preset, plan: promo.plan, planDays: promo.planDays, aiCredits: promo.aiCredits, discountPercent: promo.discountPercent, usageLimit: promo.usageLimit, expiresAt: promo.expiresAt, audience: promo.audience });
    res.status(201).json({ ...promo.toJSON(), newPeople: 0 });
  } catch (err) {
    next(err);
  }
});

// PATCH /admin/promos/:id — изменить (в т.ч. включить/выключить)
router.patch('/promos/:id', async (req, res, next) => {
  try {
    const promo = await Promo.findByPk(req.params.id);
    if (!promo) return res.status(404).json({ error: 'Промокод не найден' });
    const { error, values } = promoFields(req.body, promo);
    if (error) return res.status(400).json({ error });
    const changes = {};
    const flat = (k, v) => (v == null ? null : k === 'expiresAt' ? new Date(v).toISOString().slice(0, 10) : v);
    Object.entries(values).forEach(([k, v]) => {
      if (flat(k, promo[k]) !== flat(k, v)) changes[k] = [flat(k, promo[k]), flat(k, v)];
    });
    await promo.update(values);
    const keys = Object.keys(changes);
    if (keys.length) {
      const action = keys.length === 1 && keys[0] === 'isActive' ? (promo.isActive ? 'promo.enable' : 'promo.disable') : 'promo.update';
      await logAdmin(req, action, promo, { changes });
    }
    res.json(promo);
  } catch (err) {
    next(err);
  }
});

// GET /admin/promos/:id/redemptions — кто воспользовался кодом; new — пришёл по нему
router.get('/promos/:id/redemptions', async (req, res, next) => {
  try {
    const promo = await Promo.findByPk(req.params.id);
    if (!promo) return res.status(404).json({ error: 'Промокод не найден' });
    res.json(await promoService.usersOf(promo));
  } catch (err) {
    next(err);
  }
});

// DELETE /admin/promos/:id — удалить код, которым ещё не пользовались
router.delete('/promos/:id', async (req, res, next) => {
  try {
    const promo = await Promo.findByPk(req.params.id);
    if (!promo) return res.status(404).json({ error: 'Промокод не найден' });
    // Удаление стёрло бы, кто и когда им воспользовался: такой код только выключают
    if (promo.usedCount > 0 || await PromoRedemption.count({ where: { promoId: promo.id } })) {
      return res.status(409).json({ error: 'Кодом уже пользовались — выключите его, чтобы не потерять историю' });
    }
    await logAdmin(req, 'promo.delete', promo, { kind: promo.kind });
    await promo.destroy();
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ─── ПОДПИСКИ ───────────────────────────────────────────────
// Платежи здесь не трогаются: выдача и отключение плана ничего не списывают и не возвращают.
const subStatus = (s, now = new Date()) => (s.plan === 'free' ? 'off'
  : !s.expiresAt ? 'forever'
    : new Date(s.expiresAt) > now ? 'active' : 'expired');

// GET /admin/subscriptions?status=active|forever|expired|all&q= — платные и выданные планы
router.get('/subscriptions', async (req, res, next) => {
  try {
    const { status = 'all', q } = req.query;
    const userWhere = q ? { [Op.or]: [
      { name: { [Op.iLike]: `%${q}%` } }, { email: { [Op.iLike]: `%${q}%` } }, { phone: { [Op.iLike]: `%${q}%` } },
    ] } : undefined;
    const rows = await Subscription.findAll({
      where: { plan: { [Op.ne]: 'free' } }, // бесплатные строки создаются всем автоматически
      include: [{ model: User, attributes: ['id', 'name', 'email', 'phone', 'role'], where: userWhere, required: true }],
      order: [['updatedAt', 'DESC']],
      limit: 500,
    });
    const list = rows.map((s) => ({
      userId: s.userId, user: s.User, plan: s.plan, expiresAt: s.expiresAt,
      source: s.source, price: s.price, status: subStatus(s), updatedAt: s.updatedAt,
    }));
    res.json(status === 'all' ? list : list.filter((s) => s.status === status));
  } catch (err) {
    next(err);
  }
});

// PUT /admin/subscriptions/:userId — выдать план вручную или отключить ({ plan: 'free' })
// { plan: 'basic'|'pro'|'free', expiresAt: 'YYYY-MM-DD' | null (бессрочно) }
router.put('/subscriptions/:userId', async (req, res, next) => {
  try {
    const { plan, expiresAt } = req.body;
    if (![...PLAN_CODES, 'free'].includes(plan)) return res.status(400).json({ error: 'План: basic, pro или free' });
    let until = null;
    if (plan !== 'free' && expiresAt) {
      until = new Date(`${String(expiresAt).slice(0, 10)}T23:59:59+05:00`); // до конца дня по Ташкенту
      if (Number.isNaN(until.getTime()) || until < new Date()) return res.status(400).json({ error: 'Дата окончания должна быть в будущем' });
    }
    const user = await User.findByPk(req.params.userId, { attributes: ['id'] });
    if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
    const result = await setPlan(user.id, plan, { until, source: 'admin' });
    await AdminEvent.create({ adminId: req.userId, action: plan === 'free' ? 'plan.revoke' : 'plan.grant', targetType: 'user', targetId: user.id, meta: { plan, expiresAt: result.expiresAt } });
    res.json({ success: true, ...result, status: subStatus(result) });
  } catch (err) {
    next(err);
  }
});

// ─── ФИНАНСЫ: ЗАЯВКИ НА ВЫВОД ───────────────────────────────
//
// POST /payments/withdraw уже списывал баланс юриста и создавал Withdrawal со
// статусом pending, но обработать заявку было некому: ни эндпоинта, ни UI не
// существовало. Деньги списаны, заявка висит вечно. Ниже — недостающая половина.

// GET /admin/withdrawals — очередь выплат (фильтр по статусу, пагинация)
router.get('/withdrawals', async (req, res, next) => {
  try {
    const { status, page = 1, limit = 25 } = req.query;
    const offset = (page - 1) * limit;

    const where = {};
    if (['pending', 'processing', 'paid', 'failed', 'cancelled'].includes(status)) where.status = status;

    const [{ count, rows }, all, pending, processing, paid, pendingSum] = await Promise.all([
      Withdrawal.findAndCountAll({
        where,
        include: [{
          model: User,
          as: 'lawyer',
          attributes: ['id', 'name', 'email'],
          include: [{ model: LawyerProfile, as: 'profile', attributes: ['balance', 'pendingBalance'] }],
        }],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset,
      }),
      Withdrawal.count(),
      Withdrawal.count({ where: { status: 'pending' } }),
      Withdrawal.count({ where: { status: 'processing' } }),
      Withdrawal.count({ where: { status: 'paid' } }),
      // Сколько денег сейчас «заморожено» в необработанных заявках — главная
      // цифра для админа: столько он должен перевести.
      Withdrawal.sum('amount', { where: { status: { [Op.in]: ['pending', 'processing'] } } }),
    ]);

    res.json({
      withdrawals: rows,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
      counts: { all, pending, processing, paid, pendingAmount: Number(pendingSum) || 0 },
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /admin/withdrawals/:id — обработать заявку
//   paid                → деньги переведены вручную, баланс НЕ трогаем (он уже списан)
//   cancelled / failed  → возвращаем сумму на баланс юриста
router.patch('/withdrawals/:id', async (req, res, next) => {
  try {
    const { status, note, provider, providerTransactionId, providerReference, failureCode } = req.body;
    if (!['processing', 'paid', 'cancelled', 'failed'].includes(status)) {
      return res.status(400).json({ error: 'Недопустимый статус заявки' });
    }

    const withdrawal = await Withdrawal.findByPk(req.params.id);
    if (!withdrawal) return res.status(404).json({ error: 'Заявка не найдена' });
    const allowedFrom = { processing: 'pending', cancelled: 'pending', paid: 'processing', failed: 'processing' };
    if (withdrawal.status !== allowedFrom[status]) return res.status(409).json({ error: `Недопустимый переход ${withdrawal.status} → ${status}` });
    if (['cancelled', 'failed'].includes(status) && !String(note || '').trim()) {
      return res.status(400).json({ error: 'Укажите причину отказа' });
    }
    if (status === 'paid' && (!String(providerTransactionId || '').trim() || !String(providerReference || '').trim())) {
      return res.status(400).json({ error: 'Для выплаты обязательны transaction ID и банковский reference' });
    }

    const amount = Number(withdrawal.amount) || 0;
    const refund = ['cancelled', 'failed'].includes(status);

    await Withdrawal.sequelize.transaction(async (t) => {
      const patch = {
        status,
        note: note ? String(note).slice(0, 500) : withdrawal.note,
        processedBy: req.userId,
      };
      if (status === 'processing') patch.processingAt = new Date();
      if (['paid', 'failed', 'cancelled'].includes(status)) patch.processedAt = new Date();
      if (status === 'paid') {
        patch.provider = String(provider || 'manual').slice(0, 30);
        patch.providerTransactionId = String(providerTransactionId).trim().slice(0, 150);
        patch.providerReference = String(providerReference).trim().slice(0, 150);
      }
      if (status === 'failed') {
        patch.failureCode = String(failureCode || 'manual_failure').slice(0, 80);
        patch.failureMessage = String(note).slice(0, 500);
      }

      // Условный UPDATE по ожидаемому статусу — защита от гонки двух админов.
      // второй получит affected=0 и не выполнит второй возврат.
      const [affected] = await Withdrawal.update(
        patch,
        { where: { id: withdrawal.id, status: allowedFrom[status] }, transaction: t }
      );
      if (affected === 0) {
        const err = new Error('ALREADY_PROCESSED');
        err.code = 'ALREADY_PROCESSED';
        throw err;
      }
      if (refund) {
        const [profileAffected] = await LawyerProfile.update(
          { balance: LawyerProfile.sequelize.literal(`balance + ${amount}`) },
          { where: { userId: withdrawal.lawyerId }, transaction: t }
        );
        if (profileAffected !== 1) throw new Error('Lawyer profile missing during withdrawal refund');
      }
      await FinancialEvent.create({
        withdrawalId: withdrawal.id,
        actorUserId: req.userId,
        source: 'admin',
        type: `withdrawal_${status}`,
        amount,
        idempotencyKey: `withdrawal_${status}:${withdrawal.id}`,
        metadata: { note: note || null, provider: provider || null, providerReference: providerReference || null },
      }, { transaction: t });
    }).catch((e) => {
      if (e.code === 'ALREADY_PROCESSED') {
        const err = new Error('Заявка уже обработана');
        err.status = 409;
        throw err;
      }
      throw e;
    });

    // Уведомляем юриста об исходе (best-effort — сбой уведомления не должен
    // откатывать уже проведённую операцию с деньгами).
    try {
      await notifications.createNotification(
        withdrawal.lawyerId,
        'withdrawal',
        status === 'paid' ? 'Выплата отправлена' : status === 'processing' ? 'Выплата обрабатывается' : 'Заявка на вывод отклонена',
        status === 'paid'
          ? `Выплата ${amount.toLocaleString('ru-RU')} сум отправлена.`
          : status === 'processing'
            ? `Заявка на ${amount.toLocaleString('ru-RU')} сум взята в обработку.`
          : `Заявка на ${amount.toLocaleString('ru-RU')} сум отклонена, сумма возвращена на баланс.${note ? ` Причина: ${note}` : ''}`,
        { withdrawalId: withdrawal.id, status },
      );
    } catch (e) { /* уведомление — не критично */ }

    const updated = await Withdrawal.findByPk(withdrawal.id);
    res.json({ success: true, withdrawal: updated, refunded: refund });
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: err.message });
    if (err.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ error: 'Такой ID банковской операции уже использован' });
    }
    next(err);
  }
});

// GET /admin/payments — журнал платежей (админ видел только сумму выручки)
router.get('/payments', async (req, res, next) => {
  try {
    const { status, page = 1, limit = 25 } = req.query;
    const offset = (page - 1) * limit;

    const where = {};
    if (['pending', 'paid', 'failed', 'refunded'].includes(status)) where.status = status;

    const [{ count, rows }, all, paidCount, paidSum] = await Promise.all([
      Payment.findAndCountAll({
        where,
        include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
        order: [['createdAt', 'DESC']],
        limit: parseInt(limit),
        offset,
      }),
      Payment.count(),
      Payment.count({ where: { status: 'paid', refundStatus: 'none' } }),
      Payment.sum('amount', { where: { status: 'paid', refundStatus: 'none' } }),
    ]);

    res.json({
      payments: rows,
      total: count,
      page: parseInt(page),
      totalPages: Math.ceil(count / limit),
      counts: { all, paid: paidCount, paidAmount: Number(paidSum) || 0 },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

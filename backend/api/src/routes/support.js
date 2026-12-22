const express = require('express');
const router = express.Router();
const { SupportTicket, User } = require('../models');
const { authenticate, authorize } = require('../middleware/auth');
const notifications = require('../services/notificationService');
const { distributedRateLimit } = require('../middleware/distributedRateLimit');
const { sendMail } = require('../services/emailService');
const logger = require('../config/logger');

// Срок удаления назвал владелец (22.12.2026); он же стоит в тексте приложения и на странице /delete-account
const DELETION_DAYS = 30;

const supportLimiter = distributedRateLimit({
  prefix: 'support-user', windowSeconds: 60 * 60,
  max: process.env.NODE_ENV === 'production' ? 5 : 1000,
  keyGenerator: (req) => req.userId,
});

// POST /api/support — создать обращение в поддержку
router.post('/', authenticate, supportLimiter, async (req, res, next) => {
  try {
    const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      return res.status(400).json({ error: 'Введите сообщение' });
    }
    if (subject.length > 200 || message.length > 5000) {
      return res.status(400).json({ error: 'Обращение превышает допустимую длину' });
    }
    const ticket = await SupportTicket.create({
      userId: req.userId,
      subject: subject || 'Обращение в поддержку',
      message,
      status: 'open',
    });

    // Уведомляем админов: раньше новое обращение не сигналило никому, и админ
    // узнавал о нём, только если сам заходил на страницу поддержки (fail-safe).
    try {
      const author = await User.findByPk(req.userId, { attributes: ['name'] });
      const admins = await User.findAll({ where: { role: 'admin' }, attributes: ['id'] });
      await Promise.all(admins.map((a) => notifications.createNotification(
        a.id,
        'support_ticket',
        'Новое обращение в поддержку',
        `${author?.name || 'Пользователь'}: ${ticket.subject}`,
        { ticketId: ticket.id },
      )));
    } catch (e) { /* уведомление — best-effort, тикет уже создан */ }

    res.status(201).json({ success: true, message: 'Обращение отправлено', ticket });
  } catch (err) {
    next(err);
  }
});

// POST /api/support/delete-account — заявка на удаление аккаунта (App Store 5.1.1(v), Google Play).
// Заявка уходит админам обращением; человеку — подтверждение в приложении и письмом со сроком.
router.post('/delete-account', authenticate, supportLimiter, async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId, { attributes: ['id', 'name', 'email', 'phone'] });
    if (!user) return res.status(404).json({ error: 'Аккаунт не найден' });
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 1000) : '';
    const until = new Date(Date.now() + DELETION_DAYS * 24 * 3600 * 1000);
    const day = until.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Tashkent' });
    const ticket = await SupportTicket.create({
      userId: user.id,
      subject: 'Удаление аккаунта',
      message: `Удалить аккаунт ${user.email || user.phone || `#${user.id}`} и личные данные до ${day} (${DELETION_DAYS} дней).${reason ? `\nПричина: ${reason}` : ''}`,
      status: 'open',
    });
    const text = `Мы получили заявку на удаление аккаунта eMaslaXat. Удалим аккаунт и личные данные в течение ${DELETION_DAYS} дней, не позже ${day}, и напишем, когда всё будет готово. Записи о платежах храним столько, сколько требует закон. Если заявку отправили не вы — ответьте на это письмо или напишите на support@maslaxat.uz.`;
    try {
      await notifications.createNotification(user.id, 'support_ticket', 'Заявка на удаление аккаунта принята', text, { ticketId: ticket.id });
      const admins = await User.findAll({ where: { role: 'admin' }, attributes: ['id'] });
      await Promise.all(admins.map((a) => notifications.createNotification(a.id, 'support_ticket', 'Удаление аккаунта', `${user.name || 'Пользователь'}: до ${day}`, { ticketId: ticket.id })));
    } catch (e) { /* уведомления — best-effort, заявка уже создана */ }
    let mailed = false;
    if (user.email && !/@telegram\.local$/.test(user.email)) {
      try {
        const sent = await sendMail({ to: user.email, subject: 'Заявка на удаление аккаунта eMaslaXat', text, html: `<p>${text}</p>` });
        mailed = !sent?.skipped;
      } catch (e) { logger.error(`Письмо об удалении не ушло: ${e.message}`); } // почту не пишем в журнал
    }
    res.status(201).json({ success: true, days: DELETION_DAYS, until: until.toISOString(), mailed });
  } catch (err) {
    next(err);
  }
});

// GET /api/support/my — мои обращения
router.get('/my', authenticate, async (req, res, next) => {
  try {
    const tickets = await SupportTicket.findAll({
      where: { userId: req.userId },
      order: [['createdAt', 'DESC']],
    });
    res.json({ tickets });
  } catch (err) {
    next(err);
  }
});

// GET /api/support — все обращения (для админа)
router.get('/', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const tickets = await SupportTicket.findAll({
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'] }],
      order: [['createdAt', 'DESC']],
    });
    res.json({ tickets });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

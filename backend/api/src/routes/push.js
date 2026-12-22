const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { DeviceToken, PushSubscription, User } = require('../models');
const pushService = require('../services/pushService');
const phoneService = require('../services/phoneService');

// GET /api/push/vapid-public-key — публичный VAPID-ключ (или null если выключено)
router.get('/vapid-public-key', (req, res) => {
  res.json({ publicKey: pushService.getPublicKey(), enabled: pushService.isEnabled(), phones: phoneService.ready() });
});

// POST /api/push/subscribe — сохранить подписку устройства текущего пользователя
router.post('/subscribe', authenticate, async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body || {};
    if (!endpoint || !keys || !keys.p256dh || !keys.auth) {
      return res.status(400).json({ error: 'Некорректные данные подписки' });
    }
    // endpoint уникален: если уже есть — перепривязываем к этому пользователю
    const existing = await PushSubscription.findOne({ where: { endpoint } });
    if (existing) {
      existing.userId = req.userId;
      existing.keys = keys;
      await existing.save();
      return res.json({ success: true });
    }
    await PushSubscription.create({ userId: req.userId, endpoint, keys });
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/push/unsubscribe — удалить подписку по endpoint
router.post('/unsubscribe', authenticate, async (req, res, next) => {
  try {
    const { endpoint } = req.body || {};
    if (!endpoint) return res.status(400).json({ error: 'endpoint обязателен' });
    await PushSubscription.destroy({ where: { endpoint, userId: req.userId } });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/push/device — телефон с приложением. Токен один на телефон: вошёл другой человек — телефон теперь его
router.post('/device', authenticate, async (req, res, next) => {
  try {
    const { token, kind } = req.body || {};
    if (typeof token !== 'string' || !/^[\w:.-]{20,512}$/.test(token) || !['ios', 'ios_voip', 'android'].includes(kind)) {
      return res.status(400).json({ error: 'Некорректные данные телефона' });
    }
    const [device, created] = await DeviceToken.findOrCreate({ where: { token }, defaults: { userId: req.userId, kind } });
    if (!created) await device.update({ userId: req.userId, kind });
    // язык пушей-напоминаний: какой стоит в приложении на этом телефоне
    const lang = req.body?.lang;
    if (['ru', 'uz', 'uzl', 'en'].includes(lang)) {
      const user = await User.findByPk(req.userId, { attributes: ['id', 'settings'] });
      if (user && user.settings?.pushLang !== lang) await user.update({ settings: { ...(user.settings || {}), pushLang: lang } });
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/push/decline — «Отклонить» на экране звонка. Входа у телефона в этот миг нет, право даёт одноразовый ключ из пуша
router.post('/decline', (req, res) => {
  const { consultationId, key, device } = req.body || {};
  phoneService.onDecline(String(consultationId), key, device);
  res.json({ success: true }); // одинаково при верном и неверном ключе
});

// DELETE /api/push/device — выход из аккаунта: этот телефон больше не звонит
router.delete('/device', authenticate, async (req, res, next) => {
  try {
    const tokens = (Array.isArray(req.body?.tokens) ? req.body.tokens : []).filter((t) => typeof t === 'string').slice(0, 5);
    await DeviceToken.destroy({ where: { token: tokens, userId: req.userId } });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

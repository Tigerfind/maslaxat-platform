const crypto = require('crypto');
const router = require('express').Router();
const bot = require('../services/telegramBot');
const { authenticate } = require('../middleware/auth');

// POST /api/telegram/webhook — сюда Telegram присылает сообщения боту. Подлинность подтверждает секрет в заголовке
router.post('/webhook', async (req, res, next) => {
  try {
    const given = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] || ''));
    const expected = Buffer.from(bot.webhookSecret());
    if (!bot.enabled() || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.status(403).json({ error: 'Доступ запрещён' });
    const answer = await bot.reply(req.body);
    return answer ? res.json(answer) : res.sendStatus(200);
  } catch (err) {
    return next(err);
  }
});

// GET /api/telegram/ask/:token — вопрос, написанный боту, для чата elex; только владельцу и один раз
router.get('/ask/:token', authenticate, async (req, res, next) => {
  try {
    const text = await bot.takeQuestion(req.params.token, req.userId);
    return text ? res.json({ text }) : res.status(404).json({ error: 'Вопрос не найден' });
  } catch (err) {
    return next(err);
  }
});

// POST /api/telegram/link — одноразовая ссылка на бота: откроешь её в Telegram — аккаунт привяжется
router.post('/link', authenticate, async (req, res, next) => {
  try {
    const url = await bot.createLink(req.userId);
    return url ? res.json({ url }) : res.status(503).json({ error: 'Подключение Telegram сейчас недоступно' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;

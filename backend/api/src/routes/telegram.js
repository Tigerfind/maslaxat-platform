const crypto = require('crypto');
const router = require('express').Router();
const bot = require('../services/telegramBot');

// POST /api/telegram/webhook — сюда Telegram присылает сообщения боту. Подлинность подтверждает секрет в заголовке
router.post('/webhook', (req, res) => {
  const given = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] || ''));
  const expected = Buffer.from(bot.webhookSecret());
  if (!bot.enabled() || given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.status(403).json({ error: 'Доступ запрещён' });
  const answer = bot.reply(req.body);
  return answer ? res.json(answer) : res.sendStatus(200);
});

module.exports = router;

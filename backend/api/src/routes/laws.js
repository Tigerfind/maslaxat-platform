const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const lawBase = require('../services/lawBase');
const { appealTerms, limitation } = require('../services/appealTerms');

// Открыто без входа: законы публичны, ИИ тут нет. Лимит — от выкачивания базы.
router.use(rateLimit({
  windowMs: 10 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Слишком много запросов. Подождите несколько минут.' },
}));

// GET /api/laws/search?q= — статьи, ближайшие к описанию ситуации
router.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) return res.status(400).json({ error: 'Опишите ситуацию хотя бы несколькими словами' });
    res.json({ laws: await lawBase.searchStory(q) });
  } catch (err) {
    next(err);
  }
});

// GET /api/laws/appeal-terms?court=&decision=&ruling=&special=1 — сроки обжалования решения суда
router.get('/appeal-terms', (req, res, next) => {
  try {
    const { court, decision, ruling, special } = req.query;
    res.json(appealTerms({ court, decision, ruling, special: special === '1' }));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// GET /api/laws/limitation?kind=&from= — последний день исковой давности по виду требования
router.get('/limitation', (req, res, next) => {
  try {
    res.json(limitation({ kind: req.query.kind, from: req.query.from }));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  }
});

// GET /api/laws/brv — действующая базовая расчётная величина (из указа в базе законов), null — если базы нет
let brvCache = { until: 0, value: null };
router.get('/brv', async (req, res, next) => {
  try {
    if (Date.now() > brvCache.until) {
      const value = await require('../services/legalAi').currentBrv();
      brvCache = { value, until: Date.now() + (value ? 12 * 3600000 : 600000) };
    }
    res.json({ brv: brvCache.value });
  } catch (err) {
    next(err);
  }
});

// GET /api/laws/stats — объём базы законов для главной; источник молчит → все поля null
let statsCache = { until: 0, value: null };
router.get('/stats', async (req, res) => {
  if (Date.now() > statsCache.until) {
    const value = await require('../services/lawBase').stats().catch(() => ({ articles: null, fragments: null, updatedAt: null }));
    statsCache = { value, until: Date.now() + (value.articles || value.fragments ? 3600000 : 300000) };
  }
  res.json(statsCache.value);
});

module.exports = router;

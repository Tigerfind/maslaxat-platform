const express = require('express');
const transcripts = require('../services/callTranscript');
const { authenticate } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const run = (fn) => async (req, res, next) => {
  try {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Консультация не найдена' });
    return res.set('Cache-Control', 'private, no-store').json(await fn(req));
  } catch (err) {
    return err.status ? res.status(err.status).json({ error: err.message }) : next(err);
  }
};

router.use(authenticate);
router.get('/', run((req) => transcripts.get(req.user, req.params.id)));
router.post('/ask', run((req) => transcripts.ask(req.user, req.params.id, req.body.language)));
router.post('/answer', run((req) => transcripts.answer(req.user, req.params.id, req.body.yes === true)));
router.post('/stop', run((req) => transcripts.stop(req.user, req.params.id)));
router.post('/retry', run((req) => transcripts.retry(req.user, req.params.id)));
router.put('/audio', express.raw({ type: () => true, limit: '512kb' }), run((req) => transcripts.piece(req.user, req.params.id, { take: req.query.take, seq: req.query.seq, body: req.body })));
router.delete('/', run((req) => transcripts.remove(req.user, req.params.id)));

module.exports = router;

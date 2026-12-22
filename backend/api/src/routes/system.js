const router = require('express').Router();
const studio = require('../services/studio');
const { bookingOpen, paymentsConfigured, testPaymentsAllowed } = require('../services/paymeCheckout');
const speech = require('../services/speech');
const lawBase = require('../services/lawBase');

const configured = (value) => Boolean(value && !String(value).includes('CHANGE_ME'));

router.get('/capabilities', (req, res) => {
  const turnUrl = process.env.TURN_URLS || process.env.TURN_URL;
  const turnAuth = process.env.TURN_SECRET
    || (process.env.TURN_ALLOW_STATIC === '1' && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    ai: studio.aiReady() || configured(process.env.ANTHROPIC_API_KEY) || (process.env.AI_ENGINE === 'elex' && configured(process.env.ELEX_URL) && configured(process.env.ELEX_KEY)),
    laws: lawBase.available(),
    transcription: speech.configured(),
    email: configured(process.env.SMTP_HOST),
    payments: paymentsConfigured(),
    booking: bookingOpen(),
    consultationExtensions: testPaymentsAllowed(),
    turn: configured(turnUrl) && configured(turnAuth),
    zoomMeetingSdk: process.env.ZOOM_MEETING_SDK_ENABLED === '1'
      && configured(process.env.ZOOM_CLIENT_ID) && configured(process.env.ZOOM_CLIENT_SECRET)
      && configured(process.env.ZOOM_WEBHOOK_SECRET) && configured(process.env.MEETING_PARTICIPANT_SECRET),
    support: {
      tickets: true,
      email: configured(process.env.SUPPORT_EMAIL) ? process.env.SUPPORT_EMAIL : null,
      phone: configured(process.env.SUPPORT_PHONE) ? process.env.SUPPORT_PHONE : null,
    },
  });
});

router.get('/time', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ serverNow: new Date().toISOString(), epochMs: Date.now() });
});

module.exports = router;

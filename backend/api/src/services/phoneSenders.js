const fs = require('fs');
const http2 = require('http2');
const jwt = require('jsonwebtoken');

// Отправка в Apple и Google. Нет ключей — ready() вернёт false, и сервер просто никому не звонит на телефоны.
// Ответ: true — приняли, false — не вышло, 'gone' — приложение удалено или токен сменился.

const text = (value) => (value && !/^\s*[{-]/.test(value) ? fs.readFileSync(value, 'utf8') : value); // путь к файлу или сам ключ

let appleToken = null; // Apple просит не подписывать новый чаще раза в 20 минут и не держать дольше часа
const apple = {
  ready: () => Boolean(process.env.APNS_KEY && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID),
  send(token, { voip, body }) {
    if (!appleToken || Date.now() - appleToken.at > 50 * 60e3) {
      appleToken = { at: Date.now(), value: jwt.sign({ iss: process.env.APNS_TEAM_ID }, text(process.env.APNS_KEY), { algorithm: 'ES256', keyid: process.env.APNS_KEY_ID }) };
    }
    const topic = process.env.APNS_TOPIC || 'uz.emaslaxat.app';
    const host = process.env.APNS_HOST || `https://api.${process.env.APNS_ENVIRONMENT === 'sandbox' ? 'sandbox.' : ''}push.apple.com`;
    return new Promise((resolve) => {
      const client = http2.connect(host); // shortcut: соединение на каждый пуш; держать одно, когда их станет много
      const done = (result) => { client.close(); resolve(result); };
      client.on('error', () => done(false));
      const req = client.request({
        ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${appleToken.value}`,
        'apns-topic': voip ? `${topic}.voip` : topic, 'apns-push-type': voip ? 'voip' : 'alert', 'apns-priority': '10',
        ...(voip ? { 'apns-expiration': '0' } : {}), // звонок, который не дошёл сразу, потом не нужен
      });
      let status = 0, answer = '';
      req.setTimeout(5000, () => { req.close(); done(false); });
      req.on('response', (h) => { status = h[':status']; });
      req.on('data', (d) => { answer += d; });
      req.on('error', () => done(false));
      req.on('end', () => done(status === 200 || (status === 410 || answer.includes('BadDeviceToken') ? 'gone' : false)));
      req.end(JSON.stringify(body));
    });
  },
};

let googleToken = null;
const google = {
  ready: () => Boolean(process.env.FCM_SERVICE_ACCOUNT),
  async send(token, { data, notification }) {
    const account = JSON.parse(text(process.env.FCM_SERVICE_ACCOUNT));
    const post = (url, options) => fetch(url, { method: 'POST', signal: AbortSignal.timeout(5000), ...options });
    if (!googleToken || googleToken.until < Date.now()) {
      const scope = 'https://www.googleapis.com/auth/firebase.messaging', aud = 'https://oauth2.googleapis.com/token';
      const assertion = jwt.sign({ scope }, account.private_key, { algorithm: 'RS256', issuer: account.client_email, audience: aud, expiresIn: 3600 });
      const res = await post(aud, { body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
      if (!res.ok) return false;
      const { access_token: value, expires_in: sec } = await res.json();
      googleToken = { value, until: Date.now() + (sec - 300) * 1000 };
    }
    const res = await post(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      headers: { Authorization: `Bearer ${googleToken.value}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, data, notification, android: { priority: 'HIGH', ...(notification ? { notification: { channel_id: 'main' } } : { ttl: '45s' }) } } }),
    });
    if (res.ok) return true;
    return res.status === 404 || (await res.text()).includes('UNREGISTERED') ? 'gone' : false;
  },
};

module.exports = { apple, google };

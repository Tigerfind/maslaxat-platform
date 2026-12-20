const crypto = require('crypto');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const logger = require('../config/logger');
const smsService = require('./smsService');

// Соц-вход. Всё fail-safe: без ключей провайдер просто отключён (enabled=false),
// фронт прячет кнопки. Ключи — только через .env / секреты платформы.

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || '';
// Номер бота — открытая часть токена до двоеточия; сам токен наружу не отдаём
const TELEGRAM_BOT_ID = /^\d+:/.test(TELEGRAM_BOT_TOKEN) ? TELEGRAM_BOT_TOKEN.split(':')[0] : null;
const APPLE_SERVICE_ID = process.env.APPLE_SERVICE_ID || '';

const googleClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null;

function config() {
  return {
    google: { enabled: !!GOOGLE_CLIENT_ID, clientId: GOOGLE_CLIENT_ID || null },
    telegram: { enabled: !!TELEGRAM_BOT_TOKEN, botUsername: TELEGRAM_BOT_USERNAME || null, botId: TELEGRAM_BOT_ID },
    apple: { enabled: !!APPLE_SERVICE_ID, serviceId: APPLE_SERVICE_ID || null },
    linkedin: { enabled: Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET && process.env.LINKEDIN_REDIRECT_URI) },
    phone: { enabled: smsService.isConfigured() },
  };
}

function googleEnabled() { return !!googleClient; }
function telegramEnabled() { return !!TELEGRAM_BOT_TOKEN; }
function appleEnabled() { return !!APPLE_SERVICE_ID; }

// tokeninfo и Apple присылают признак то строкой, то логическим значением
const isTrue = (value) => value === true || value === 'true';

// Проверяет Google ID-token, возвращает { googleId, email, name, avatar } или null
async function verifyGoogleToken(credential) {
  if (!googleClient || !credential) return null;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p || !p.email) return null;
    // Требуем подтверждённый Google email — иначе нельзя связывать по email с
    // существующим аккаунтом (иначе возможен захват чужого аккаунта).
    if (p.email_verified !== true) return null;
    return { googleId: p.sub, email: p.email.toLowerCase(), name: p.name || p.email.split('@')[0], avatar: p.picture || null };
  } catch (err) {
    logger.error('Google token verify failed:', err.message);
    return null;
  }
}

// Проверяет Google access token из всплывающего окна. Токен обязан быть выпущен
// именно нашему приложению (aud), иначе сюда подошёл бы токен с чужого сайта.
async function verifyGoogleAccessToken(accessToken) {
  if (!GOOGLE_CLIENT_ID || typeof accessToken !== 'string' || !accessToken || accessToken.length > 4096) return null;
  try {
    const { data: info } = await axios.get('https://oauth2.googleapis.com/tokeninfo', { params: { access_token: accessToken }, timeout: 8000 });
    if (info.aud !== GOOGLE_CLIENT_ID || !(Number(info.expires_in) > 0) || !info.sub || !info.email || !isTrue(info.email_verified)) return null;
    const { data: p } = await axios.get('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 8000 });
    if (p.sub !== info.sub) return null;
    const email = String(info.email).toLowerCase();
    return { googleId: info.sub, email, name: p.name || email.split('@')[0], avatar: p.picture || null };
  } catch (err) {
    logger.error(`Google access token verify failed: ${err.response?.status || err.code || 'error'}`); // без адреса запроса: в нём токен
    return null;
  }
}

const appleKeys = { at: 0, keys: [], loading: null };
async function appleKey(kid) {
  const find = () => appleKeys.keys.find((k) => k.kid === kid && k.kty === 'RSA');
  const age = Date.now() - appleKeys.at;
  // Незнакомый kid — Apple сменила ключи. Не чаще раза в минуту, даже при сбое, и одним запросом на всех
  if (age > 24 * 3600 * 1000 || (!find() && age > 60 * 1000)) {
    appleKeys.at = Date.now();
    appleKeys.loading = axios.get('https://appleid.apple.com/auth/keys', { timeout: 8000 })
      .then(({ data }) => { if (Array.isArray(data?.keys)) appleKeys.keys = data.keys; })
      .catch((err) => logger.error(`Apple keys: ${err.code || err.message}`)); // работаем на прежних ключах
  }
  await appleKeys.loading;
  const jwk = find();
  return jwk ? crypto.createPublicKey({ key: jwk, format: 'jwk' }) : null;
}

// Проверяет id_token Apple по её открытым ключам. Почте верим только из подписанного токена.
// nonce — случайная строка той вкладки, что открыла окно; в токене лежит её sha256, поэтому один украденный токен не подойдёт.
async function verifyAppleToken(idToken, nonce) {
  if (!APPLE_SERVICE_ID || typeof nonce !== 'string' || nonce.length < 16 || typeof idToken !== 'string' || !idToken || idToken.length > 4096) return null;
  try {
    const kid = jwt.decode(idToken, { complete: true })?.header?.kid;
    const key = kid && await appleKey(kid);
    if (!key) return null;
    const p = jwt.verify(idToken, key, { algorithms: ['RS256'], issuer: 'https://appleid.apple.com', audience: APPLE_SERVICE_ID });
    if (!p.sub || !p.exp || p.nonce !== crypto.createHash('sha256').update(nonce).digest('hex')) return null;
    return { appleId: p.sub, email: p.email && isTrue(p.email_verified) ? String(p.email).toLowerCase() : null };
  } catch (err) {
    logger.error(`Apple token verify failed: ${err.message}`);
    return null;
  }
}

// Проверяет подпись Telegram Login Widget (HMAC-SHA256, ключ = SHA256(bot_token)).
// data — объект полей от виджета (id, first_name, username, auth_date, hash, ...).
function verifyTelegramAuth(data) {
  if (!TELEGRAM_BOT_TOKEN || !data || !data.hash) return null;
  const { hash, ...fields } = data;
  const checkString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secretKey = crypto.createHash('sha256').update(TELEGRAM_BOT_TOKEN).digest();
  const hmac = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');
  // Constant-time сравнение (одинаковой длины) вместо !==
  const a = Buffer.from(hmac, 'hex');
  const b = Buffer.from(String(hash), 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  // Защита от повторного использования старых данных (24 часа)
  const authDate = parseInt(fields.auth_date, 10);
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;
  const name = [fields.first_name, fields.last_name].filter(Boolean).join(' ') || fields.username || 'Пользователь Telegram';
  return { telegramId: String(fields.id), name, username: fields.username || null, avatar: fields.photo_url || null };
}

module.exports = {
  config, googleEnabled, telegramEnabled, appleEnabled,
  verifyGoogleToken, verifyGoogleAccessToken, verifyAppleToken, verifyTelegramAuth,
};

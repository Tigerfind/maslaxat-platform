const crypto = require('crypto');

const given = (name) => { const v = String(process.env[name] || '').trim(); return v && !v.includes('CHANGE_ME') ? v : ''; };

const paymeConfigured = () => Boolean(given('PAYME_KEY') && given('PAYME_MERCHANT_ID'));
const clickConfigured = () => Boolean(given('CLICK_SERVICE_ID') && given('CLICK_MERCHANT_ID') && given('CLICK_SECRET_KEY'));

// Пока платим через Click; Payme берётся, только если подключён он один
const paymentProvider = () => (paymeConfigured() && !clickConfigured() ? 'payme' : 'click');
const paymentsConfigured = () => paymeConfigured() || clickConfigured();

// Без ключей оплату можно провести только вне прода: в проде это были бы бесплатные услуги
// Запись к юристу: BOOKING_ENABLED=1/0 на сервере решает сам, без него — открыта, когда есть чем платить. Приложение читает это из /system/capabilities, новая сборка не нужна
const bookingOpen = () => (process.env.BOOKING_ENABLED ? process.env.BOOKING_ENABLED === '1' : paymentsConfigured() || testPaymentsAllowed());
const testPaymentsAllowed = () => process.env.NODE_ENV !== 'production' && !process.env.PAYME_KEY && !process.env.CLICK_SECRET_KEY;

/** Ссылка на страницу оплаты. back — куда вернуть человека после Click. */
const checkoutUrl = ({ id, amount, provider }, back = '/payments') => {
  if (provider === 'click') {
    const q = new URLSearchParams({ service_id: given('CLICK_SERVICE_ID'), merchant_id: given('CLICK_MERCHANT_ID'), amount: Number(amount).toFixed(2), transaction_param: id });
    const site = String(process.env.FRONTEND_URL || '').split(',')[0].replace(/\/$/, '');
    if (site) q.set('return_url', `${site}${back}`);
    return `https://my.click.uz/services/pay?${q}`;
  }
  // Параметр называется consultation_id, но в нём всегда id платежа: так настроен кабинет Payme
  return `https://checkout.paycom.uz/${Buffer.from(`m=${given('PAYME_MERCHANT_ID')};ac.consultation_id=${id};a=${Number(amount) * 100}`).toString('base64')}`;
};

/** Подпись Click: md5 от полей запроса и секрета; на втором шаге (action=1) внутрь входит ещё merchant_prepare_id. */
const clickSigned = (b) => {
  const want = crypto.createHash('md5').update([
    b.click_trans_id, b.service_id, given('CLICK_SECRET_KEY'), b.merchant_trans_id, ...(String(b.action) === '1' ? [b.merchant_prepare_id] : []), b.amount, b.action, b.sign_time,
  ].join('')).digest();
  const got = Buffer.from(String(b.sign_string || ''), 'hex');
  return clickConfigured() && String(b.service_id) === given('CLICK_SERVICE_ID') && got.length === want.length && crypto.timingSafeEqual(got, want);
};

module.exports = { bookingOpen, checkoutUrl, clickConfigured, clickSigned, paymeConfigured, paymentProvider, paymentsConfigured, testPaymentsAllowed };

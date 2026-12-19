const paymeConfigured = () => {
  const key = String(process.env.PAYME_KEY || '').trim();
  const merchant = String(process.env.PAYME_MERCHANT_ID || '').trim();
  return Boolean(key && key !== 'CHANGE_ME' && merchant && merchant !== 'CHANGE_ME');
};

// Без реального Payme оплату можно провести только вне прода: в проде это были бы бесплатные услуги
const testPaymentsAllowed = () => process.env.NODE_ENV !== 'production' && !process.env.PAYME_KEY;

// Параметр называется consultation_id, но в нём всегда id платежа: так настроен кабинет Payme
const checkoutUrl = ({ id, amount }) => `https://checkout.paycom.uz/${Buffer.from(
  `m=${String(process.env.PAYME_MERCHANT_ID).trim()};ac.consultation_id=${id};a=${Number(amount) * 100}`,
).toString('base64')}`;

module.exports = { checkoutUrl, paymeConfigured, testPaymentsAllowed };

const net = require('net');

// На Railway req.ip — адрес промежуточного узла, он меняется от запроса к запросу (проверено на бою 21.12.2026), и лимиты по адресу не держались.
// Адрес посетителя узел кладёт в X-Real-IP и затирает присланный снаружи. Должно стоять до всех лимитов.
module.exports = (req, _res, next) => {
  const ip = req.headers['x-real-ip'];
  if (process.env.NODE_ENV === 'production' && net.isIP(ip || '')) Object.defineProperty(req, 'ip', { value: ip });
  next();
};

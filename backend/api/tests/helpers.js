const jwt = require('jsonwebtoken');
const db = require('../src/models');
const { hasData } = require('../src/services/dataTable');
const { sequelize, User, LawyerProfile } = db;

// Пересоздаёт схему в тестовой БД (чистый старт для набора тестов)
async function resetDb() {
  await sequelize.sync({ force: true });
  // Частичный уникальный индекс (как в миграции 20260807000000): в модели не объявлен
  // из-за underscored-мапинга при sync, поэтому создаём вручную — чтобы тестовая БД
  // совпадала с прод-схемой (одна не-отклонённая loyalty-бесплатная бронь на клиента).
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS consultations_loyalty_free_unique
    ON consultations (client_id)
    WHERE free_source = 'loyalty' AND status <> 'rejected'
  `);
  // Уникальный индекс на отзыв-на-консультацию (как миграция 20260808000001) —
  // чтобы тестовая БД совпадала с прод-схемой (findOrCreate атомарен).
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS reviews_consultation_id_unique
    ON reviews (consultation_id)
  `);
  // Частичный уникальный индекс на телефон (как миграция 20260818000000) —
  // один номер = один аккаунт (несколько NULL допускаются).
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_phone_unique
    ON users (phone) WHERE phone IS NOT NULL
  `);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_transaction_id_unique
    ON payments (provider, transaction_id) WHERE transaction_id IS NOT NULL
  `);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS messages_consultation_sender_client_message_unique
    ON messages (consultation_id, sender_id, client_message_id)
    WHERE client_message_id IS NOT NULL
  `);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS withdrawals_lawyer_idempotency_unique
    ON withdrawals (lawyer_id, idempotency_key) WHERE idempotency_key IS NOT NULL
  `);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS withdrawals_provider_transaction_unique
    ON withdrawals (provider, provider_transaction_id) WHERE provider_transaction_id IS NOT NULL
  `);
}

// Тексты законов в открытый репозиторий не кладём (docs/LEGAL_KNOWLEDGE.md): на GitHub такие проверки пропускаются, на ноутбуке идут
const lawTest = (...args) => (hasData('laws.jsonl.gz') ? test : test.skip)(...args); // test берём при вызове: файл читает и подготовка e2e, вне jest

// JWT в формате, который ждёт middleware/auth (payload { id })
function tokenFor(user) {
  return jwt.sign({ id: user.id }, process.env.JWT_SECRET);
}

// Быстрые фабрики тестовых записей
let lawyerSequence = 0;
async function makeClient(email = 'client@test.uz', overrides = {}) {
  // isVerified:true по умолчанию — тестовый клиент «с подтверждённым контактом»
  // (гейт бронирования требует верификацию). Тест на гейт передаёт isVerified:false.
  return User.create({
    name: 'Test Client', email, password: 'passw0rd', role: 'client', isActive: true, isVerified: true,
    ...(overrides.phone && !Object.prototype.hasOwnProperty.call(overrides, 'phoneVerifiedAt') ? { phoneVerifiedAt: new Date() } : {}),
    ...overrides,
  });
}
async function makeLawyer(email = 'lawyer@test.uz', profile = {}) {
  lawyerSequence += 1;
  const phone = `+998${String(900000000 + lawyerSequence).slice(-9)}`;
  const user = await User.create({ name: 'Test Lawyer', email, phone, phoneVerifiedAt: new Date(), password: 'passw0rd', role: 'lawyer', isActive: true, isVerified: true });
  // verificationStatus по умолчанию 'approved' — большинство тестов ждут, что юрист
  // сразу виден в каталоге и бронируется. Тест на модерацию передаёт своё значение.
  const lp = await LawyerProfile.create({
    userId: user.id, balance: 0, pendingBalance: 0, price: 100000,
    specialization: 'Гражданское право', specializations: ['Гражданское право'],
    professionalTitle: 'Тестовый адвокат', location: 'Ташкент', languages: ['ru', 'uz'],
    licenseNumber: `TEST-${lawyerSequence}`, licenseIssuer: 'Тестовая палата', licenseIssuedAt: '2020-01-01',
    timezone: 'Asia/Tashkent', consultationFormats: ['chat', 'audio', 'webrtc', 'zoom'], consultationDurations: [30, 60, 90],
    // description + schedule заполнены по умолчанию, чтобы профиль был «полным» для
    // гейта отправки на проверку (не хватает лишь документа — его тест грузит сам).
    description: 'Опытный юрист с многолетней практикой в различных областях права и судов.',
    schedule: { mon: { enabled: true, from: '09:00', to: '18:00' } },
    isAvailable: true, verificationStatus: 'approved', ...profile,
  });
  return { user, lp };
}
async function makeAdmin(email = 'admin@test.uz') {
  return User.create({ name: 'Test Admin', email, password: 'passw0rd', role: 'admin', isActive: true, isVerified: true });
}

module.exports = {
  lawTest,
  sequelize,
  models: db, // все модели (User, Promo, Notification, Withdrawal, SupportTicket, …)
  resetDb,
  tokenFor,
  makeClient,
  makeLawyer,
  makeAdmin,
};

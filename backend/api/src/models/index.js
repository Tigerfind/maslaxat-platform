const sequelize = require('../config/database');
const { DataTypes } = require('sequelize');
const bcrypt = require('bcryptjs');

// ─── USER MODEL ─────────────────────────────────────────────
const User = sequelize.define('User', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: { isEmail: true },
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  phone: {
    type: DataTypes.STRING,
  },
  phoneVerifiedAt: {
    type: DataTypes.DATE,
  },
  address: {
    type: DataTypes.STRING,
  },
  settings: {
    type: DataTypes.JSONB,
    defaultValue: {},
  },
  role: {
    type: DataTypes.ENUM('client', 'lawyer', 'admin'),
    defaultValue: 'client',
  },
  avatar: {
    type: DataTypes.STRING,
  },
  isVerified: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  legalAcceptedAt: { type: DataTypes.DATE },
  legalVersion: { type: DataTypes.STRING },
  aiConsent: { type: DataTypes.BOOLEAN }, // null — ещё не спрашивали
  aiConsentAt: { type: DataTypes.DATE },
  aiConsentVersion: { type: DataTypes.STRING },
  aiMemory: { type: DataTypes.BOOLEAN }, // память elex о человеке (services/userMemory): null — ещё не предлагали, работает только при true
  aiMemoryAt: { type: DataTypes.DATE },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  resetToken: {
    type: DataTypes.STRING,
  },
  resetTokenExpiry: {
    type: DataTypes.DATE,
  },
  verificationToken: {
    type: DataTypes.STRING,
  },
  verificationTokenExpiry: {
    type: DataTypes.DATE,
  },
  verificationAttempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  verificationSentAt: {
    type: DataTypes.DATE,
  },
  // Момент смены пароля — токены, выданные ДО него, отклоняются (сброс пароля
  // при компрометации выкидывает старые сессии).
  passwordChangedAt: {
    type: DataTypes.DATE,
  },
  // Соц-вход: идентификаторы провайдеров (заполняются при первом входе)
  googleId: {
    type: DataTypes.STRING,
  },
  telegramId: {
    type: DataTypes.STRING,
  },
  telegramBlockedAt: { type: DataTypes.DATE }, // человек закрыл бота: не пишем, пока не откроет снова
  appleId: {
    type: DataTypes.STRING,
  },
  // Двухфакторная аутентификация (TOTP). secret — base32; включается только
  // после подтверждения кодом. Резервные коды хранятся хешами (sha256).
  twoFactorSecret: {
    type: DataTypes.STRING,
  },
  twoFactorEnabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  twoFactorBackupCodes: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  docFacts: { type: DataTypes.TEXT }, // анкета для документов (паспорт, адрес), зашифрована secretBox
}, {
  hooks: {
    beforeCreate: async (user) => {
      if (user.password) {
        user.password = await bcrypt.hash(user.password, 12);
      }
    },
    beforeUpdate: async (user) => {
      if (user.changed('password')) {
        user.password = await bcrypt.hash(user.password, 12);
      }
    },
  },
  indexes: [
    { name: 'users_email_key', unique: true, fields: ['email'] },
  ],
});

User.prototype.comparePassword = function (password) {
  return bcrypt.compare(password, this.password);
};

User.prototype.toJSON = function () {
  const values = { ...this.get() };
  delete values.password;
  delete values.resetToken;
  delete values.resetTokenExpiry;
  delete values.verificationToken;
  delete values.verificationTokenExpiry;
  delete values.verificationAttempts;
  delete values.verificationSentAt;
  // Секрет и резервные коды 2FA не отдаём наружу никогда; флаг enabled — можно
  delete values.twoFactorSecret;
  delete values.twoFactorBackupCodes;
  delete values.docFacts; // паспорт и адрес отдаёт только GET /users/doc-facts самому человеку
  return values;
};

// ─── LAWYER PROFILE MODEL ───────────────────────────────────
const LawyerProfile = sequelize.define('LawyerProfile', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: { type: DataTypes.UUID, allowNull: false, unique: 'lawyer_profiles_user_id_unique' },
  // Основная специализация (для обратной совместимости: = specializations[0]).
  // Каталог/карточка исторически читают это поле; держим синхронно с массивом.
  specialization: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  // Все специализации юриста (мультивыбор). Источник истины; specialization = первая.
  specializations: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    defaultValue: [],
  },
  // Навыки своими словами (из LinkedIn Top Skills или вручную), до 15: «Due diligence», «Переговоры»
  skills: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
  description: {
    type: DataTypes.TEXT,
  },
  // Автоприветствие: авто-сообщение юриста при открытии чата (если сообщений ещё нет)
  greeting: {
    type: DataTypes.TEXT,
  },
  autoReports: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }, // первого числа клиентам уходит отчёт за прошлый месяц
  showOutcomes: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // подтверждённые клиентами итоги дел в открытом профиле
  professionalTitle: { type: DataTypes.STRING(180) },
  region: { type: DataTypes.STRING(120) },
  linkedinUrl: { type: DataTypes.TEXT },
  licenseNumber: { type: DataTypes.STRING(120) },
  licenseIssuer: { type: DataTypes.STRING(255) },
  licenseIssuedAt: { type: DataTypes.DATEONLY },
  licenseExpiresAt: { type: DataTypes.DATEONLY },
  timezone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Tashkent' },
  consultationFormats: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    allowNull: false,
    defaultValue: ['chat', 'audio', 'webrtc'],
  },
  consultationDurations: {
    type: DataTypes.ARRAY(DataTypes.INTEGER),
    allowNull: false,
    defaultValue: [30, 60, 90],
  },
  durationPrices: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  onboardingStep: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  verificationSubmittedAt: { type: DataTypes.DATE },
  schedulePolicyAcceptedAt: { type: DataTypes.DATE },
  experience: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  price: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  rating: {
    type: DataTypes.FLOAT,
    defaultValue: 0,
  },
  reviewsCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  completedCases: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  location: {
    type: DataTypes.STRING,
  },
  languages: {
    type: DataTypes.ARRAY(DataTypes.STRING),
    defaultValue: ['uz', 'ru'],
  },
  education: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  certificates: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  schedule: {
    type: DataTypes.JSONB,
    defaultValue: {},
  },
  isAvailable: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  balance: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0,
  },
  pendingBalance: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0,
  },
  // Модерация юриста админом (отдельно от User.isVerified — тот про подтверждение email).
  // pending → на проверке (в каталоге НЕ виден, бронировать нельзя);
  // approved → одобрен админом (виден, бронируется, галочка «Проверенный»);
  // rejected → отклонён (с причиной в rejectionReason), может подать снова.
  verificationStatus: {
    type: DataTypes.ENUM('pending', 'draft', 'pending_review', 'approved', 'rejected', 'suspended'),
    defaultValue: 'draft',
  },
  // Причина отклонения — показывается юристу, чтобы он исправил и подал снова.
  rejectionReason: {
    type: DataTypes.TEXT,
  },
});

// ─── CONSULTATION MODEL ─────────────────────────────────────
const Consultation = sequelize.define('Consultation', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  type: {
    type: DataTypes.ENUM('video', 'chat', 'phone'),
    defaultValue: 'video',
  },
  status: {
    type: DataTypes.ENUM('payment_pending', 'payment_expired', 'pending', 'accepted', 'rejected', 'in_progress', 'completed', 'cancelled'),
    defaultValue: 'pending',
  },
  paymentExpiresAt: { type: DataTypes.DATE },
  archivedAt: { type: DataTypes.DATE },
  cancelledAt: { type: DataTypes.DATE },
  cancelledBy: { type: DataTypes.ENUM('client', 'lawyer', 'admin', 'system') },
  cancellationType: {
    type: DataTypes.ENUM('client_cancelled', 'lawyer_cancelled', 'admin_cancelled', 'provider_cancelled', 'lawyer_rejected', 'payment_expired'),
  },
  cancellationReason: { type: DataTypes.TEXT },
  question: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // Список проблем клиента в одной записи (мультизапрос). question = первая проблема
  // (краткое резюме) для совместимости со списками/уведомлениями/напоминаниями.
  problems: {
    type: DataTypes.JSONB,
    defaultValue: [],
  },
  // Категория права (специализация) всей записи — id из справочника специализаций
  // (civil/family/…). Помогает юристу/фильтрам понять область. Необязательное.
  specialization: {
    type: DataTypes.STRING,
  },
  description: {
    type: DataTypes.TEXT,
  },
  preferredDate: {
    type: DataTypes.DATEONLY,
  },
  preferredTime: {
    type: DataTypes.STRING,
  },
  // Длительность в минутах (30/60/90) — влияет на цену
  duration: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 60,
  },
  // Фактическая длительность видеозвонка в секундах (по факту соединения)
  actualDuration: {
    type: DataTypes.INTEGER,
  },
  price: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  isFree: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  // Применённый промокод и подтверждение его атомарного резервирования.
  promoCode: {
    type: DataTypes.STRING,
  },
  promoReservedAt: { type: DataTypes.DATE },
  // Источник бесплатной брони: 'loyalty' (первая бесплатно) | 'subscription'
  // (включена в тариф) | null. Нужен, чтобы считать месячный лимит подписки
  // отдельно от акции лояльности.
  freeSource: {
    type: DataTypes.STRING,
  },
  notes: {
    type: DataTypes.TEXT,
  },
  // Приватная заметка ЮРИСТА по делу (подготовка, что спросить, фоллоу-ап).
  // Видна только юристу; клиенту НЕ показывается.
  lawyerNote: {
    type: DataTypes.TEXT,
  },
  lawyerSummary: { type: DataTypes.TEXT },
  // Напоминание за 1 час отправлено (чтобы не слать повторно)
  reminderSent: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  // ─── Биллинг «оплата через 5 минут звонка» (модель B: холд → захват) ───
  // Момент, когда ОБА участника оказались в видеозвонке (детект по socket-комнате).
  // От него отсчитываются 5 минут до захвата оплаты. null — оба ещё не встретились.
  callStartedAt: {
    type: DataTypes.DATE,
  },
  callLiveAt: { type: DataTypes.DATE }, // сейчас идёт разговор, с этого момента; null — не идёт. Каждый отрезок разговора — своя запись времени в деле
  // Юрист отметил работу завершённой; эскроу остаётся замороженным до
  // подтверждения клиента или решения администратора.
  lawyerEndedAt: {
    type: DataTypes.DATE,
  },
  // Момент захвата оплаты (списания с карты клиента) — на 5-й минуте разговора.
  chargedAt: {
    type: DataTypes.DATE,
  },
  // Статус биллинга:
  //  none     — бесплатная/не требует оплаты
  //  held     — карта авторизована при брони (деньги заморожены, не списаны)
  //  charged  — захвачено на 5-й минуте (деньги в эскроу/pendingBalance)
  //  released — эскроу отдан юристу при завершении
  //  failed   — захват не прошёл (нет холда/денег) — решает юрист/админ
  billingStatus: {
    type: DataTypes.ENUM('none', 'held', 'charged', 'released', 'failed'),
    defaultValue: 'none',
  },
  legalAcceptedAt: { type: DataTypes.DATE },
  legalVersion: { type: DataTypes.STRING },
  scheduledStartAt: { type: DataTypes.DATE },
  scheduledEndAt: { type: DataTypes.DATE },
  scheduleTimezone: { type: DataTypes.STRING(64) },
  acceptedAt: { type: DataTypes.DATE },
  meetingProvider: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'webrtc' },
  lifecycleStatus: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'confirmed' },
  lawyerFirstJoinedAt: { type: DataTypes.DATE },
  clientFirstJoinedAt: { type: DataTypes.DATE },
  conversationStartedAt: { type: DataTypes.DATE },
  finalLeftAt: { type: DataTypes.DATE },
  graceEndsAt: { type: DataTypes.DATE },
  noShowCheckedAt: { type: DataTypes.DATE },
  reminder24Sent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  reminder10Sent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  clientCaseId: { type: DataTypes.UUID },
  // Оценка консультации живёт ТОЛЬКО в таблице Review
  // (Consultation.hasOne(Review, as: 'consultationReview')). Мёртвые столбцы
  // rating/review удалены миграцией 20260724000000-remove-dead-consultation-columns.
  //
  // Частичный УНИКАЛЬНЫЙ индекс consultations_loyalty_free_unique (одна не-отклонённая
  // loyalty-бесплатная бронь на клиента) создаётся МИГРАЦИЕЙ 20260807000000 (dev/prod)
  // и вручную в tests/helpers.resetDb (тестовая БД через sync). В модели не объявлен:
  // Sequelize не underscore-мапит колонки в предикате частичного индекса при sync.
});

// ─── AI CONVERSATION MODEL ──────────────────────────────────
const AIConversation = sequelize.define('AIConversation', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  title: {
    type: DataTypes.STRING,
    defaultValue: 'Новый разговор',
  },
  category: {
    type: DataTypes.STRING,
  },
  // сжатая память беседы { text, upTo, n, lang } — см. services/chatMemory.js
  memory: {
    type: DataTypes.JSONB,
  },
});

// Факт о человеке из его беседы (services/userMemory): имя, язык или короткая строка
const AIFact = sequelize.define('AIFact', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  kind: { type: DataTypes.STRING(10), allowNull: false, validate: { isIn: [['name', 'lang', 'fact']] } },
  text: { type: DataTypes.STRING(120), allowNull: false },
}, { tableName: 'ai_facts', updatedAt: false });

const CLIENT_CASE_STATUSES = ['draft', 'collecting_documents', 'lawyer_review', 'consultation_scheduled', 'in_progress', 'waiting_for_client', 'waiting_for_lawyer', 'resolved', 'closed', 'archived'];
const ClientCase = sequelize.define('ClientCase', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  clientId: { type: DataTypes.UUID, allowNull: false },
  title: { type: DataTypes.STRING(200), allowNull: false },
  description: { type: DataTypes.TEXT },
  status: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'draft', validate: { isIn: [CLIENT_CASE_STATUSES] } },
  archivedAt: { type: DataTypes.DATE },
  // Разбор дела ИИ: null — не запускали, дальше analyzing | ready | failed
  analysisStatus: { type: DataTypes.STRING(20) },
  analysisError: { type: DataTypes.STRING },
  analysisStartedAt: { type: DataTypes.DATE }, // по нему виден разбор, прерванный перезапуском сервера
  analysis: { type: DataTypes.JSONB },
  doneSteps: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  board: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }, // начерченное людьми: { rev, sheets, links } (services/caseBoard)
  conversationId: { type: DataTypes.UUID }, // чат с ИИ по этому делу
}, { tableName: 'client_cases', indexes: [{ name: 'client_cases_client_status_updated_idx', fields: ['client_id', 'status', 'updated_at'] }] });

// Счётчик дневного лимита ИИ, когда нет Redis (см. middleware/aiLimit)
const AiUsage = sequelize.define('AiUsage', {
  key: { type: DataTypes.STRING, primaryKey: true },
  count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, { tableName: 'ai_usage', updatedAt: false });

const CaseDeadline = sequelize.define('CaseDeadline', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  clientCaseId: { type: DataTypes.UUID, allowNull: false },
  title: { type: DataTypes.STRING(200), allowNull: false },
  description: { type: DataTypes.TEXT },
  dueAt: { type: DataTypes.DATE, allowNull: false },
  timezone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Tashkent' },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending', validate: { isIn: [['pending', 'completed', 'cancelled']] } },
  priority: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'medium', validate: { isIn: [['low', 'medium', 'high', 'critical']] } },
  source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'manual', validate: { isIn: [['manual', 'consultation', 'document', 'ai', 'lawyer']] } },
  completedAt: { type: DataTypes.DATE },
}, { tableName: 'case_deadlines', indexes: [{ name: 'case_deadlines_case_due_idx', fields: ['client_case_id', 'due_at'] }, { name: 'case_deadlines_status_due_idx', fields: ['status', 'due_at'] }] });

const DeadlineReminder = sequelize.define('DeadlineReminder', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  deadlineId: { type: DataTypes.UUID, allowNull: false },
  channel: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'in_app', validate: { isIn: [['in_app', 'email', 'push', 'sms']] } },
  intervalMinutes: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0 } },
  remindAt: { type: DataTypes.DATE, allowNull: false },
  state: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'scheduled', validate: { isIn: [['scheduled', 'processing', 'sent', 'failed', 'cancelled']] } },
  attemptCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE, allowNull: false },
  leaseOwner: { type: DataTypes.STRING(120) },
  leaseExpiresAt: { type: DataTypes.DATE },
  sentAt: { type: DataTypes.DATE },
  lastError: { type: DataTypes.STRING(255) },
  idempotencyKey: { type: DataTypes.STRING(255), allowNull: false },
}, { tableName: 'deadline_reminders', indexes: [
  { name: 'deadline_reminders_job_idx', fields: ['state', 'next_attempt_at', 'lease_expires_at'] },
  { name: 'deadline_reminders_schedule_unique', unique: true, fields: ['deadline_id', 'channel', 'remind_at'] },
  { name: 'deadline_reminders_idempotency_unique', unique: true, fields: ['idempotency_key'] },
] });

const CaseAuditEvent = sequelize.define('CaseAuditEvent', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  clientCaseId: { type: DataTypes.UUID, allowNull: false },
  actorUserId: { type: DataTypes.UUID },
  eventType: { type: DataTypes.STRING(80), allowNull: false },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, {
  tableName: 'case_audit_events', updatedAt: false,
  indexes: [{ name: 'case_audit_events_case_created_idx', fields: ['client_case_id', 'created_at'] }],
  hooks: {
    beforeUpdate() { throw new Error('Case audit events are append-only'); },
    beforeDestroy() { throw new Error('Case audit events are append-only'); },
  },
});

// ─── LEGAL KNOWLEDGE BASE ───────────────────────────────────
// Полные тексты загружаются только из разрешённого/лицензированного корпуса.
// sourceUrl всегда ведёт на официальный оригинал, а версии не перезаписываются.
const LegalDocument = sequelize.define('LegalDocument', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  title: { type: DataTypes.STRING, allowNull: false },
  code: { type: DataTypes.STRING },
  language: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'ru' },
  sourceUrl: { type: DataTypes.TEXT, allowNull: false },
  version: { type: DataTypes.STRING, allowNull: false },
  effectiveFrom: { type: DataTypes.DATEONLY },
  effectiveTo: { type: DataTypes.DATEONLY },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  checksum: { type: DataTypes.STRING(64) },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, {
  indexes: [{ name: 'legal_documents_source_version_unique', unique: true, fields: ['source_url', 'version'] }],
});

const LegalChunk = sequelize.define('LegalChunk', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  ordinal: { type: DataTypes.INTEGER, allowNull: false },
  articleNumber: { type: DataTypes.STRING },
  heading: { type: DataTypes.TEXT },
  content: { type: DataTypes.TEXT, allowNull: false },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, {
  indexes: [{ name: 'legal_chunks_document_ordinal_unique', unique: true, fields: ['document_id', 'ordinal'] }],
});

// ─── AI MESSAGE MODEL ───────────────────────────────────────
const AIMessage = sequelize.define('AIMessage', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  text: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  isUser: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  category: {
    type: DataTypes.STRING,
  },
  sources: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
  fallback: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  helpful: { type: DataTypes.BOOLEAN }, // оценка ответа человеком: помог или нет; пусто — не оценивал
  pinned: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // закреплён человеком вверху беседы
  blocks: { type: DataTypes.JSONB }, // ячейки ответа от движка (services/aiEngine); пусто — фронт разбирает текст сам
});

// ─── DOCUMENT MODEL ─────────────────────────────────────────
const Document = sequelize.define('Document', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  type: {
    type: DataTypes.STRING,
  },
  size: {
    type: DataTypes.INTEGER,
  },
  path: {
    type: DataTypes.STRING,
  },
  status: {
    type: DataTypes.ENUM('pending', 'verified', 'issues', 'rejected'),
    defaultValue: 'pending',
  },
  aiAnalysis: {
    type: DataTypes.JSONB,
  },
  // Категория/папка документа (Договор, Доверенность, Заявление, Иск, Другое)
  category: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  clientCaseId: { type: DataTypes.UUID },
  archivedAt: { type: DataTypes.DATE },
});

// Путь на диске сервера наружу не отдаём
Document.prototype.toJSON = function toJSON() {
  const { path: _path, ...value } = this.get();
  return value;
};

// ─── LAWYER VERIFICATION DOCUMENT ───────────────────────────
// Верификационные документы юриста (диплом, лицензия/ордер, удостоверение).
// Видны ТОЛЬКО самому юристу и админу (не публично, не клиентам).
const LawyerDocument = sequelize.define('LawyerDocument', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  // Тип документа для проверки админом.
  type: {
    type: DataTypes.ENUM('diploma', 'license', 'certificate', 'id', 'other'),
    defaultValue: 'other',
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  path: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  mimeType: {
    type: DataTypes.STRING,
  },
  size: {
    type: DataTypes.INTEGER,
  },
  verifiedAt: { type: DataTypes.DATE },
  verifiedBy: {
    type: DataTypes.UUID,
    references: { model: 'users', key: 'id' },
    onDelete: 'SET NULL',
  },
});

const LawyerExperience = sequelize.define('LawyerExperience', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false },
  organization: { type: DataTypes.STRING(255), allowNull: false },
  position: { type: DataTypes.STRING(255), allowNull: false },
  startDate: { type: DataTypes.DATEONLY, allowNull: false },
  endDate: { type: DataTypes.DATEONLY },
  isCurrent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  description: { type: DataTypes.TEXT },
  displayOrder: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
}, { indexes: [{ name: 'lawyer_experiences_user_order_idx', fields: ['user_id', 'display_order'] }] });

const LawyerEducation = sequelize.define('LawyerEducation', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false },
  university: { type: DataTypes.STRING(255), allowNull: false },
  faculty: { type: DataTypes.STRING(255) },
  specialty: { type: DataTypes.STRING(255), allowNull: false },
  degree: { type: DataTypes.STRING(120) },
  startYear: { type: DataTypes.INTEGER },
  endYear: { type: DataTypes.INTEGER },
  country: { type: DataTypes.STRING(120) },
  city: { type: DataTypes.STRING(120) },
  displayOrder: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
}, { indexes: [{ name: 'lawyer_educations_user_order_idx', fields: ['user_id', 'display_order'] }] });

const LawyerCertificate = sequelize.define('LawyerCertificate', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false },
  documentId: { type: DataTypes.UUID },
  title: { type: DataTypes.STRING(255), allowNull: false },
  organization: { type: DataTypes.STRING(255) },
  issuedAt: { type: DataTypes.DATEONLY },
  credentialUrl: { type: DataTypes.TEXT },
  displayOrder: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
}, { indexes: [{ name: 'lawyer_certificates_user_order_idx', fields: ['user_id', 'display_order'] }] });

const LawyerOAuthAccount = sequelize.define('LawyerOAuthAccount', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false },
  provider: { type: DataTypes.STRING(32), allowNull: false },
  providerAccountId: { type: DataTypes.STRING(255), allowNull: false },
  providerEmail: { type: DataTypes.STRING(255) },
  lastLoginAt: { type: DataTypes.DATE },
}, {
  tableName: 'lawyer_oauth_accounts',
  indexes: [
    { name: 'lawyer_oauth_provider_subject_unique', unique: true, fields: ['provider', 'provider_account_id'] },
    { name: 'lawyer_oauth_user_provider_unique', unique: true, fields: ['user_id', 'provider'] },
  ],
});

const ZoomConnection = sequelize.define('ZoomConnection', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userId: { type: DataTypes.UUID, allowNull: false },
  zoomUserId: { type: DataTypes.STRING(255), allowNull: false },
  zoomAccountId: { type: DataTypes.STRING(255) },
  zoomEmail: { type: DataTypes.STRING(255) },
  accessTokenEncrypted: { type: DataTypes.TEXT, allowNull: false },
  refreshTokenEncrypted: { type: DataTypes.TEXT, allowNull: false },
  tokenExpiresAt: { type: DataTypes.DATE, allowNull: false },
  scopes: { type: DataTypes.ARRAY(DataTypes.STRING), allowNull: false, defaultValue: [] },
  status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'connected' },
  lastError: { type: DataTypes.TEXT },
  connectedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  disconnectedAt: { type: DataTypes.DATE },
}, { indexes: [
  { name: 'zoom_connections_user_unique', unique: true, fields: ['user_id'] },
  { name: 'zoom_connections_zoom_user_connected_unique', unique: true, fields: ['zoom_user_id'], where: { status: 'connected' } },
] });

const ConsultationMeeting = sequelize.define('ConsultationMeeting', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  consultationId: { type: DataTypes.UUID, allowNull: false },
  zoomConnectionId: { type: DataTypes.UUID },
  provider: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'zoom' },
  externalMeetingId: { type: DataTypes.STRING(255) },
  status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'creating' },
  joinUrlEncrypted: { type: DataTypes.TEXT },
  startUrlEncrypted: { type: DataTypes.TEXT },
  passcodeEncrypted: { type: DataTypes.TEXT },
  scheduledAt: { type: DataTypes.DATE },
  duration: { type: DataTypes.INTEGER },
  lastError: { type: DataTypes.TEXT },
  startedAt: { type: DataTypes.DATE },
  endedAt: { type: DataTypes.DATE },
  cancelledAt: { type: DataTypes.DATE },
  meetingUuid: { type: DataTypes.STRING(255) },
  desiredState: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'ready' },
  pendingOperation: { type: DataTypes.STRING(32) },
  operationVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  attemptCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE },
  lastAttemptAt: { type: DataTypes.DATE },
  leaseOwner: { type: DataTypes.STRING(120) },
  leaseExpiresAt: { type: DataTypes.DATE },
  idempotencyKey: { type: DataTypes.STRING(255) },
  lastHttpStatus: { type: DataTypes.INTEGER },
  providerRequestId: { type: DataTypes.STRING(255) },
  lastSafeError: { type: DataTypes.STRING(255) },
}, {
  indexes: [
    { name: 'consultation_meetings_consultation_unique', unique: true, fields: ['consultation_id'] },
    { name: 'consultation_meetings_provider_external_unique', unique: true, fields: ['provider', 'external_meeting_id'] },
  ],
});

const ZoomWebhookEvent = sequelize.define('ZoomWebhookEvent', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  requestId: { type: DataTypes.STRING(255), allowNull: false },
  event: { type: DataTypes.STRING(120), allowNull: false },
  payload: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'processed' },
  processedAt: { type: DataTypes.DATE },
  attemptCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  nextAttemptAt: { type: DataTypes.DATE },
  lastError: { type: DataTypes.STRING(255) },
}, { indexes: [{ name: 'zoom_webhook_events_request_unique', unique: true, fields: ['request_id'] }] });

const LawyerProfileStatusHistory = sequelize.define('LawyerProfileStatusHistory', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  lawyerProfileId: { type: DataTypes.UUID, allowNull: false },
  actorUserId: { type: DataTypes.UUID },
  fromStatus: { type: DataTypes.STRING(32) },
  toStatus: { type: DataTypes.STRING(32), allowNull: false },
  reason: { type: DataTypes.TEXT },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, {
  updatedAt: false,
  indexes: [{ name: 'lawyer_profile_status_history_profile_created_idx', fields: ['lawyer_profile_id', 'created_at'] }],
});

ZoomConnection.prototype.toJSON = function toJSON() {
  const value = { ...this.get() };
  delete value.accessTokenEncrypted;
  delete value.refreshTokenEncrypted;
  return value;
};
ConsultationMeeting.prototype.toJSON = function toJSON() {
  const value = { ...this.get() };
  delete value.joinUrlEncrypted;
  delete value.startUrlEncrypted;
  delete value.passcodeEncrypted;
  delete value.leaseOwner;
  return value;
};

const MeetingEvent = sequelize.define('MeetingEvent', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  consultationId: { type: DataTypes.UUID, allowNull: false },
  meetingId: { type: DataTypes.UUID },
  providerEventId: { type: DataTypes.STRING(255) },
  eventType: { type: DataTypes.STRING(80), allowNull: false },
  participantRole: { type: DataTypes.STRING(16) },
  occurredAt: { type: DataTypes.DATE, allowNull: false },
  correlationId: { type: DataTypes.STRING(64), allowNull: false },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, { tableName: 'meeting_events', updatedAt: false, indexes: [
  { name: 'meeting_events_provider_event_unique', unique: true, fields: ['provider_event_id'] },
  { name: 'meeting_events_consultation_occurred_idx', fields: ['consultation_id', 'occurred_at'] },
] });

// ─── CASE DOCUMENT (рабочие документы по консультации) ──────
// Файлы по конкретному делу (договор, черновик иска, справки). Видны ОБОИМ
// участникам консультации — клиенту и юристу. uploaderId — кто загрузил.
const CaseDocument = sequelize.define('CaseDocument', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  path: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  mimeType: {
    type: DataTypes.STRING,
  },
  size: {
    type: DataTypes.INTEGER,
  },
});

const CaseDocumentAnalysis = sequelize.define('CaseDocumentAnalysis', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  caseDocumentId: { type: DataTypes.UUID, allowNull: false },
  consultationId: { type: DataTypes.UUID, allowNull: false },
  requestedById: { type: DataTypes.UUID, allowNull: false },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'processing',
    validate: { isIn: [['processing', 'completed', 'failed']] },
  },
  result: { type: DataTypes.JSONB },
  model: { type: DataTypes.STRING(100), allowNull: false },
  promptVersion: { type: DataTypes.STRING(40), allowNull: false },
  completedAt: { type: DataTypes.DATE },
  lastError: { type: DataTypes.STRING(1000) },
}, {
  indexes: [
    { name: 'case_document_analyses_document_prompt_unique', unique: true, fields: ['case_document_id', 'prompt_version'] },
    { name: 'case_document_analyses_consultation_updated_idx', fields: ['consultation_id', 'updated_at'] },
    { name: 'case_document_analyses_requester_status_idx', fields: ['requested_by_id', 'status'] },
  ],
});

// ─── REVIEW MODEL ───────────────────────────────────────────
const Review = sequelize.define('Review', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  rating: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: { min: 1, max: 5 },
  },
  text: {
    type: DataTypes.TEXT,
  },
  // Скрыт админом (модерация) — не показывается публично и не влияет на рейтинг
  isHidden: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  replyText: {
    type: DataTypes.TEXT,
  },
  repliedAt: {
    type: DataTypes.DATE,
  },
  helpfulCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
});

// ─── NOTIFICATION MODEL ────────────────────────────────────
const Notification = sequelize.define('Notification', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  type: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  message: {
    type: DataTypes.TEXT,
  },
  isRead: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  telegramSentAt: { type: DataTypes.DATE }, // ушло в Telegram; пусто — не отправляли
  metadata: {
    type: DataTypes.JSONB,
    defaultValue: {},
  },
});

// ─── SPECIALIZATION MODEL ───────────────────────────────────
const Specialization = sequelize.define('Specialization', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  nameUz: {
    type: DataTypes.STRING,
  },
  nameEn: {
    type: DataTypes.STRING,
  },
  icon: {
    type: DataTypes.STRING,
    defaultValue: 'Gavel',
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  lawyerCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
}, {
  indexes: [{ name: 'specializations_name_key', unique: true, fields: ['name'] }],
});

// ─── MESSAGE MODEL (Chat between lawyer and client) ────────
const Message = sequelize.define('Message', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  text: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  isRead: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  clientMessageId: {
    type: DataTypes.STRING(128),
    allowNull: true,
  },
});

// ─── FAVORITE LAWYER MODEL ──────────────────────────────────
const FavoriteLawyer = sequelize.define('FavoriteLawyer', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
}, {
  indexes: [
    {
      unique: true,
      fields: ['client_id', 'lawyer_id'],
    },
  ],
});

// ─── SUBSCRIPTION MODEL ─────────────────────────────────────
const Subscription = sequelize.define('Subscription', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  plan: {
    type: DataTypes.ENUM('free', 'basic', 'pro'),
    defaultValue: 'free',
  },
  expiresAt: {
    type: DataTypes.DATE,
    allowNull: true, // null = бессрочно (для free)
  },
  price: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  // Откуда план: 'paid' | 'admin' | 'promo:КОД'; null у старых строк
  source: {
    type: DataTypes.STRING(64),
  },
  // Запас вопросов elex сверх дневного лимита (промокод «+N вопросов»); не сгорает в полночь
  aiBonus: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
});

// ─── PAYMENT MODEL ──────────────────────────────────────────
const Payment = sequelize.define('Payment', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  amount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  },
  currency: {
    type: DataTypes.STRING,
    defaultValue: 'UZS',
  },
  provider: {
    type: DataTypes.ENUM('payme', 'click', 'uzcard'),
    defaultValue: 'payme',
  },
  status: {
    type: DataTypes.ENUM('pending', 'paid', 'failed', 'refunded'),
    defaultValue: 'pending',
  },
  transactionId: {
    type: DataTypes.STRING,
  },
  providerResponse: {
    type: DataTypes.JSONB,
    defaultValue: {},
  },
  // Эскроу по этому платежу уже высвобождено юристу (pendingBalance → balance).
  // Признак привязан к ПЛАТЕЖУ, а не к изменяемому статусу консультации: повторное
  // завершение (в т.ч. после отката статуса) НЕ выплачивает второй раз.
  escrowReleased: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  refundStatus: {
    type: DataTypes.ENUM('none', 'requested', 'completed', 'failed'),
    allowNull: false,
    defaultValue: 'none',
  },
  refundRequestedAt: { type: DataTypes.DATE },
  refundedAt: { type: DataTypes.DATE },
  refundReason: { type: DataTypes.TEXT },
  refundRequestedBy: { type: DataTypes.UUID },
  // Платёж либо за консультацию (consultationId), либо по счёту за часы (invoiceId)
  invoiceId: { type: DataTypes.INTEGER },
});

// ─── ВЕДЕНИЕ ДЕЛА ПО ЧАСАМ ──────────────────────────────────
// Юрист предлагает ставку и потолок часов, клиент соглашается, часы идут в счёт.
const Matter = sequelize.define('Matter', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  lawyerId: { type: DataTypes.UUID, allowNull: false },
  clientId: { type: DataTypes.UUID, allowNull: false },
  consultationId: { type: DataTypes.UUID }, // null — клиент пришёл по приглашению юриста, без консультации
  clientCaseId: { type: DataTypes.UUID },
  title: { type: DataTypes.STRING(200), allowNull: false },
  scope: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
  category: { type: DataTypes.STRING },
  rate: { type: DataTypes.INTEGER, allowNull: false }, // сум за час
  hoursFrom: { type: DataTypes.INTEGER, allowNull: false },
  hoursTo: { type: DataTypes.INTEGER, allowNull: false }, // потолок: сверх него счёт не выставить
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'offered', validate: { isIn: [['offered', 'active', 'declined', 'closed']] } },
  requestedHoursTo: { type: DataTypes.INTEGER }, // юрист просит поднять потолок
  limitReason: { type: DataTypes.STRING(500) },
  acceptedAt: { type: DataTypes.DATE },
  closedAt: { type: DataTypes.DATE },
  caseSharedAt: { type: DataTypes.DATE }, // клиент открыл юристу материалы дела; null — закрыто
  board: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} }, // своя доска юриста (services/caseBoard), клиент её не видит
  stage: { type: DataTypes.STRING(20) }, // где дело сейчас: ставит юрист, видит клиент (matterService.STAGES)
  stageAt: { type: DataTypes.DATE },
  outcome: { type: DataTypes.STRING(20) }, // чем закончилось: matterService.OUTCOMES
  outcomeNote: { type: DataTypes.STRING(500) },
  outcomeAnswer: { type: DataTypes.STRING(12) }, // ответ клиента: confirmed | disputed
  outcomeAnsweredAt: { type: DataTypes.DATE },
}, { tableName: 'matters', indexes: [{ name: 'matters_lawyer_idx', fields: ['lawyer_id'] }, { name: 'matters_client_idx', fields: ['client_id'] }] });

// Приглашение своего клиента по ссылке: становится делом (matterId), когда клиент согласится
const MatterInvite = sequelize.define('MatterInvite', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  token: { type: DataTypes.STRING(64), allowNull: false },
  lawyerId: { type: DataTypes.UUID, allowNull: false },
  clientName: { type: DataTypes.STRING(120), allowNull: false },
  title: { type: DataTypes.STRING(200), allowNull: false },
  scope: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
  rate: { type: DataTypes.INTEGER, allowNull: false },
  hoursFrom: { type: DataTypes.INTEGER, allowNull: false },
  hoursTo: { type: DataTypes.INTEGER, allowNull: false },
  matterId: { type: DataTypes.UUID },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  revokedAt: { type: DataTypes.DATE },
}, { tableName: 'matter_invites', indexes: [{ name: 'matter_invites_lawyer_idx', fields: ['lawyer_id'] }, { name: 'matter_invites_token_key', unique: true, fields: ['token'] }] });
MatterInvite.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });

// Расшифровка разговора: появляется, только когда записать согласились оба
const CallTranscript = sequelize.define('CallTranscript', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  consultationId: { type: DataTypes.UUID, allowNull: false },
  status: { type: DataTypes.STRING(16), allowNull: false }, // asked | declined | recording | processing | ready | failed
  askedBy: { type: DataTypes.UUID, allowNull: false },
  language: { type: DataTypes.STRING(2), allowNull: false, defaultValue: 'ru' },
  startedAt: { type: DataTypes.DATE },
  stoppedAt: { type: DataTypes.DATE },
  segments: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] }, // [{ role, at (сек), text }]
  error: { type: DataTypes.STRING },
}, { tableName: 'call_transcripts', indexes: [{ name: 'call_transcripts_consultation_id_key', unique: true, fields: ['consultation_id'] }] });
CallTranscript.belongsTo(Consultation, { foreignKey: 'consultationId', onDelete: 'CASCADE' });

// Лист шаблона, который юрист отправил клиенту на заполнение
const SheetRequest = sequelize.define('SheetRequest', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  matterId: { type: DataTypes.UUID, allowNull: false },
  lawyerId: { type: DataTypes.UUID, allowNull: false },
  clientId: { type: DataTypes.UUID, allowNull: false },
  templateId: { type: DataTypes.UUID }, // документ юриста; может быть удалён позже
  title: { type: DataTypes.STRING(200), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  values: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  status: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'sent' }, // sent | filled
  lawyerDocumentId: { type: DataTypes.UUID },
  clientDocumentId: { type: DataTypes.UUID },
  filledAt: { type: DataTypes.DATE },
  remindedAt: { type: DataTypes.DATE }, // клиенту напомнили (один раз)
}, { tableName: 'sheet_requests', indexes: [{ name: 'sheet_requests_lawyer_idx', fields: ['lawyer_id'] }, { name: 'sheet_requests_client_idx', fields: ['client_id'] }] });

const TimeEntry = sequelize.define('TimeEntry', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  matterId: { type: DataTypes.UUID, allowNull: false },
  lawyerId: { type: DataTypes.UUID, allowNull: false },
  startedAt: { type: DataTypes.DATE, allowNull: false },
  minutes: { type: DataTypes.INTEGER }, // null — таймер ещё идёт
  pausedAt: { type: DataTypes.DATE }, // таймер стоит на паузе с этого момента
  pausedSeconds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, // сколько уже простоял на паузах
  note: { type: DataTypes.STRING(500), allowNull: false, defaultValue: '' },
  manual: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  invoiceId: { type: DataTypes.INTEGER }, // вошло в счёт — больше не меняется
  offReport: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // не включать в отчёт клиенту
  offReason: { type: DataTypes.STRING(20) }, // зачем сняли с отчёта: видит только юрист
  consultationId: { type: DataTypes.UUID }, // запись — время видеозвонка этой консультации
  paidApart: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // консультация оплачена отдельно: видна в деле, в часы, потолок и счёт не идёт
}, {
  tableName: 'time_entries',
  indexes: [
    { name: 'time_entries_matter_idx', fields: ['matter_id'] },
    { name: 'time_entries_one_running', unique: true, fields: ['lawyer_id'], where: { minutes: null } },
    { name: 'time_entries_call_unique', unique: true, fields: ['consultation_id', 'started_at'] }, // один отрезок звонка — одна запись, даже если оба конца сообщили о нём
  ],
});

const Invoice = sequelize.define('Invoice', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true }, // он же номер счёта
  matterId: { type: DataTypes.UUID, allowNull: false },
  minutes: { type: DataTypes.INTEGER, allowNull: false },
  rate: { type: DataTypes.INTEGER, allowNull: false },
  amount: { type: DataTypes.INTEGER, allowNull: false },
  lines: { type: DataTypes.JSONB, allowNull: false }, // снимок работ на день выставления
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'sent', validate: { isIn: [['sent', 'disputed', 'paid', 'cancelled']] } },
  disputeReason: { type: DataTypes.STRING(1000) },
  paidAt: { type: DataTypes.DATE },
}, { tableName: 'invoices', indexes: [{ name: 'invoices_matter_idx', fields: ['matter_id'] }] });

// ─── PHONE OTP MODEL ────────────────────────────────────────
// Одноразовые коды подтверждения для входа/регистрации по номеру телефона.
// Один активный код на номер (phone уникален) — перезаписывается при повторном запросе.
const PhoneOtp = sequelize.define('PhoneOtp', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  phone: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  code: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  expiresAt: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  attempts: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
}, {
  indexes: [{ name: 'phone_otps_phone_key', unique: true, fields: ['phone'] }],
});

// ─── ВХОД В ПРОГРАММУ ДЛЯ КОМПЬЮТЕРА ───────────────────────────
// Код с экрана программы юрист подтверждает на сайте; программа забирает вход по своему секрету (храним только его хэш)
const DesktopLink = sequelize.define('DesktopLink', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userCode: { type: DataTypes.STRING(9), allowNull: false },
  pollHash: { type: DataTypes.STRING(64), allowNull: false },
  userId: { type: DataTypes.UUID, allowNull: true },
  approvedAt: { type: DataTypes.DATE, allowNull: true },
  usedAt: { type: DataTypes.DATE, allowNull: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
}, {
  indexes: [{ name: 'desktop_links_poll_hash', unique: true, fields: ['poll_hash'] }, { name: 'desktop_links_user_code', unique: true, fields: ['user_code'] }],
});

// Завершённые входы: токен хранится отпечатком и только до конца своего срока
const RevokedToken = sequelize.define('RevokedToken', {
  tokenHash: { type: DataTypes.STRING(64), primaryKey: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
}, { tableName: 'revoked_tokens', updatedAt: false, indexes: [{ name: 'revoked_tokens_expires_idx', fields: ['expires_at'] }] });

// ─── SUPPORT TICKET MODEL ───────────────────────────────────
const SupportTicket = sequelize.define('SupportTicket', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  subject: {
    type: DataTypes.STRING,
  },
  message: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  status: {
    type: DataTypes.ENUM('open', 'in_progress', 'closed'),
    defaultValue: 'open',
  },
  // Ответ администратора автору обращения (+ когда ответили)
  response: {
    type: DataTypes.TEXT,
  },
  respondedAt: {
    type: DataTypes.DATE,
  },
});

// ─── PROMO CODE MODEL ───────────────────────────────────────
const Promo = sequelize.define('Promo', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  code: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  discountPercent: {
    type: DataTypes.INTEGER,
    allowNull: true, // null у кода на план
    validate: { min: 1, max: 100 },
  },
  // Код на план вместо скидки: 'basic' | 'pro'; null = скидка на консультацию
  plan: {
    type: DataTypes.STRING(16),
  },
  planDays: {
    type: DataTypes.INTEGER, // на сколько дней план; null = бессрочно
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  expiresAt: {
    type: DataTypes.DATE, // null = бессрочный
  },
  usageLimit: {
    type: DataTypes.INTEGER, // null = без лимита
  },
  usedCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  minAmount: {
    type: DataTypes.INTEGER, // минимальная сумма для применения
    defaultValue: 0,
  },
  // Что даёт код: 'discount' — скидка на запись, 'plan' — план на дни, 'ai' — +N вопросов elex
  kind: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'discount' },
  // Как код создавали в админке: days | gift | friends | discount | ai (только для подписи в списке)
  preset: { type: DataTypes.STRING(16) },
  aiCredits: { type: DataTypes.INTEGER },
  audience: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'all' }, // all | client | lawyer
  onePerUser: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  note: { type: DataTypes.STRING(200) }, // для кого или зачем; видит только админ
  createdBy: { type: DataTypes.UUID },
}, {
  indexes: [{ name: 'promos_code_key', unique: true, fields: ['code'] }],
});

// Журнал действий администратора: только добавление, правка и удаление запрещены
const AdminEvent = sequelize.define('AdminEvent', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  adminId: { type: DataTypes.UUID },
  action: { type: DataTypes.STRING(40), allowNull: false },
  targetType: { type: DataTypes.STRING(40) },
  targetId: { type: DataTypes.UUID },
  meta: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, {
  tableName: 'admin_events', updatedAt: false,
  indexes: [
    { name: 'admin_events_target_idx', fields: ['target_type', 'target_id', 'created_at'] },
    { name: 'admin_events_created_idx', fields: ['created_at'] },
  ],
  hooks: {
    beforeUpdate() { throw new Error('Admin events are append-only'); },
    beforeBulkUpdate() { throw new Error('Admin events are append-only'); },
    beforeDestroy() { throw new Error('Admin events are append-only'); },
    beforeBulkDestroy() { throw new Error('Admin events are append-only'); },
  },
});

// Кто воспользовался кодом на план: один раз на человека
const PromoRedemption = sequelize.define('PromoRedemption', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  promoId: { type: DataTypes.UUID, allowNull: false },
  userId: { type: DataTypes.UUID, allowNull: false },
}, {
  updatedAt: false,
  indexes: [{ name: 'promo_redemptions_promo_user_unique', unique: true, fields: ['promo_id', 'user_id'] }],
});

// ─── WITHDRAWAL MODEL (леджер выводов юриста) ───────────────
const Withdrawal = sequelize.define('Withdrawal', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  amount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  },
  status: {
    // pending — заявка принята; paid — реально переведено (Payme Transfer, Фаза 6);
    // failed/cancelled — служебные
    type: DataTypes.ENUM('pending', 'processing', 'paid', 'failed', 'cancelled'),
    defaultValue: 'pending',
  },
  provider: {
    type: DataTypes.STRING,
    defaultValue: 'manual',
  },
  note: {
    type: DataTypes.TEXT,
  },
  currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: 'UZS' },
  idempotencyKey: { type: DataTypes.STRING },
  providerTransactionId: { type: DataTypes.STRING },
  providerReference: { type: DataTypes.STRING },
  destinationSnapshot: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
  processingAt: { type: DataTypes.DATE },
  processedAt: { type: DataTypes.DATE },
  processedBy: { type: DataTypes.UUID },
  failureCode: { type: DataTypes.STRING },
  failureMessage: { type: DataTypes.TEXT },
});

const FinancialEvent = sequelize.define('FinancialEvent', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  consultationId: { type: DataTypes.UUID },
  paymentId: { type: DataTypes.UUID },
  withdrawalId: { type: DataTypes.UUID },
  actorUserId: { type: DataTypes.UUID },
  source: { type: DataTypes.STRING, allowNull: false },
  type: { type: DataTypes.STRING, allowNull: false },
  amount: { type: DataTypes.DECIMAL(12, 2) },
  idempotencyKey: { type: DataTypes.STRING, allowNull: false },
  metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
}, {
  updatedAt: false,
  indexes: [{ name: 'financial_events_idempotency_unique', unique: true, fields: ['idempotency_key'] }],
});

// Web-push подписка устройства (один пользователь → много устройств)
const PushSubscription = sequelize.define('PushSubscription', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  endpoint: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // { p256dh, auth } — ключи шифрования из PushSubscription.toJSON().keys
  keys: {
    type: DataTypes.JSONB,
    allowNull: false,
  },
}, {
  indexes: [{ name: 'push_subscriptions_endpoint_key', unique: true, fields: ['endpoint'] }],
});

// Телефон с приложением: ios — уведомления, ios_voip — звонки, android — всё сразу
const DeviceToken = sequelize.define('DeviceToken', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  token: { type: DataTypes.STRING(512), allowNull: false },
  kind: { type: DataTypes.STRING(12), allowNull: false },
}, {
  indexes: [{ name: 'device_tokens_token_key', unique: true, fields: ['token'] }],
});

// ─── ASSOCIATIONS ───────────────────────────────────────────

// User <-> LawyerProfile (1:1 for lawyers)
User.hasOne(LawyerProfile, { foreignKey: 'userId', as: 'profile' });
LawyerProfile.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasMany(LawyerExperience, { foreignKey: 'userId', as: 'lawyerExperiences', onDelete: 'CASCADE' });
LawyerExperience.belongsTo(User, { foreignKey: 'userId', as: 'lawyer' });
User.hasMany(LawyerEducation, { foreignKey: 'userId', as: 'lawyerEducations', onDelete: 'CASCADE' });
LawyerEducation.belongsTo(User, { foreignKey: 'userId', as: 'lawyer' });
User.hasMany(LawyerCertificate, { foreignKey: 'userId', as: 'lawyerCertificates', onDelete: 'CASCADE' });
LawyerCertificate.belongsTo(User, { foreignKey: 'userId', as: 'lawyer' });
User.hasMany(LawyerOAuthAccount, { foreignKey: 'userId', as: 'lawyerOAuthAccounts', onDelete: 'CASCADE' });
LawyerOAuthAccount.belongsTo(User, { foreignKey: 'userId', as: 'user' });
User.hasOne(ZoomConnection, { foreignKey: 'userId', as: 'zoomConnection', onDelete: 'CASCADE' });
ZoomConnection.belongsTo(User, { foreignKey: 'userId', as: 'lawyer' });
LawyerProfile.hasMany(LawyerProfileStatusHistory, { foreignKey: 'lawyerProfileId', as: 'statusHistory', onDelete: 'CASCADE' });
LawyerProfileStatusHistory.belongsTo(LawyerProfile, { foreignKey: 'lawyerProfileId', as: 'profile' });
LawyerProfileStatusHistory.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });

// Client <-> Consultation
User.hasMany(Consultation, { foreignKey: 'clientId', as: 'clientConsultations' });
Consultation.belongsTo(User, { foreignKey: 'clientId', as: 'client' });

// Lawyer <-> Consultation
User.hasMany(Consultation, { foreignKey: 'lawyerId', as: 'lawyerConsultations' });
Consultation.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });
Consultation.belongsTo(ClientCase, { foreignKey: 'clientCaseId', as: 'clientCase' });
Consultation.hasOne(ConsultationMeeting, { foreignKey: 'consultationId', as: 'meeting', onDelete: 'CASCADE' });
ConsultationMeeting.belongsTo(Consultation, { foreignKey: 'consultationId', as: 'consultation' });
ZoomConnection.hasMany(ConsultationMeeting, { foreignKey: 'zoomConnectionId', as: 'meetings' });
ConsultationMeeting.belongsTo(ZoomConnection, { foreignKey: 'zoomConnectionId', as: 'zoomConnection' });
Consultation.hasMany(MeetingEvent, { foreignKey: 'consultationId', as: 'meetingEvents', onDelete: 'CASCADE' });
MeetingEvent.belongsTo(Consultation, { foreignKey: 'consultationId', as: 'consultation' });
ConsultationMeeting.hasMany(MeetingEvent, { foreignKey: 'meetingId', as: 'events', onDelete: 'SET NULL' });
MeetingEvent.belongsTo(ConsultationMeeting, { foreignKey: 'meetingId', as: 'meeting' });

// User <-> AIConversation
User.hasMany(AIConversation, { foreignKey: 'userId', as: 'conversations' });
AIConversation.belongsTo(User, { foreignKey: 'userId' });

// Факт живёт, пока живы беседа и аккаунт: стирает сама база, каким бы путём их ни удалили
User.hasMany(AIFact, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
AIFact.belongsTo(User, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
AIConversation.hasMany(AIFact, { foreignKey: { name: 'conversationId', allowNull: false }, onDelete: 'CASCADE' });
AIFact.belongsTo(AIConversation, { foreignKey: { name: 'conversationId', allowNull: false }, onDelete: 'CASCADE', as: 'conversation' });

// AIConversation <-> AIMessage
AIConversation.hasMany(AIMessage, { foreignKey: 'conversationId', as: 'messages' });
AIMessage.belongsTo(AIConversation, { foreignKey: 'conversationId' });

LegalDocument.hasMany(LegalChunk, { foreignKey: 'documentId', as: 'chunks', onDelete: 'CASCADE' });
LegalChunk.belongsTo(LegalDocument, { foreignKey: 'documentId', as: 'document' });

// User <-> Document
User.hasMany(Document, { foreignKey: 'userId', as: 'documents' });
Document.belongsTo(User, { foreignKey: 'userId' });
Document.belongsTo(ClientCase, { foreignKey: 'clientCaseId', as: 'clientCase' });

ClientCase.belongsTo(User, { foreignKey: 'clientId', as: 'client' });
User.hasMany(ClientCase, { foreignKey: 'clientId', as: 'clientCases' });
ClientCase.hasMany(Consultation, { foreignKey: 'clientCaseId', as: 'consultations' });
ClientCase.hasMany(Document, { foreignKey: 'clientCaseId', as: 'documents' });
ClientCase.hasMany(CaseDeadline, { foreignKey: 'clientCaseId', as: 'deadlines', onDelete: 'CASCADE' });
CaseDeadline.belongsTo(ClientCase, { foreignKey: 'clientCaseId', as: 'clientCase' });
CaseDeadline.hasMany(DeadlineReminder, { foreignKey: 'deadlineId', as: 'reminders', onDelete: 'CASCADE' });
DeadlineReminder.belongsTo(CaseDeadline, { foreignKey: 'deadlineId', as: 'deadline' });
ClientCase.hasMany(CaseAuditEvent, { foreignKey: 'clientCaseId', as: 'events', onDelete: 'RESTRICT' });
CaseAuditEvent.belongsTo(ClientCase, { foreignKey: 'clientCaseId', as: 'clientCase' });
CaseAuditEvent.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });
User.hasMany(CaseAuditEvent, { foreignKey: 'actorUserId', as: 'caseAuditEvents' });

Consultation.addHook('afterUpdate', 'auditLinkedCaseLifecycle', async (consultation, options) => {
  if (!consultation.clientCaseId || !consultation.changed('status')) return;
  await CaseAuditEvent.create({
    clientCaseId: consultation.clientCaseId,
    actorUserId: options.actorUserId || null,
    eventType: 'consultation_status_changed',
    metadata: { consultationId: consultation.id, from: consultation.previous('status'), to: consultation.status },
  }, { transaction: options.transaction });
});

Payment.addHook('afterUpdate', 'auditLinkedCasePayment', async (payment, options) => {
  if (!payment.changed('status') && !payment.changed('refundStatus')) return;
  const consultation = await Consultation.findByPk(payment.consultationId, { attributes: ['clientCaseId'], transaction: options.transaction });
  if (!consultation?.clientCaseId) return;
  await CaseAuditEvent.create({
    clientCaseId: consultation.clientCaseId,
    actorUserId: options.actorUserId || null,
    eventType: payment.changed('refundStatus') ? 'refund_status_changed' : 'payment_status_changed',
    metadata: { paymentId: payment.id, status: payment.status, refundStatus: payment.refundStatus },
  }, { transaction: options.transaction });
});

// Lawyer (User) <-> LawyerDocument (верификационные документы)
User.hasMany(LawyerDocument, { foreignKey: 'userId', as: 'lawyerDocuments' });
LawyerDocument.belongsTo(User, { foreignKey: 'userId' });
LawyerCertificate.belongsTo(LawyerDocument, { foreignKey: 'documentId', as: 'document' });
LawyerDocument.hasOne(LawyerCertificate, { foreignKey: 'documentId', as: 'certificate' });

// Consultation <-> CaseDocument (рабочие документы по делу); uploader — автор загрузки
Consultation.hasMany(CaseDocument, { foreignKey: 'consultationId', as: 'caseDocuments' });
CaseDocument.belongsTo(Consultation, { foreignKey: 'consultationId' });
User.hasMany(CaseDocument, { foreignKey: 'uploaderId', as: 'uploadedCaseDocuments' });
CaseDocument.belongsTo(User, { foreignKey: 'uploaderId', as: 'uploader' });
CaseDocument.hasMany(CaseDocumentAnalysis, { foreignKey: 'caseDocumentId', as: 'analyses', onDelete: 'CASCADE' });
CaseDocumentAnalysis.belongsTo(CaseDocument, { foreignKey: 'caseDocumentId', as: 'caseDocument' });
Consultation.hasMany(CaseDocumentAnalysis, { foreignKey: 'consultationId', as: 'caseDocumentAnalyses', onDelete: 'CASCADE' });
CaseDocumentAnalysis.belongsTo(Consultation, { foreignKey: 'consultationId', as: 'consultation' });
User.hasMany(CaseDocumentAnalysis, { foreignKey: 'requestedById', as: 'requestedCaseDocumentAnalyses' });
CaseDocumentAnalysis.belongsTo(User, { foreignKey: 'requestedById', as: 'requestedBy' });

// Client <-> Review (author)
User.hasMany(Review, { foreignKey: 'clientId', as: 'writtenReviews' });
Review.belongsTo(User, { foreignKey: 'clientId', as: 'client' });

// Lawyer <-> Review (target)
User.hasMany(Review, { foreignKey: 'lawyerId', as: 'receivedReviews' });
Review.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });

// Consultation <-> Review
Consultation.hasOne(Review, { foreignKey: 'consultationId', as: 'consultationReview' });
Review.belongsTo(Consultation, { foreignKey: 'consultationId' });

// User <-> Notification
User.hasMany(Notification, { foreignKey: 'userId', as: 'notifications' });
Notification.belongsTo(User, { foreignKey: 'userId' });

// User <-> PushSubscription (web-push устройства)
User.hasMany(PushSubscription, { foreignKey: 'userId', as: 'pushSubscriptions' });
PushSubscription.belongsTo(User, { foreignKey: 'userId' });
DeviceToken.belongsTo(User, { foreignKey: 'userId', onDelete: 'CASCADE' });
// Сменили пароль или закрыли доступ — прежние входы недействительны, и их телефоны больше не звонят; действующий запишется снова
User.addHook('afterUpdate', 'forgetPhones', async (user, { transaction }) => {
  if (user.changed('passwordChangedAt') || (user.changed('isActive') && !user.isActive)) await DeviceToken.destroy({ where: { userId: user.id }, transaction });
});

// Consultation <-> Message (chat)
Consultation.hasMany(Message, { foreignKey: 'consultationId', as: 'messages' });
Message.belongsTo(Consultation, { foreignKey: 'consultationId' });

// User (sender) <-> Message
User.hasMany(Message, { foreignKey: 'senderId', as: 'sentMessages' });
Message.belongsTo(User, { foreignKey: 'senderId', as: 'sender' });

// Client <-> FavoriteLawyer
User.hasMany(FavoriteLawyer, { foreignKey: 'clientId', as: 'favorites' });
FavoriteLawyer.belongsTo(User, { foreignKey: 'clientId', as: 'client' });

// Lawyer <-> FavoriteLawyer
User.hasMany(FavoriteLawyer, { foreignKey: 'lawyerId', as: 'favoritedBy' });
FavoriteLawyer.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });

// Payment <-> Consultation
Consultation.hasMany(Payment, { foreignKey: 'consultationId', as: 'payments' });
Payment.belongsTo(Consultation, { foreignKey: 'consultationId' });

// Payment <-> User (payer)
User.hasMany(Payment, { foreignKey: 'userId', as: 'payments' });
Payment.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Matter.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });
Matter.belongsTo(User, { foreignKey: 'clientId', as: 'client' });
Matter.hasMany(TimeEntry, { foreignKey: 'matterId', as: 'entries' });
SheetRequest.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });
SheetRequest.belongsTo(User, { foreignKey: 'clientId', as: 'client' });
TimeEntry.belongsTo(Matter, { foreignKey: 'matterId', as: 'matter' });
Matter.hasMany(Invoice, { foreignKey: 'matterId', as: 'invoices' });
Invoice.belongsTo(Matter, { foreignKey: 'matterId', as: 'matter' });
Payment.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });

User.hasMany(Withdrawal, { foreignKey: 'lawyerId', as: 'withdrawals' });
Withdrawal.belongsTo(User, { foreignKey: 'lawyerId', as: 'lawyer' });

Promo.hasMany(PromoRedemption, { foreignKey: 'promoId', as: 'redemptions', onDelete: 'CASCADE' });
PromoRedemption.belongsTo(Promo, { foreignKey: 'promoId' });
PromoRedemption.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// User <-> Subscription (1:1 — у каждого пользователя одна активная подписка)
User.hasOne(Subscription, { foreignKey: 'userId', as: 'subscription' });
Subscription.belongsTo(User, { foreignKey: 'userId' });

// User <-> SupportTicket
User.hasMany(SupportTicket, { foreignKey: 'userId', as: 'supportTickets' });
SupportTicket.belongsTo(User, { foreignKey: 'userId', as: 'user' });

module.exports = {
  sequelize,
  User,
  LawyerProfile,
  LawyerExperience,
  LawyerEducation,
  LawyerCertificate,
  LawyerOAuthAccount,
  ZoomConnection,
  ConsultationMeeting,
  ZoomWebhookEvent,
  MeetingEvent,
  LawyerProfileStatusHistory,
  Consultation,
  AIConversation,
  AIFact,
  AIMessage,
  LegalDocument,
  LegalChunk,
  Document,
  LawyerDocument,
  CaseDocument,
  CaseDocumentAnalysis,
  Review,
  Notification,
  Specialization,
  Message,
  FavoriteLawyer,
  Payment,
  Matter,
  MatterInvite,
  CallTranscript,
  SheetRequest,
  TimeEntry,
  Invoice,
  Subscription,
  SupportTicket,
  Promo,
  PromoRedemption,
  AdminEvent,
  Withdrawal,
  FinancialEvent,
  PushSubscription,
  DeviceToken,
  PhoneOtp,
  DesktopLink,
  RevokedToken,
  ClientCase,
  AiUsage,
  CaseDeadline,
  DeadlineReminder,
  CaseAuditEvent,
  CLIENT_CASE_STATUSES,
};

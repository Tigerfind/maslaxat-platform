# eMaslaXat — CLAUDE.md (Главный файл для автономной разработки)

## КОНТЕКСТ ПРОДУКТА
Юридическая платформа для Узбекистана. Клиент описывает ситуацию →
AI отвечает по законам РУз бесплатно → при необходимости бронирует
видеозвонок с реальным юристом за деньги. Цель: заменить поход в офис.

## СТЕК
- Frontend: React 18 + Redux Toolkit + MUI 5 (порт 3000)
- Backend: Express 4.18 + Node.js 18 (порт 3001)
- ORM: Sequelize 6.35 + PostgreSQL 16
- Кэш: Redis 7
- Реалтайм: Socket.io 4.8
- Видео: simple-peer (WebRTC P2P)
- AI: @anthropic-ai/sdk (Claude Sonnet) — РЕАЛЬНЫЙ КЛЮЧ В .env
- Auth: JWT 7d + bcrypt 12 rounds

## КОМАНДЫ
```bash
# Backend
cd backend/api && npm run dev      # порт 3001
# Frontend
cd frontend && npm start           # порт 3000
# БД (нет миграций, sync alter)
cd backend/api && node src/seeds/index.js  # сидирование
```

## ТЕСТОВЫЕ АККАУНТЫ
- client@maslaxat.uz / client123
- admin@maslaxat.uz / admin123
- lawyer1@maslaxat.uz / lawyer123 (из seed)

## ЧТО РЕАЛЬНО РАБОТАЕТ (не трогать без причины)
- Регистрация/логин JWT
- Поиск юристов с фильтрами
- Бронирование консультаций
- Видеозвонки WebRTC P2P
- AI-чат Claude Sonnet (реальный API)
- Загрузка/удаление документов
- Расписание юриста
- Отзывы
- Мультиязычность RU/UZ/EN
- Админ панель (юристы, пользователи, специализации)

## ЧТО СЛОМАНО / ЗАГЛУШКИ (чинить по приоритету)

### КРИТИЧНО:
1. `POST /api/documents/:id/ai-check` → возвращает random 70-100 (ЗАГЛУШКА)
   Нужно: реальный анализ через Claude API, читать файл, вернуть структуру
2. Уведомления — модель есть, badge есть, но уведомления не генерируются
   Нужно: при каждом событии (бронь, подтверждение, отзыв) создавать Notification
3. Настройки профиля — UI есть, поля не сохраняются
   Нужно: PUT /api/users/profile endpoint сохраняющий все поля
4. Чат-консультации — нет текстового чата юрист↔клиент
   Нужно: модель Message, Socket.io чат, страница /consultations/chat/:id
5. График активности юриста — данные нули
   Нужно: считать реальные консультации за 7 дней из БД

### ВАЖНО:
6. Оплата — нет совсем. Консультации бронируются бесплатно
   Нужно: модель Payment, интеграция Payme (приоритет для РУз)
7. Сброс пароля — нет endpoint
8. Верификация email — поле isVerified есть, логики нет
9. Активность/responseRate юриста — всегда dash

## ПЛАН РАЗРАБОТКИ — ВЫПОЛНЯТЬ ПО ПОРЯДКУ

### БЛОК A — Заглушки → Реальные функции (делать сейчас)

**A1. AI анализ документов (файл: backend/api/src/routes/documents.js)**
Текущее: возвращает `{ score: Math.random() * 30 + 70 }`
Нужное:
```javascript
// Читать файл из ./uploads по document.path
// Если PDF — конвертировать в текст (pdf-parse)
// Если изображение — base64
// Отправить в Claude API с промптом:
const systemPrompt = `Ты юридический эксперт по законодательству Узбекистана.
Проанализируй документ и верни JSON:
{
  "documentType": "тип документа",
  "summary": "краткое содержание",
  "risks": ["риск1", "риск2"],
  "recommendations": ["действие1", "действие2"],
  "relevantLaws": ["ГК РУз ст.XXX", ...],
  "score": 0-100 (качество документа),
  "language": "ru/uz"
}
Отвечай на том же языке что документ.`
// Сохранить в document.aiAnalysis, вернуть клиенту
```

**A2. Система уведомлений (файл: backend/api/src/services/notificationService.js)**
Создать сервис и вызывать при каждом событии:
```javascript
// Создать файл: backend/api/src/services/notificationService.js
const createNotification = async (userId, type, title, message, metadata = {}) => {
  return await Notification.create({ userId, type, title, message, metadata });
};

// Вызывать из routes:
// При бронировании → уведомить юриста
// При подтверждении брони → уведомить клиента
// При новом отзыве → уведомить юриста
// При начале видеозвонка → уведомить обоих
// При завершении → уведомить обоих

// API endpoint для отметки прочитанным:
// PATCH /api/notifications/:id/read
// PATCH /api/notifications/read-all
// GET /api/notifications (с пагинацией)
```

**A3. График активности юриста**
```javascript
// В GET /api/dashboard/lawyer/stats добавить:
const weeklyActivity = await Consultation.findAll({
  where: {
    lawyerId: userId,
    createdAt: { [Op.gte]: moment().subtract(7, 'days').toDate() }
  },
  attributes: [
    [fn('DATE', col('createdAt')), 'date'],
    [fn('COUNT', col('id')), 'count']
  ],
  group: [fn('DATE', col('createdAt'))],
  raw: true
});
// Вернуть массив [{day: 'Пн', count: 3}, ...]
```

**A4. Текстовый чат юрист↔клиент**
Создать:
- Модель Message: { consultationId, senderId, text, isRead, createdAt }
- Socket.io события: join-chat, send-message, message-received, typing
- Страница: /consultations/chat/:id
- Компонент ChatWindow с историей и полем ввода
- Кнопка "Открыть чат" в карточке консультации

**A5. Настройки профиля**
```javascript
// Backend: PUT /api/users/profile
// Поля: name, phone, avatar (multer), password (с проверкой старого)
// Frontend: ProfilePageGlass и SettingsPageGlass вызывают этот endpoint
```

---

### БЛОК B — Оплата через Payme

**B1. Модели**
```javascript
// Добавить в models/index.js:
Payment: {
  consultationId, userId, amount, currency: 'UZS',
  provider: enum('payme', 'click', 'uzcard'),
  status: enum('pending', 'paid', 'failed', 'refunded'),
  transactionId, providerResponse: JSON
}
```

**B2. Флоу оплаты**
1. Клиент бронирует → создаётся Consultation со статусом payment_pending
2. Редирект на Payme checkout с суммой
3. Payme webhook → POST /api/payments/webhook → меняет статус на paid
4. Consultation статус → pending (ждёт подтверждения юриста)
5. Деньги хранятся на балансе платформы
6. После завершения консультации → баланс юриста +сумма

**B3. Эскроу логика**
```javascript
// LawyerProfile добавить: balance: decimal, pendingBalance: decimal
// При завершении консультации:
// pendingBalance → balance (через 24 часа или сразу)
// Endpoint: POST /api/lawyer/withdraw (вывод баланса)
```

---

### БЛОК C — Удержание пользователей (anti-churn)

**C1. Скрыть контакты юриста**
```javascript
// В GET /api/lawyers и GET /api/lawyers/:id
// НЕ возвращать phone, email юриста клиентам
// В чате: если юрист пишет номер телефона → заменить на ***
// Socket.io middleware для фильтрации:
socket.use((packet, next) => {
  if (packet[0] === 'send-message') {
    packet[1].text = packet[1].text.replace(
      /(\+?998\s?\d{2}\s?\d{3}\s?\d{2}\s?\d{2})/g, '***'
    );
  }
  next();
});
```

**C2. Юридическое досье клиента — страница /profile/portfolio**
Показывать всё что накоплено на платформе:
- Все документы с AI анализом
- История всех консультаций с кратким резюме
- Сохранённые AI-чаты
- Избранные юристы
Цель: показать ценность которую нельзя "перенести" при уходе

**C3. Подписки**
```javascript
// Модель Subscription: { userId, plan: enum('free','basic','pro'), expiresAt }
// FREE: 3 AI-запроса в день (проверять счётчик в /api/ai/chat/message)
// BASIC (99,000 сум): безлимит AI + 1 бесплатная консультация/месяц
// PRO (299,000 сум): безлимит AI + 3 консультации + приоритет в поиске
// Middleware checkSubscription() перед AI endpoints
```

**C4. Избранные юристы**
```javascript
// Модель FavoriteLawyer: { clientId, lawyerId }
// POST /api/favorites/:lawyerId (добавить)
// DELETE /api/favorites/:lawyerId (убрать)
// GET /api/favorites (список)
// В карточке юриста кнопка ♡ / ♥
// После завершения консультации: попап "Добавить в избранное?"
```

---

### БЛОК D — UX улучшения дашбордов

**D1. Дашборд клиента — AI-чат в центр**
Текущий путь к AI: /ai-chat (отдельная страница)
Нужное: на /dashboard встроить мини-чат прямо в страницу
```jsx
// Компонент QuickAIChat на дашборде:
// - Поле ввода с placeholder "Опишите вашу ситуацию..."
// - Последние 3 сообщения видны
// - Кнопка "Открыть полный чат" → /ai-chat
// - 5 кнопок быстрых вопросов: Трудовые споры | Аренда | Семья | Бизнес | Штрафы
```

**D2. Онбординг для новых юристов**
При первом входе (LawyerProfile.completedCases === 0 AND reviewsCount === 0):
```jsx
// Показать OnboardingWizard компонент:
// Шаг 1: Фото и описание (обязательно)
// Шаг 2: Специализации (минимум 1)
// Шаг 3: Расписание (минимум 3 слота в неделю)
// Шаг 4: Прайс-лист
// Пока не заполнено — профиль не виден в каталоге (isAvailable: false)
```

**D3. Пустые состояния**
Везде где список пустой добавить:
```jsx
// Компонент EmptyState({ icon, title, subtitle, actionLabel, onAction })
// Примеры:
// Консультации: "Ещё нет консультаций" + "Найти юриста →"
// Документы: "Загрузите документ для анализа AI" + "Загрузить →"
// Отзывы: "Пока нет отзывов" (без кнопки)
// Уведомления: "Всё прочитано ✓"
```

---

### БЛОК E — Мобильная адаптация

**E1. Bottom Navigation**
```jsx
// Компонент MobileBottomNav (показывать только на xs/sm breakpoint):
// [Главная] [Юристы] [Консультации] [Документы] [Профиль]
// Фиксированный внизу, z-index 1000
// Добавить padding-bottom: 64px к Layout на мобиле
```

**E2. Карточки метрик**
```jsx
// На xs: grid 2 колонки (не 4)
// <Grid item xs={6} sm={6} md={3}>
```

**E3. Каталог юристов на мобиле**
```jsx
// Фильтры: не сайдбар, а кнопка "Фильтры" → Drawer снизу
// Карточки: 1 в ряд на xs
```

**E4. Таблицы на мобиле**
```jsx
// Все MUI Table → на xs заменить на карточки
// Компонент ResponsiveTable({ columns, rows })
// На xs рендерит каждую строку как карточку
```

**E5. Минимальные размеры кнопок**
```jsx
// В axelionTheme.js:
MuiButton: { styleOverrides: { root: { minHeight: 44 } } }
MuiIconButton: { styleOverrides: { root: { minWidth: 44, minHeight: 44 } } }
```

---

### БЛОК F — Системные улучшения

**F1. Сброс пароля**
```javascript
// POST /api/auth/forgot-password → генерировать token, отправить email (nodemailer)
// POST /api/auth/reset-password → проверить token, обновить пароль
// Хранить resetToken + resetTokenExpiry в User модели
```

**F2. Верификация email**
```javascript
// При регистрации: генерировать verificationToken
// Отправить email с ссылкой /verify-email?token=xxx
// GET /api/auth/verify-email/:token → isVerified: true
// В UI: показывать баннер "Подтвердите email" если !isVerified
```

**F3. Rate limiting для AI**
```javascript
// Уже есть общий rate limit (200 req/15min)
// Добавить специфичный для /api/ai:
// FREE: 3 запроса в день (Redis counter по userId)
// BASIC/PRO: безлимит
```

**F4. Логирование ошибок**
```javascript
// Добавить winston или pino в backend
// Все необработанные ошибки → файл logs/error.log
// В продакшне: не возвращать stack trace клиенту
```

---

## ПРАВИЛА АВТОНОМНОЙ РАБОТЫ

1. Читай этот файл перед каждой задачей
2. Проверяй стек — не устанавливай дублирующие библиотеки
3. После каждого изменения backend: перезапусти сервер, проверь что нет ошибок
4. После каждого изменения frontend: проверь консоль браузера
5. Ошибки исправляй сам, не спрашивай разрешения
6. Не ломай то что работает (список выше в "РЕАЛЬНО РАБОТАЕТ")
7. После блока: сам найди 3 проблемы и исправь
8. Обновляй раздел ПРОГРЕСС ниже

## ПРОГРЕСС

### Сделано:
- [x] A1 — AI анализ документов реальный (Claude API + pdf-parse)
- [x] A2 — Система уведомлений (notificationService.js + все события)
- [x] A3 — График активности юриста (реальные данные из БД)
- [x] A4 — Текстовый чат юрист↔клиент (Socket.io + REST + ChatPage.js)
- [x] A5 — Настройки профиля (PUT /api/users/profile + password)
- [x] B1 — Payment модель + balance/pendingBalance в LawyerProfile
- [x] B2 — Payme routes (webhook JSON-RPC 2.0, create, balance, withdraw)
- [x] B3 — Эскроу: pendingBalance → balance при завершении консультации
- [x] C1 — Скрыть контакты юристов (attributes filter + chat phone/email filter)
- [x] C2 — Юридическое досье (PortfolioPage.js: все документы, консультации, AI-чаты, избранные)
- [x] C3 — Подписки (Subscription модель + checkAIRateLimit по плану + /api/subscriptions routes)
- [x] C4 — Избранные юристы (FavoriteLawyer модель + API + FavoritesPage.js + иконка в каталоге)
- [x] D1 — AI-чат на дашборде (QuickAIChat компонент, быстрые вопросы, встроен в дашборд)
- [x] D2 — Онбординг юриста (OnboardingWizard.js 4 шага, показывается новым юристам)
- [x] D3 — Пустые состояния (EmptyState.js компонент + интегрирован)
- [x] E1 — Mobile Bottom Navigation (MobileBottomNav.js + Layout padding)
- [x] E2 — Карточки метрик 2 колонки на мобиле (xs={6} sm={6} lg={3})
- [x] E3 — Каталог юристов на мобиле (Drawer фильтры снизу, уже реализовано)
- [x] E4 — Таблицы на мобиле (ResponsiveTable.js компонент)
- [x] E5 — Минимальные размеры кнопок 44px (MuiButton minHeight:48, MuiIconButton 44x44)
- [x] F1 — Сброс пароля (nodemailer + forgot/reset endpoints + frontend pages)
- [x] F2 — Верификация email (verificationToken + sendVerificationEmail + VerifyEmailPage + баннер)
- [x] Email OTP 10.09.2026: регистрация и смена email используют 6-значный код вместо ссылки;
      HMAC-хеш, TTL 10 минут, 5 попыток, resend cooldown 60 секунд, legacy-ссылки временно поддерживаются.
- [x] F3 — Rate limiting AI (3 req/day FREE via Redis counter, BASIC/PRO безлимит)
- [x] F4 — Логирование (winston: error.log + combined.log, HTTP middleware, signaling.js)
- [x] Попап оценки после консультации (RatingDialog.js)
- [x] Кнопка поддержки (SupportFAB.js с FAQ + контактная форма)
- [x] Удалены мок-данные из clientService.js

### ФАЗА 3 — Ключевые фичи (готово, проверено):
- [x] 3.1 «Записаться снова» на завершённых/архивных консультациях (BookingModal с тем же юристом)
- [x] 3.2 Красивый апселл при лимите 3/день → Pro (AILimitUpsell.js, ловим 429, upgrade в тест-режиме)
- [x] 3.3 AI: структурный ответ карточками (форматирование **жирного**/списков + карточка «Статьи
      закона» через extractLaws + карточка «Важно») + кнопка «Записаться к юристу по теме»
      (aiFormat.js; парсинг на фронте — работает и для истории, и в fallback-режиме AI)
- [x] 3.4 Realtime-уведомления через socket (socket/io.js реестр + персональная комната user:<id> +
      emit из notificationService; фронт NotificationCenter слушает 'notification:new', поллинг → 60с
      fallback). ПРОВЕРЕНО вживую: юрист получил пуш мгновенно после оплаты клиентом.
- [x] 3.5 Напоминание за 1 час до консультации (reminderService.js: джоб каждые 5 мин, колонка
      Consultation.reminderSent, уведомление обоим + email). ПРОВЕРЕНО: оба участника, email,
      идемпотентность (повторный прогон = 0).

### ФАЗА 4 — Кабинеты и данные (готово, проверено):
- [x] 4.1 Аналитика юриста: страница /lawyer/analytics + пункт меню. Бэкенд
      GET /lawyer/dashboard/analytics (доход по месяцам за 6 мес по факт. цене завершённых,
      воронка requests→accepted→completed с %, разбивка оценок по звёздам, баланс/pending).
      ПРОВЕРЕНО: Иванов — воронка 7→6→6, рейтинг 4.8, 5★×5/4★×1.
- [x] 4.2 Управление слотами расписания: редактор «Часы приёма» на /lawyer/schedule
      (7 дней, тумблер + время from/to). Бэкенд GET/PUT /lawyer/availability (schedule JSONB +
      валидация HH:mm). ПРОВЕРЕНО: сохранение/чтение, невалидное время → дефолт.
- [x] 4.3 Реальные отчёты админки: секция в AdminDashboardGlass (выручка по месяцам,
      топ юристов, консультации по статусам). Бэкенд GET /admin/dashboard/reports
      (totalRevenue по paid Payments, monthlyRevenue, consultationsByStatus, usersGrowth, topLawyers).
      ПРОВЕРЕНО: выручка 3 209 000, разбивка по статусам, топ-5 юристов.
- [x] 4.4 Фикс анализа .doc/.docx: установлен mammoth, extractRawText вместо чтения бинаря как
      utf-8 (.txt отдельно, .doc с graceful-фолбэком → просьба .docx/PDF). ПРОВЕРЕНО: чистый
      русский текст из реального .docx.

### ОПЦИОНАЛЬНЫЕ ФИЧИ (после Фазы 6, по желанию — без ключей):
- [x] L — Перенос консультации (reschedule): PATCH /consultations/:id/reschedule (оба
      участника, валидация даты/времени в будущем, whitelist статусов, reminderSent сброс,
      уведомление другой стороне) + кнопка/диалог в ConsultationsPageGlass + i18n.
- [x] M — Модерация отзывов: Review.isHidden (миграция idempotent) + ratingService
      .recomputeLawyerRating (по нескрытым) — вызывается при новом отзыве и при модерации;
      публичный список юриста исключает скрытые; админ GET/PATCH /admin/reviews;
      AdminReviewsPage (звёзды + тумблер) + карточка в дашборде + i18n. Тест: скрытие 1★
      поднимает рейтинг и убирает из публики (30/30 зелёные). ПРОВЕРЕНО E2E.
- [x] Сравнение юристов: CompareModal (2–3 в ряд, подсветка лучшего) + тоггл на карточке
      каталога + плавающая панель. i18n compare.*.
- [x] Предпросмотр документа: кнопка «глаз» → модалка (blob→objectURL), image в img,
      PDF в iframe, прочее → скачивание. Backend не менялся (переиспользован /:id/download).
- [x] Папки/категории документов: Document.category + миграция; upload сохраняет категорию;
      фильтр-чипы со счётчиками + бейдж на карточке; некатегоризованные → «Другое».
- [x] Web-push (keyless VAPID): модель PushSubscription + миграция; routes/push
      (vapid-key/subscribe/unsubscribe); pushService (рассылка + чистка мёртвых, fail-safe);
      createNotification шлёт web-push; sw.js push+notificationclick; тумблер в настройках.
      .env: VAPID_* (приватный — только через секреты платформы).
- [x] 2FA (TOTP, otplib@12 + qrcode) для юристов/админа: User.twoFactor* + миграция;
      routes/2fa (status/setup/enable/disable) + login-challenge (twoFactorRequired→tempToken)
      + POST /auth/login/2fa (TOTP или одноразовый резервный код); секрет/коды скрыты в toJSON;
      фронт: шаг кода на входе (LoginPage) + мастер в настройках (QR + резервные коды,
      TwoFactorSection). Тесты twofa.test.js 4/4 (итого 34/34). ПРОВЕРЕНО E2E весь флоу.
- [x] Автоприветствие юриста: LawyerProfile.greeting + миграция; при открытии чата клиентом
      (если сообщений нет) авто-публикуется первым сообщением; поле в редакторе профиля. E2E ок.
- [x] Поиск по истории AI-чатов: клиентский фильтр по названию/категории (поле при >3 беседах).
- [x] Соц-вход (ЗАГОТОВКА, fail-safe): User.googleId/telegramId + миграция; google-auth-library;
      GET /auth/social/config, POST /auth/google (verify ID-token), POST /auth/telegram
      (проверка HMAC-подписи виджета + защита от replay 24ч); фронт SocialLogin (GIS + Telegram
      widget, кнопки видны только если провайдер включён ключами). Без ключей: config disabled,
      эндпоинты 503, кнопки скрыты. Крипто Telegram проверена юнит-тестом. ВКЛЮЧАЕТСЯ при добавлении
      GOOGLE_CLIENT_ID / TELEGRAM_BOT_TOKEN+USERNAME в .env (см. .env.example). Полный E2E — с ключами.
      ПРИМЕЧАНИЕ прод: для внешних скриптов GIS/Telegram в CSP фронта разрешить accounts.google.com
      и telegram.org.

### ФАЗА 5 — Премиум-UX (готово, проверено):
- [x] 5.1 Авторизация: анимация входа (framer-motion), «запомнить меня» (rememberedEmail),
      инлайн-валидация email/пароль, индикатор силы пароля на регистрации (0-4), убраны мёртвые
      mockUser; демо-логины теперь только в dev (process.env.NODE_ENV) без плашки с паролем.
- [x] 5.2 VerifyEmailPage: dispatch updateProfile({isVerified:true}) после успеха + корректная
      навигация (залогинен → кабинет, иначе → вход).
- [x] 5.3 Скелетоны загрузки: components/UI/Skeleton.js (shimmer) на каталоге юристов и консультациях.
- [x] 5.4 401-хендлинг: api.js чистит token+role+user, не редиректит на auth-запросах и не зацикливает;
      ErrorBoundary.js оборачивает приложение (брендовый фолбэк вместо белого экрана).
- [x] 5.5 Удалено 8 мёртвых файлов: PageTransition, AnimatedBackground, DebugPanel, ResponsiveTable,
      UI/GlassCard (дубль; Glass/GlassCard оставлен — нужен лендингу), Lawyers/VideoIntroModal,
      Neumorphic/ (2 файла), src/modules/ (сломанный export). 0 повисших импортов.

### ФАЗА 6 — Деплой: подготовка без ключей (готово):
- [x] 6.1 PWA-иконки: сгенерированы PNG 64/180/192/512 из app-icon.svg; manifest.json больше не
      ссылается на несуществующий favicon.ico; index.html → apple-touch-icon.png + favicon PNG.
- [x] 6.2 Socket.io Redis-адаптер: socket/redisAdapter.js, подключается по флагу SOCKET_REDIS=1
      (по умолчанию выкл, одиночный инстанс без изменений). Установлен @socket.io/redis-adapter.
- [x] 6.3 Прод-харденинг: errorHandler уже скрывает stack при NODE_ENV=production; .env.example
      дополнен SOCKET_REDIS и TURN_*.
- [x] 6.4 DEPLOY.md — чеклист деплоя: где взять каждый ключ, что включается автоматически,
      шаги Railway/Docker, пост-деплой проверка.
- [ ] ОСТАЛОСЬ (требует ключей/сервисов от пользователя): реальные ANTHROPIC/PAYME/SMTP,
      свой TURN, сам деплой, переход sync→миграции. Всё описано в DEPLOY.md.

### БЕЗОПАСНОСТЬ ВХОДА (22.12.2026):
- [x] Двухэтапный вход для всех ролей (клиент тоже); отключение и ввод кода — 10 попыток за 15 минут на человека.
- [x] «Выйти» закрывает вход на сервере: `POST /auth/logout`, таблица `revoked_tokens`, соединения этого входа рвутся.
      Токены выдаёт только `services/accessToken.signAccessToken`. На сайте выход — только `hooks/useSignOut`.
      Сервер выкладывать раньше приложения: старый сервер не знает `/auth/logout`. Общий лимит входов с адреса на выход не действует.
- [x] Потерян телефон и резервные коды: админ сбрасывает двухэтапный вход в «Пользователях» (`POST /admin/users/:id/reset-2fa`):
      прежние входы закрыты, журнал `user.reset2fa`, уведомление человеку. Админам не сбрасывается.
- [x] Чужие дела, документы и переписка: `tests/foreign-access.test.js`. Новый путь с `:id` добавлять туда.

### АВТОТЕСТЫ (jest + supertest, критичный флоу):
- Настроены jest.config.js + tests/ (env.setup переключает на БД emaslaxat_test, maxWorkers:1).
- `backend/api/tests/escrow.test.js` — идемпотентный эскроу: выплата ровно один раз,
  повтор не платит второй раз, статус completed, без оплаты не высвобождает (4 теста).
- `backend/api/tests/security.test.js` — гейт /payments/simulate (403 при PAYME_KEY, 401 без токена),
  подделка отзывов (403/400), whitelist статусов (400), чужой юрист (403) — 7 тестов.
- Запуск: `createdb emaslaxat_test` (один раз) → `npm test`. Итог: 38 наборов, 218 тестов, зелёные.
- `tests/recent-features.test.js` — фильтр цены каталога (min/maxPrice), категория права в
  брони (specialization + problems), привязка email (PUT /client/users/email: формат/уникальность/
  нормализация/verified). Email замокан (без сети).
- server.js экспортирует app и не слушает порт при импорте (require.main===module); logger silent в test.

### Исправленные баги:
- Lawyer case-document AI digest 14.09.2026: назначенный юрист может безопасно разобрать
  PDF с текстовым слоем, DOCX/TXT или JPG/PNG/WEBP через Claude; versioned cache, strict JSON Schema,
  concurrency lock, rate limit и приватный RU/UZ/EN UI. Сканированные PDF fail-closed до OCR.
- Клиентский профиль юриста 11.09.2026: премиальный responsive hero, truthful verified/presence,
  реальные слоты/тарифы/форматы, favorite с rollback, динамическое резюме, лицензии и сертификаты,
  независимые пагинируемые отзывы с распределением/сортировкой и безопасной анонимизацией.
  Mobile sticky booking не перекрывает bottom navigation; dark/reduced-motion поддержаны.
- P0.2 production migrations 09.09.2026: Docker включает `migrations/`; dependency-free runtime
  runner выполняет только forward-файлы после гарантированного anchor под PostgreSQL advisory lock.
  Railway predeploy применяет миграции, а production startup gate блокирует запуск при pending или
  неизвестной/чистой БД. Baseline не stamp-ится и historical deltas не переигрываются.
- Redis reconnect 09.09.2026: убран `reconnectStrategy:false`, добавлен bounded exponential backoff,
  startup timeout с local fallback и ready-only `getRedis()`. После Railway Redis restart backend
  восстанавливает cache/distributed counters без ручного restart. Backend gate: 70 suites / 426 tests,
  production dependency audit — 0 vulnerabilities; попутно обновлены Joi 17.13.7 и Nodemailer 9.1.1.
- Полная mobile/PWA-адаптация 04.09.2026: role-aware bottom navigation для client/lawyer/admin,
  `100dvh` и safe-area shell/dialogs, responsive client/lawyer/admin cards и таблицы, keyboard-safe
  AI/chat/booking, mobile uploads/PDF fallback, WebRTC camera→audio recovery, Safari playback action,
  Zoom audio-only guidance, install/update/offline UX без кэширования private API. Проверены
  `320/375/768` для всех ролей и media flows; финальный gate: frontend 32 files / 179 tests,
  Chromium E2E 62/62, lint/build и production audit зелёные. Реальный iOS Safari и live Zoom остаются
  device/provider smoke после получения инфраструктуры.
- Клиентские консультации 04.09.2026: единый status/bucket/action contract, настоящий архив,
  persisted payment expiry и причины отмены, server-side counts/sorting/join policy, безопасные
  cancel/reschedule/complete/refund transitions. Чат получил idempotent `clientMessageId`, ack/retry
  и cursor pagination; WebRTC требует bilateral peer evidence, audio работает без камеры, Zoom/no-show
  fail-closed и `no_show_both` уходит на ручную проверку. `/consultations` и detail переведены на
  server time, URL filters, RU/UZ/EN, mobile/a11y. Миграции `20260830000002`, `20260903000000..1`.
  Финальный локальный gate: backend 68 suites / 417 tests, frontend 20 files / 94 tests,
  Chromium E2E 33/33, lint/build и production audits зелёные.
- Регистрация и подтверждение контактов 26.08.2026: атомарное создание user+lawyer profile,
  нормализация и ограничения полей, обязательная специализация юриста, защита от double-submit,
  доступный/mobile wizard, общий email-banner для клиента и юриста, одноразовые email-токены с TTL,
  безопасный resend, корректный 2FA handoff и OTP-only привязка телефона с `phoneVerifiedAt`.
  Добавлены миграции `20260830000000..1`, backend regression tests и client/lawyer/mobile E2E.
- Release/security hardening 24.08.2026: публичный `/api/system/capabilities` и честные offline-состояния
  AI/support; без Anthropic AI endpoints возвращают 503 и не расходуют лимит; phone/Google/Telegram
  больше не обходят 2FA; OTP/reset token потребляются атомарно; account-scoped rate limits используют
  Redis с bounded local fallback; Payme auth сравнивается constant-time, webhook ограничен 128 KB.
- Upload hardening: единая проверка extension+MIME+magic bytes, DOCX structure/size, атомарные storage
  quotas через advisory lock, очистка orphan-файлов и старых аватаров. Публичные отзывы больше не
  раскрывают UUID, avatar и полное имя клиента.
- Escrow hardening: юрист больше не может сам высвободить себе оплату через status/start/end;
  `lawyerEndedAt` фиксирует запрос завершения, выплата идёт после подтверждения клиента или решения
  администратора. Добавлена миграция `20260828000003-add-consultation-lawyer-ended-at`.
- Readiness `/api/health/ready` проверяет PostgreSQL и показывает degraded Redis. Локальный restore-drill
  custom-format backup PostgreSQL 16 успешен: 31 таблица и ключевые row counts совпали.
- Финальный локальный gate: backend 62 suites / 327 tests, frontend 10 files / 37 tests,
  Chromium E2E 24/24, frontend lint/build зелёные.
- Production release 24.08.2026: backup `emaslaxat-prod-before-security-20260824.dump`
  (SHA-256 `29a3635a27ba2546a44c21ca505686a0b101110983dc771a20fa46c5860f50e2`),
  migrations `20260828000002/00003` applied, backend deployment `a3af832c...`, frontend
  `b260310d...`; readiness DB/Redis green. 11 fake lawyers and known-password demo admin/client
  deactivated; public catalog intentionally empty until real lawyers are approved.
- Каталог доверия: новые/повторно модерируемые юристы обязаны иметь минимум 3
  получасовых слота, существующие approved-профили grandfathered и получают предупреждение;
  default-сортировка «Рекомендуем» считает реальные документы/полноту/стаж/отзывы;
  публично отдаются только типы индивидуально проверенных документов; медиана ответа
  появляется только после 3 консультаций с сохранённым acceptedAt.
- LinkedIn/профиль/Zoom: OIDC с PKCE/state/nonce и one-use tickets; структурированное резюме и
  модерация; timezone-aware слоты с client/lawyer locks; Zoom OAuth с AES-GCM токенами,
  signed/idempotent webhook, безопасным disconnect и WebRTC fallback при deauthorization.
  Миграции `20260825000000..2` проверены на legacy-копии БД с backfill education/certificates;
  DB audit без drift. Zoom webhook не высвобождает escrow без клиентского completion.
- Production Zoom-консультации: официальный `@zoom/meetingsdk` 6.2.0 (Component View desktop,
  Client View mobile, официальный Zoom fallback), server-side SDK JWT + host-only ZAK, equipment
  lobby, server-clock timer 10/5/1, 5-минутный grace, attendance/no-show из signed webhooks,
  durable versioned create/update/cancel/end queue с lease/backoff/reconciliation, 10-минутный
  booking buffer, delayed-attendance settlement перед refund, admin diagnostics и безопасные telemetry events. Миграции `20260829000000..4`;
  архитектура и production checklist: `docs/ZOOM_PRODUCTION_ARCHITECTURE.md`. Live smoke ждёт ключи.
- Zoom foundation release 26.08.2026: backup `emaslaxat-prod-before-zoom-20260826.dump`
  (SHA-256 `5bedc54e767f3a712b3e26ecb180e78058f359f42e67f5d486e0b47f45343005`),
  migrations `20260829000000..5` applied; backend `418bfd76...`, frontend `4e06201e...` successful.
  Production smoke: DB/Redis ready, public routes 320/375/768/1440 без overflow/errors, auth guards 401,
  reminder/timing jobs healthy. Zoom SDK remains fail-closed until credentials and Marketplace approval.
- CI/monitoring: GitHub Actions (backend/frontend/Playwright), guarded emaslaxat_e2e, 19 Chromium E2E
  (включая realtime chat, WebRTC с fake media и finance workflow); Sentry backend/frontend fail-safe без DSN.
- Dependency hardening: nodemailer 9.0.5, socket.io-parser 4.2.7; неиспользуемый react-pdf удалён;
  optional canvas/tar исключён из frontend install через `.npmrc`.
- Railway local deploy: `watchPatterns` удалены, потому что при `railway up` из каталога сервиса
  monorepo-пути не входят в архив и deployment получал SKIPPED. Docker build использует `npm ci`.
- Playwright E2E: изолированная БД emaslaxat_e2e, Chromium 11 сценариев (legal/auth/roles/catalog/booking/mobile), GitHub Actions backend+frontend+e2e.
- Публичные legal pages: /terms, /privacy, /refund-policy + обязательные согласия при регистрации/бронировании; production smoke проверяет SPA routes, health, public API и auth guards.
- Финансы: локальная отмена больше не выдаётся за завершённый Payme refund; refund requested→provider confirmed, FinancialEvent audit, withdrawal idempotency и pending→processing→paid/failed с обязательным bank reference.
- Legal AI (ветка feat/legal-ai, заменил Legal RAG и `legal:import`): законы `data/laws.jsonl.gz` → `law_articles`
  (lawBase), методики 33 практик Farmonix `data/methods.jsonl.gz` → `law_methods` (methodBase), разбор дела
  (legalAi, caseAnalysisService), цепочка «факт → чем подтверждён» (caseChain), поиск статей на лендинге без входа.
  Массовый scraping LexUZ запрещён без разрешения. Текущая копия скачана 17.12.2026 БЕЗ него: в прод файл
  не уходит, там работает lexbase на Mac Studio (docs/LEGAL_KNOWLEDGE.md).
- ИИ на Mac Studio (17.12.2026): `studio.js` — шлюз Qirol (qwen3:32b, чтение фото) и lexbase (законы, обновляются ночью),
  ключи `AI_*`/`LEXBASE_*`, Claude остался запасным. Модель не получает инструментов: план → поиск кодом → ответ → сверка
  тем же разговором (начало запроса у неё в памяти, повтор почти бесплатный; поэтому новое дописывать только в КОНЕЦ).
  Шлюз рвёт запрос без первого байта через 100 с, 24 тыс. символов читаются около 40 с. Сроки, даты, суммы, имена и телефоны,
  которых нет в материалах, ловит код (`terms.js`). Узбекский — перевод проверенного русского ответа, слог слабый.
- «Составить документ» (/draft): `routes/drafts.js` + `docx.js`, шесть видов, пробелы `[подсказка]` заполняются на листе без ИИ,
  Word сохраняется в «Документы». Текст только русский.
- Чистка дизайна 18.12.2026 (unslop): токены в `styles/glass.css` (акцент `#8A623C`, без цветных пятен; с 18.12.2026 владелец
  вернул стекло, «вариант B»: кабинет клиента и юриста — один лист стекла над фоном, блок в конце `glass.css` и класс `glass-shell-sheet`
  в `GlassShell`, на телефоне без размытия, админ без изменений), в теме нет капса и разрядки, заголовки 600. Сайдбар `GlassShell`: группы, активный пункт — ступень фона
  и полоска слева. Обзор клиента начинается с поля вопроса (уходит в AI-чат через `autoSend`). Графики по месяцам —
  `components/UI/MonthBars.js` (шкала, выбор месяца наведением/касанием/Tab, текст вместо пустых столбцов).
  Логотип «Узел» (выбран владельцем 18.12.2026): две сплетённые реплики — графитовая (клиент, остриё вниз-влево) и бронзовая
  (юрист, повёрнута на 135°), слово обычным Inter SemiBold. `components/Brand/Logo.js` (сайдбар, лендинг, вход, звонок);
  сборка `docs/brand/logo-kit/build.py` пишет master/, export/ (одноцветные) и `logoPaths.js`; иконки в `frontend/public`.
  Отклонено владельцем: арки и «двое» («Макдоналдс»), X («закрыть»), m с хвостом («к m приделали петлю»), параграф
  («мы не только ИИ, цитирующий закон»). Раунды — `docs/brand/logo-concepts`.
  Одно приложение, лицо по роли: у юриста знак на тёмной плашке (`<Logo tile>` в `GlassShell`) и тёмная иконка вкладки
  (`/app-icon-dark.svg`), у клиента без плашки. Задание художнику на рисованный знак — `docs/brand/logo-brief.md`
  (GPT оценил уникальность «Узла» в 3 из 10, проверки по реестрам товарных знаков не было).
  По событию `meetLogo()` бронзовая реплика доворачивается и вплетается (ответ ИИ, первый ответ собеседника в чате — `firstReply`,
  подключение в звонке), не при загрузке. Роли из знака: `.role-client` графит, `.role-lawyer` бронза (сообщения и портрет в чате),
  `.knot-frame` — портрет юриста в восьмиугольнике (профиль, чат, заглушка в звонке). Ярлык статьи `.law-cite` со скошенными углами;
  `Rule45` стоит в профиле юриста, разборе дела и подвале лендинга.
  Угол 45° как общий приём: `.nav-active` (маркер пункта со скошенными концами), `components/UI/Rule45.js` (разделитель с выемкой),
  `EmptyState` (значок + короткая линия с выемкой, цвета из переменных темы).
  Сравнение экранов: `docs/brand/before-after/index.html`.
  Фирменный приём «помета»: «ст. N» в ответе ИИ — ярлык (`MarkdownMessage` cites/onCite), раскрывает статью в `LawSources`
  (`data-law`); ярлык только у статей, чей текст есть в sources. Стили и движение — конец `glass.css`.
- Почасовые дела: Matter → TimeEntry → Invoice → Payment.invoiceId (matterService, /api/matters). Юрист предлагает
  ставку и потолок часов, клиент соглашается; сверх потолка только с его согласия. Прогноз цены считает код
  (costForecast), не модель. Оплаченный счёт через платформу не возвращается. Комиссии платформы нет.
- Материалы дела у юриста (18.12.2026, первое из сверки с FarmonX): клиент на активном почасовом деле ставит галочку «Открыть юристу
  материалы дела» (`Matter.caseSharedAt`, `POST /matters/:id/share`), юрист читает разбор на `/lawyer/matters/:id/case`
  (`LawyerCasePage`: рассказ, сроки, документы, вывод ИИ, цепочка, риски, шаги; только чтение). Доступ есть, пока дело активно
  и галочка стоит; каждый просмотр и скачивание пишутся в `CaseAuditEvent`. Миграция `20261218000000-add-matter-case-shared`.
- Калькуляторы (18.12.2026, `/calc` у клиента, `/lawyer/calc` у юриста, `pages/Tools/CalcPage.js`): сроки апелляции, вступления в силу
  и кассации по ГПК/ЭПК/КоАС с переносом с выходных и праздников (`services/appealTerms.js`, порт Farmonix; цифры сверены
  08.08.2026 и для нас не перепроверялись, хайиты — `PROC_HOLIDAYS_EXTRA`), `GET /api/laws/appeal-terms`. Клиент одним нажатием
  ставит срок в напоминания своего дела (вход из дела: `/calc?case=`). БРВ в сумах: `GET /api/laws/brv` (из указа в базе законов).
  Фазы переноса из FarmonX: 1 материалы дела у юриста и калькуляторы (готово); 2 стадии дела и общий календарь сроков
  юрист+клиент; 3 Telegram-уведомления (нужен токен бота); 4 сравнение версий договора и проверка договора по стороне;
  5 проверка конфликта интересов, исход дела, выгрузка часов в Excel.
- Стадии и общие сроки (18.12.2026, фаза 2): `Matter.stage`/`stageAt` (досудебная, первая инстанция, апелляция, кассация, исполнение) ставит
  юрист в карточке дела (`POST /matters/:id/stage`), клиент видит ту же нить (`components/Matters/StageLine.js`) и получает уведомление.
  Сроки общие: юрист видит все сроки дел, которые клиенты ему открыли (`GET /matters/deadlines`, страница `/lawyer/deadlines`), ставит свой
  (`POST /matters/:id/deadlines`, `source: 'lawyer'`, из страницы или из калькулятора) и снимает только свой. Напоминание в приложении уходит
  клиенту и юристу открытого дела (`deadlineReminderService`). Миграция `20261218000001-add-matter-stage`.
  Калькулятор без входа: `/calculator` (ссылка с лендинга), принимает `?date=&court=`. Госпошлина по цене иска: `pages/Tools/calcMath.js`
  (4% гражданский, 2% экономический и административный, не меньше 1 БРВ, жалоба — половина; ЗРУ-600 в редакции 12.09.2026, льготы не считаются).
  В ответе ИИ на вопрос о решении суда кнопка «Посчитать срок обжалования» (`decisionHint`, по тексту вопроса, без модели).
- Сравнение договоров и остальное из фазы 4 (18.12.2026): `/compare` и `/lawyer/compare` (`pages/Tools/ComparePage.js`) — две версии файла
  (DOCX, PDF с текстом, TXT), `POST /api/documents/compare`, файлы не хранятся. Считает код без ИИ (`services/contractCompare.js`, порт идеи
  Farmonix): пункты по нумерации, пары по номеру и по похожести текста, пословная разница, метки «деньги/сроки/ответственность»; смена одного
  номера правкой не считается. Выделение жёлтым и скрытый текст не читаются. Проверка договора с позиции стороны: `ai-check` принимает `side`
  (только буквы), вопрос «кто вы в договоре» стоит в окне результата проверки документа.
  Исковая давность в калькуляторе: `limitation()` в `appealTerms.js`, `GET /api/laws/limitation` (ГК ст. 150, 163, 724; ТК ст. 560; СК ст. 12 —
  по тексту из базы законов; приостановление и перерыв не считаются). Страницы под вид суда: `/calculator/civil|economic|admin` со своим
  заголовком и описанием (цифры в текстах `calc.seoText_*` дублируют RULES), `public/sitemap.xml`. Сетка месяца в сроках юриста
  (`components/UI/MonthGrid.js`): кружок — срок, ромб — консультация из расписания (`GET /matters/deadlines` отдаёт `consultations`).
  `uploadSecurity.uploadedFiles` теперь видит файлы из `upload.fields` (раньше проверка сигнатур и очистка их пропускали).
- Конфликт интересов и исход дела (18.12.2026, фаза 5): в форме «Начать дело» юрист видит предупреждение, если в обращении нового клиента
  назван другой его клиент или сам клиент назван в чужом обращении или деле; поле «Другая сторона» сверяет введённое имя с клиентами
  (`matterService.conflicts`, `GET /matters/conflicts`). Сверка только по именам с усечением падежных окончаний: это подсказка, отправке
  предложения не мешает. Исход (`Matter.outcome`/`outcomeNote`: выиграно, частично, мировое, проиграно, прекращено) юрист записывает на
  закрытом деле, по которому клиент давал согласие (`POST /matters/:id/outcome`), клиент видит итог и получает уведомление. Миграция
  `20261218000002-add-matter-outcome`. Выгрузку часов в Excel решили не делать: счёт уже показывает работы, время и сумму.
  В `matters` ключ подписи страницы материалов теперь `caseFile` (раньше дублировал `caseTitle` и подменял подпись поля «Название дела»).
  Дополнения 18.12.2026: клиент один раз отвечает на записанный итог («Всё верно» / «Не согласен», `POST /matters/:id/outcome/answer`,
  `Matter.outcomeAnswer`; правка итога юристом сбрасывает ответ). В открытом профиле юриста (`GET /lawyers/:id` → `profile.outcomes`) идут только
  подтверждённые клиентами итоги, от пяти дел и только если юрист включил галочку в редакторе профиля (`LawyerProfile.showOutcomes`).
  Сверка конфликта понимает номера: телефон клиента, ИНН и ПИНФЛ из обращений и дел (`numbersOf`, вид совпадения `numberSeen`).
  Миграция `20261218000003-add-outcome-answer`. Варианты нового интерфейса (на выбор владельца): https://claude.ai/artifact/3RgHJmkn22z7foN1ZCTXox
- Новый вид кабинетов (18.12.2026, выбран владельцем: клиенту «Нить», юристу «Пульт»). Клиент: бумага и бронза; обзор и страница дела —
  одна нить (`components/Thread/CaseThread.js`): петля «узелок на память» вокруг главного срока (нажатие ставит напоминания за 3 дня, день и час),
  события на нити раскрываются на месте, конец нити тянется пальцем или нажатием и вытягивает историю (`onPull`). Юрист: тёмный графит и янтарь
  `#E0A458` (лайм владелец отклонил), токены `:root[data-theme="dark"][data-role="lawyer"]`; тема юриста хранится отдельно (`theme-lawyer`,
  по умолчанию тёмная, `themeKey`/`storedDark` в `GlassShell`). Главная юриста — `components/Lawyer/DayConsole.js`: дуга дня 8–20 со встречами и
  сроками, таймер в центре, дела строками со шкалой часов; метку встречи тянут по дуге (или стрелками) и подтверждают перенос
  (`PATCH /consultations/:id/reschedule`, свободно ли время — решает сервер). Вместо нижней панели у клиента и юриста командная строка
  (`components/UI/CommandBar.js`, Ctrl/⌘K; у админа старая панель): переход по разделам, вопрос ИИ, у юриста фраза «срок Каримовой на 9 января»
  открывает заполненную форму срока (`commandParse.js`, только русские фразы). Карточки с рамками сняты: `caseUi.card`, `cabinetCardSx` и
  локальные `glassCard` стали разделами с линией сверху. Списки клиента (дела, сроки, консультации,
  сообщения, мои юристы, платежи, документы) лежат на нити — класс `.on-thread` на контейнере списка; у юриста дела и консультации —
  раскрывающиеся строки пульта (`details.console-fold`, `MatterCard fold`): открыты те, что требуют действия, закрытые свёрнуты. Расписание, аналитика и отзывы юриста тоже на пульте (классы `console-figures`, `console-scale`, `console-slot`, `console-hours`, `console-btn`, `console-tab` в конце `glass.css`): аналитика — лента цифр и шкалы, отзывы — строки, раскрыты неотвеченные, часы приёма — семь дорожек суток. e2e `mobile-foundation.spec.js` переписан под командную строку, локально не запускался.
- Свои шаблоны и три мелочи (18.12.2026): файл DOCX с папкой «Шаблон» в «Документах» открывается листом с пробелами без ИИ
  (`services/docxTemplate.js` → `POST /api/documents/:id/template`; пробел — `[ФИО]`, `{{ФИО}}`, `{ФИО}`, `<<ФИО>>`, `____`), заполняется и
  сохраняется тем же `/drafts/docx` (теперь и юристу). Клиент — блок «Свой шаблон» на `/draft`, юрист — `/lawyer/templates` (`DraftPage role="lawyer"`).
  Оформление исходного файла не переносится: берётся только текст. Сверка конфликта понимает латиницу (`sameScript` в `matterService`, гласные
  не угадывает). О 80 % потолка часов клиент и юрист получают уведомление один раз (`nearLimit`). В часах приёма кнопка копирует понедельник на будни.
- Шаблоны, продолжение (18.12.2026): нетронутый свой шаблон заполняется в исходном файле (`fillDocx` в `docxTemplate.js`, `POST /api/documents/:id/template/fill`):
  значения встают в `word/document.xml`, бланк, шрифты и таблицы целы; после «Править текст» документ собирается по-старому, без оформления. Колонтитулы и
  сноски не заполняются. «Подставить из дела» (`pages/Client/autofill.js`): дата, имена клиента и юриста, ставка — по словам подсказки, паспорт и адрес не угадывает,
  падежи не склоняет. Общие листы: юрист отправляет лист клиенту активного дела (`SheetRequest`, `sheetService.js`, `POST /matters/:id/sheets`,
  `GET /matters/sheets`, `POST /matters/sheets/:sheetId/fill`), клиент заполняет один раз на `/draft`, файл получают оба; уведомления `sheet_request`/`sheet_filled`.
  Миграция `20261218000004-add-sheet-requests`.
- Шаблоны, третья часть (18.12.2026): имена встают в падеж по слову перед пустым местом (`services/declension.js`, вызывается из `fillText` и `fillDocx`;
  `/drafts/docx` теперь принимает текст с пустыми местами и `values` отдельно). Склоняются только имена с фамилией на -ов/-ев/-ин или с отчеством, остальное
  остаётся как введено. Незаполненный лист через три дня даёт клиенту одно напоминание (`remindSheets` в `reminderService`, `SheetRequest.remindedAt`), юрист видит
  в списке «ждёт N дн., напомнили». Анкета для документов (`GET/PUT /api/users/doc-facts`, `User.docFacts` шифром `secretBox`, блок «Мои данные для документов»
  на `/draft` и `/lawyer/templates`): ФИО, паспорт, кем выдан, ПИНФЛ, дата рождения, адрес; подставляется только в свои места (`mine` в `autofill.js`), с листа
  предлагается «Запомнить». Без `OAUTH_TOKEN_ENCRYPTION_KEY` анкета выключена и блок скрыт. Миграция `20261218000005-add-sheet-reminder-and-doc-facts`.
- Шаблоны, четвёртая часть (18.12.2026): юрист сам напоминает клиенту о листе (`POST /matters/sheets/:sheetId/remind`, не чаще раза в сутки, кнопка «Напомнить»
  в «Отправлено клиентам»). Склонение понимает редкие случаи, где порядок и пол видны: «Ким Виктор Иванович», «Каримов Рустам Бахтияр угли» (имя отца с
  «угли/кизи» не склоняется), -ский/-ская, имя на -а/-я («Нине Ким», «Мустафе Юсуфу»); два слова на согласную («Гулнор Ким», «Виктор Ким») не трогает.
  Реквизиты юриста лежат в той же анкете (`license`, `firm`, `firmAddress`, `inn`, `account`, `bank`; `FACT_KEYS` по роли в `autofill.js`), встают в места
  исполнителя; лицензию из профиля сервер предлагает в форме (`suggest`), но не сохраняет сам. Новых миграций нет.
- Отчёт по клиенту и лист с падежами (18.12.2026): `/lawyer/clients/:id` (`LawyerClientPage`, вход — имя клиента в карточке дела), `GET /matters/clients/:clientId/report`
  (`clientReport` в `matterService`): первой строкой то, что требует действия (ближайший срок, неоплаченный или оспоренный счёт, лист в ожидании, встреча), лента
  «отработано / не выставлено / ждёт оплаты / оплачено», дела со шкалой часов, счета, сроки, листы. Сроки видны только по делам, материалы которых клиент открыл.
  Лист показывает имена так, как они встанут в файле (`POST /api/drafts/forms`, `formsOf` в `docxTemplate.js` — тот же код, что заполняет файл; пунктир и
  подсказка, по нажатию возвращается введённое). В анкете клиента складка «Я предприниматель или представляю фирму» (`FACT_KEYS.business`: ИП/фирма, ИНН, счёт, банк).
- Клиенты юриста (18.12.2026): пункт меню «Клиенты» → `/lawyer/clients` (`LawyerClientsPage`, `GET /matters/clients/overview`, `clientsOverview` в `matterService`):
  у каждого строка «что горит» (спор по счёту, срок в ближайшую неделю, долг, листы, невыставленные часы), сначала те, где нужно действие. В командной строке
  «отчёт Каримова» или просто фамилия открывает отчёт (`matchClients` в `commandParse.js`, список клиентов берётся при открытии строки). Отчёт печатается и
  сохраняется в PDF через окно печати браузера: класс `.print-sheet` и блок `@media print` в конце `glass.css` (светлый лист без кабинета, заголовок `.print-only`).
- Отчёт файлом, месяц и напоминание об оплате (18.12.2026): настоящий PDF собирает сервер (`services/reportPdf.js`, `pdfkit@0.17` — ветка 0.21 тянет
  fontkit 3 на ES-модулях, его не грузят jest и Node 20; шрифт Liberation Sans с кириллицей лежит в `src/assets/fonts`). `GET /matters/clients/:clientId/report.pdf`
  отдаёт файл юристу, `POST /matters/clients/:clientId/report/send` кладёт его клиенту в «Документы» (`storeDocx(..., 'pdf')`), шлёт уведомление `client_report`
  и пишет строку в последнюю общую переписку; не чаще раза в час. Отчёт за месяц: `?month=ГГГГ-ММ` (`periodOf` в `matterService`: работы с суммой по ставке,
  выставлено, оплачено, встречи; границы месяца по Ташкенту), на странице отчёта переключатель «За всё время / месяц ‹ ›». В списке клиентов кнопка
  «Напомнить об оплате» (`POST /matters/clients/:clientId/remind-payment`): только по счетам в статусе «ждёт оплаты», оспоренные не трогает, раз в сутки
  (`toldRecently` ищет прошлое уведомление по `metadata.by`). Текст PDF только русский. Новых миграций нет.
- Автоотчёт, «Оплатить» в уведомлении, удаление беседы (18.12.2026): с 1-го по 3-е число (по Ташкенту) `sendMonthlyReports` в `reminderService` шлёт клиенту PDF
  за прошлый месяц от каждого юриста, у которого в этом месяце были записанные работы; один раз (метка `metadata.auto` у уведомления `client_report`), юрист
  получает `client_report_sent`. Выключателя у юриста нет, замка от двух экземпляров сервера нет. Уведомление о счёте и напоминание несут `metadata.pay` (сумма):
  у клиента под ним кнопка «Оплатить» (`NotificationCenter.payFrom` → тот же `POST /matters/invoices/:id/pay`), после оплаты `settlePayment` убирает `pay`.
  Беседу с ИИ человек стирает сам: `DELETE /api/ai/chat/conversations/:conversationId` (сообщения удаляются, у дела обнуляется `conversationId`), корзина в списке
  бесед; под полем вопроса строка `ai.storeNote` о том, что хранится. Новых миграций нет.
- Галочка автоотчёта, «Удалить все», план (18.12.2026): `LawyerProfile.autoReports` (по умолчанию включено, галочка в редакторе профиля юриста, миграция
  `20261218000006-add-lawyer-auto-reports`) — выключенным юристам `sendMonthlyReports` не шлёт. `DELETE /api/ai/chat/conversations` стирает все беседы человека,
  кнопка у клиента в «Настройки → Конфиденциальность». В отчёте за месяц блок «Запланировано на следующий месяц» (`period.plan`: сроки открытых дел и назначенные
  встречи), он же в PDF.
- Предпросмотр автоотчёта, срок хранения бесед, «план вижу» (18.12.2026): в «Клиентах» юриста строка «1-го числа клиентам уйдёт отчёт за месяц: …» со ссылками
  на отчёт этого месяца (`GET /matters/clients/auto-preview`, `autoPreview`; страница отчёта принимает `?month=`), с 28-го числа одно уведомление
  `client_report_preview` (`previewMonthlyReports`). Клиент в настройках выбирает срок хранения бесед с ИИ (`settings.aiRetentionDays`: 0, 30, 90): `purgeOldChats`
  стирает беседу через срок после последнего сообщения, привязанные к делу не трогает. Уведомление об отчёте несёт пункты плана (`metadata.plan`), клиент под ним
  жмёт «План вижу» (`POST /matters/plans/:id/seen`, отметка `planSeenAt` в самом уведомлении), юрист получает `client_plan_seen` и видит отметку в отчёте
  (`period.plan.seenAt`). Все три задачи идут в общем тике `reminderService` раз в 5 минут. Новых миграций нет.
- Предупреждение о сроке, вопрос по плану, запись вне отчёта (18.12.2026): перед сохранением срока хранения клиент видит, сколько бесед сотрётся сразу
  (`GET /api/ai/chat/stale?days=`, `staleChats` в `reminderService` — тот же отбор, что у чистки). Под планом в уведомлении кнопка «Есть вопрос»: открывает
  переписку с юристом с заготовкой текста (`metadata.chatId`, `ChatPage` берёт `location.state.draft`). Юрист в отчёте за месяц снимает запись с отчёта
  (`TimeEntry.offReport`, `POST /matters/:id/entries/:entryId/report`, миграция `20261218000007-add-time-entry-off-report`): в файл клиенту и его суммы она не идёт
  (`clientReport(..., { forClient: true })` в `reportFile`), в деле и в счёте остаётся; клиенту пометка не отдаётся.
- Панель уведомлений, причина, «не смогу», плавная нить (19.12.2026): `NotificationCenter` переведён на переменные темы (классы `.notif-*` в конце `glass.css`):
  у клиента события лежат на нити (точка залита у непрочитанных), у юриста — строки пульта с ромбом; плиток со значками нет. Снимая запись с отчёта, юрист
  может указать причину (`TimeEntry.offReason`: internal, gift, other; колонка в той же миграции `…000007`), клиенту она не отдаётся. Пункт плана со встречей
  несёт `consultationId`; клиент под уведомлением жмёт «Не смогу» (`POST /matters/plans/:id/cant`, отметка `cant` в самом уведомлении, один раз), юрист получает
  `client_cant` и видит «клиент не сможет» в отчёте (`period.plan.cant`). Перенос встречи остаётся за людьми. «Нить» стала плавной: узлы появляются следом за
  линией (`--i` на `li`), событие разворачивается и сворачивается (`.thread-fold`, сетка 0fr→1fr; закрытое событие остаётся в разметке, пока сворачивается),
  при наведении точка получает ореол; всё выключено при `prefers-reduced-motion`.
  Обзор клиента приведён к макету владельца (19.12.2026, он указал, что круг с числом и толстая нить — не тот вариант): срок — крупный текст «3 дня»
  (нажатие по-прежнему завязывает напоминания, `dayUnit` склоняет слово), справа кнопка «Открыть дело»; нить тонкая, с ромбами и волосяными линиями между
  событиями, подпись события (`note`) видна без раскрытия; счётчики ушли с нити в колонку «Ближайшее» (`aside` у `CaseThread`); вопрос ИИ — одна строка под
  нитью; заголовок страницы — приветствие по времени суток. Меню клиента — словами без значков, порядок как в макете, ИИ и калькуляторы в группе «Инструменты»
  (`plain` в `GlassShell`). Меню юриста не менялось.
  Продолжение 19.12.2026: меню клиента и юриста — словами без значков (`plain`, у админа по-старому); у клиента сверху «Обзор», «AI-помощник», «Найти юриста»
  (каталог `/lawyers` раньше в меню не стоял), ниже группы «Моё дело», «С юристом», «Инструменты». Обзор отдаёт `recentEvents` (последние `CaseAuditEvent` по делам
  клиента) — они лежат на нити после сроков, «Потянуть нить» ведёт на дело. `utils/nearDate.js`: «Завтра, 15:00», «через 3 дня». Консультации клиента: запись —
  строка на нити (`ConsultationCard fold`), по нажатию нить обводит запись (`.consult-fold::after`) и раскрывает её; стадии брони — `ConsultationTimeline` на
  классах `.thread-stages` (пройденное сплошной, вокруг текущей петля, дальше пунктир; у юриста та же полоса). Часовой пояс и «0 UZS» в записи скрыты, когда они
  ничего не сообщают. Страница сроков объясняет, откуда срок, и пишет у каждого, кто его поставил. Все списки `.on-thread` — на тонкой нити с ромбами.
  ИИ-проводник (19.12.2026, замысел владельца: вопрос ИИ → досье по делу → час с юристом → юрист ведёт дело): под последним ответом ИИ, если беседа похожа на
  настоящий спор (`looksLikeDispute` в `aiFormat.js`: файл, подробный рассказ или предмет спора с цифрой; считает код), стоит предложение «Собрать досье» с
  названием из первого вопроса. `POST /client/cases` принимает `conversationId`: дело привязывается к беседе, рассказом становятся вопросы человека; дальше ИИ
  отвечает уже по делу (так работало и раньше для дел из разбора). `GET /ai/chat/conversations` отдаёт `clientCase` у беседы. Путь из четырёх шагов —
  `components/Thread/PathLine.js`, стоит в беседе и на странице дела вместе со строкой «что дальше» (шаг 3 — когда есть активное почасовое дело).
  Файлы, приложенные в беседе по делу, сохраняются в досье (`savedFiles` в ответе, `storeDocx` + `clientCaseId`); в беседе без дела — нет.
  В беседе по делу ИИ последней строкой просит недостающую бумагу («Загрузите: …», `ASK_DOCS` в `legalAi.js`).
  Чат ИИ (19.12.2026): этапы ответа потоком (`Accept: application/x-ndjson`: read → search → write → check → translate → done), кнопка «Стоп»
  (обрыв соединения возвращает попытку и ответ не сохраняет), оценка ответа `POST /ai/chat/conversations/:id/feedback` (`AIMessage.helpful`,
  миграция `20261219000001-add-ai-message-helpful`). Меню клиента растёт: пункты появляются, когда в них есть что показать.
  Юрист, видимость действий (19.12.2026, владелец: «ничего не видно»): у юриста появился свой ИИ — пункт меню «AI-помощник», `/lawyer/ai`
  (`AIChatPageGlass role="lawyer"`: без записи к юристу, досье и подбора юристов). В карточке дела (`MatterCard`) кнопка «Выставить счёт» видна всегда
  (серая с подсказкой, пока нет невыставленного времени), рядом «Отчёт клиенту» (отчёт текущего месяца) и «Материалы дела» (когда клиент их открыл).
  В «Клиентах» у каждой строки кнопка «Отчёт».
  По разбору страниц 19.12.2026: на страницах ИИ нижняя командная строка скрыта (одно поле ввода; Ctrl/⌘K работает), у счёта «Ждёт оплаты» клиент видит
  кнопку «Оплатить сумму» (ведёт на счёт), в платежах везде «сум», статус «Завершена» серый, в свёрнутой записи консультации видна тема.
  Галочка «Открыть юристу материалы дела» живёт только на странице дела, под строкой «что дальше» (`components/Matters/ShareCase.js`); под ней — когда юрист
  последний раз открывал материалы (`caseSeenAt` в `GET /matters` для клиента, из журнала `case_viewed_by_lawyer`). В платежах — строка со ссылкой на дело.
  Подписи конца нити: «Вся история дела» (обзор), «Показать, что было раньше» (дело).
  Первый просмотр и напоминание юристу (19.12.2026): когда юрист впервые после открытия доступа читает материалы, клиент получает `matter_case_seen`
  (один раз на каждое открытие, `seenSince` в `matterService`). Если материалы открыты три дня, а юрист не смотрел, клиент видит «Напомнить юристу»
  (`canNudge` в списке дел, `POST /matters/:id/nudge-case`, уведомление `matter_case_nudge`, не чаще раза в сутки). Новых миграций нет.
  Тесты сервера не запускать одновременно с другим прогоном jest: база `emaslaxat_test` одна, прогоны ломают друг друга.
  «Клиент ждёт» и «отчёт отправлен» (19.12.2026): юристу `GET /matters` отдаёт `caseWaitingSince` (клиент открыл материалы, юрист после этого не смотрел) —
  строка-ссылка `.console-wait` над делами на главной (`DayConsole`) и пометка на кнопке «Материалы дела» в `MatterCard`. Уведомление `client_report` несёт
  `month`; отчёт за месяц отдаёт `period.sentAt` (старые уведомления узнаются по месяцу плана), под кнопками отчёта строка «Отправлен клиенту: …».
  В «Клиентах» юриста под кнопкой «Отчёт» — когда клиенту последний раз уходил отчёт (`reportSentAt` в `clientsOverview`). У клиента в «Документах» отчёт
  помечен «От юриста: имя» (`fromLawyer` в `GET /documents`, источник — уведомление `client_report`; своего поля у документа нет).
  У отчёта юриста в «Документах» нет статуса «В обработке» и кнопки проверки ИИ (`lawyerReport`); «От юриста» помечены отчёты и листы по шаблону юриста
  (`SheetRequest.clientDocumentId`); фильтр `GET /documents?fromLawyer=true`, счётчик `fromLawyerCount` в постраничном ответе.
  Счётчики папок в «Документах» считает сервер по всем файлам (`categoryCounts`); у отчёта юриста кнопка «Задать вопрос юристу» открывает переписку с заготовкой (`chatId` из уведомления об отчёте).
  Графики практики юриста (19.12.2026, по мотивам панелей FarmonX, только то, что нужно одному юристу): `GET /matters/practice?days=7|30|90`
  (`practiceOf` в `matterService`, чистая функция, тест `tests/practice.test.js`) — время по дням (в отчёт / снято), долг по возрасту счетов, клиенты по выручке,
  деньги по неделям (выставлено / оплачено, 8 недель). Страница «Аналитика»: `components/Lawyer/PracticeCharts.js`, классы `.practice-*` в конце `glass.css`.
  Выкатка 19.12.2026: backup `~/emaslaxat-backups/emaslaxat-prod-before-practice-20261219.dump`, бэкенд на Railway (`railway up -s backend` из `backend/api`,
  коммиты `1e70e39`…`f14d734`), миграции `20260920…`–`20261219000000` применены; фронт на Cloudflare Workers `emaslaxat-site` (emaslaxat.com) собирается с
  `VITE_DEMO_LOGIN=1`: на входе кнопки «Быстрый демо-вход: Клиент · Юрист» (`cdemo@t.uz`, `ldemo@t.uz`, пароль в коде; админа нет). Демо-юрист в статусе
  `pending_review` — в каталоге не виден, НЕ одобрять в админке. `data/laws.jsonl.gz` исключён через `.gitignore` и `.dockerignore`.
  В боевой базе есть CHECK-ограничения из миграций, которых нет в базах из `sync` (тесты их не ловят): новое значение в поле со списком — сверять с `pg_constraint`.
  `GET /api/laws/stats` — объём базы законов (в бою `fragments` из lexbase `/health`, локально `articles`). Обзор клиента считает долгом и счета по делам.
  Пауза таймера и итоги (19.12.2026): `TimeEntry.pausedAt`/`pausedSeconds` (миграция `20261219000002-add-time-entry-pause`), `POST /matters/:id/pause|resume`;
  в записанные минуты паузы не входят (`elapsed` в `matterService`, `useElapsed(running)` на фронте), клиент на паузе не видит «юрист сейчас работает».
  На пульте юриста рядом со «стоп» кнопка паузы и строка «Сегодня … · за неделю …» (`workedOf` в `DayConsole`, считает фронт по записям дел, неделя с понедельника).
  ВРЕМЕННО с 19.12.2026: на Railway стоит `AI_FREE_LIMIT=1000` (владелец снял плашку «оплатите» на время своей проверки). Вернуть три вопроса в день =
  удалить переменную у сервиса backend. Манера ответа FarmonX («Радар», шаги, что изменит вывод) лежит за `AI_ANSWER_VOICE=1` и с 19.12.2026 ВКЛЮЧЕНА на Railway
  по слову владельца (проверяет сам; на нашей модели нестабильна — `VOICE` в `legalAi.js`; выключить = удалить переменную). Беседа с досье у демо-клиента: «Работодатель второй месяц…» привязана к демо-делу.
  Локальное демо: API `PORT=3101 DB_NAME=emaslaxat_demo CORS_ORIGINS=http://localhost:3100`, фронт `VITE_API_URL=http://localhost:3101/api npx vite --port 3100`;
  вход `cdemo@t.uz` и `ldemo@t.uz`, пароль `Passw0rd1`. Ключей ИИ там нет.
- Доска «Цепь дела» (22.12.2026, ветка `claude/case-chain-board`, не выложена): полотно `components/Client/BoardCanvas.js` (листы и полотно двигаются, масштаб),
  раскладка без экрана `boardLayout.js` (нити, места подписей, стрелки; одна и та же для экрана и PDF), карточки `ChainCard.js`, стили `board.css`. Места листов —
  `board.pos` (сохраняются отдельно от правок). Слои — `LAYERS` в `chainArt.js`. Полный экран — `popover` (верхний слой). Номера листов постоянные: `services/caseKeep.js`
  сверяет новый разбор со старым, новое помечает (`added`, `analysis.grown`), одинаковые стороны сливает. Документ, добавленный в дело откуда угодно, ложится на доску при её
  открытии (один разбор из дневного лимита). Справа `BoardElex.js` — та же беседа дела, что в чате. В вопрос уходит выжимка `caseBlocks` (3–4 тыс. знаков вместо
  16–30 тыс.), файлы целиком — только непрочитанные и для черновика (`caseFull`). Подписи на языке экрана — `services/caseWords.js`, хранятся в `analysis.words`.
  Старые дела без `analysis.docs` сами не пересобираются: кнопка «+ Документ» или новый разбор.
- Layout: страницы кабинета монтировались дважды при переходе и теряли введённый текст (useOutlet, Layout.test.js).
- Frontend lint очищен (42 предупреждения → 0), исправлены stale/race в бронировании, AI-беседах и WebRTC; добавлены первые frontend unit-тесты.
- Клиентский каталог/профиль юристов: truthful loyalty/online/rating, единый price contract до 10 млн,
  debounce+AbortController, раздельные error/empty/background states, optimistic favorites с rollback/retry,
  avatar fallback, честный «Спросить AI», keyboard/a11y и adaptive 320/375/768/1440. Frontend unit 24/24.
- Frontend переведён CRA/react-app-rewired → Vite 7 + Vitest; Node 20, legacy build, ручной PWA,
  Nginx Railway runtime, VITE_* env, production audit без high/critical.
- Realtime presence отделён от booking availability: single-instance events, Redis cluster snapshots,
  atomic multi-tab, degraded unknown state, sessionVersion JWT и принудительный отзыв sockets.
- Read-only production DB audit: 23 таблицы, все 32 historical migrations в SequelizeMeta; найдено
  3376 duplicate indexes и 9 пустых consultation.problems. Три forward-only reconciliation
  migrations применены 18.08.2026 после backup; production post-audit: 40 индексов,
  drift/data violations = 0, SequelizeMeta = 35 записей.
- Единый гейт полноты профиля юриста применяется при submit и admin approve: обязательны фото, описание, реальная специализация, цена, расписание и документ.
- Публичный каталог/профиль юриста больше не отдаёт balance, pendingBalance, moderation fields и служебные timestamps; отзывы фильтруются по isHidden.
- Frontend route-level lazy loading: main bundle 572 KB → 318 KB gzip; production source maps отключены.
- Метрики рейтинга/отзывов/завершённых дел сверяются с реальными Review/Consultation при старте; сиды больше не создают вымышленные агрегаты.
- Payme Create/Perform/Cancel атомарны и идемпотентны; параллельный Perform резервирует сумму один раз; добавлен unique provider+transactionId.
- Docker Compose: исправлены frontend port и nginx upstream service names; sw.js больше не кэшируется immutable.
- Subscription.upsert → findOne + update/create (upsert не работал без уникального индекса)
- User.toJSON() теперь скрывает resetToken, resetTokenExpiry, verificationToken
- signaling.js: console.log/error → winston logger

### Текущие проблемы:
- sequelize.fn('DATE') может отличаться между PostgreSQL и SQLite — проверить в проде
- Нужна реальная SMTP конфигурация для email (сброс пароля использует Ethereal в dev)
- Payme ключи нужно получить на merchant.payme.uz и прописать в .env

### МИГРАЦИИ БД (sequelize-cli, настроено):
- `.sequelizerc` + `src/config/db-cli.js` (читает .env, окружения dev/test/production).
- `npm run db:migrate` / `db:migrate:undo` / `db:migrate:status`.
- server.js: dev — sync({alter}); prod — sync() без alter (изменения схемы только миграциями).
- ✅ Миграция `20260724000000-remove-dead-consultation-columns` — удалила мёртвые
  `consultations.rating/review` (идемпотентно). Поля убраны из модели. Прогнана на dev-БД,
  тесты 11/11 зелёные, сервер 200.

### BACKLOG (техдолг, отдельными решениями):
- (Опц.) baseline для чистого деплоя без sync: стратегия в docs/DB_BASELINE_PLAN.md. НЕ включать
  автоматический `db:migrate`, пока reconciliation migrations не применены в maintenance window и
  explicit baseline DDL не проверен на пустой БД и production backup clone.
- [x] **`POST /lawyers/:id/review` идемпотентен** (один отзыв на консультацию): `Review.findOrCreate`
  по `consultationId` + unique-индекс `reviews_consultation_id_unique` → повтор/гонка = 409, не 500.
  Миграции `20260808000000-dedupe-duplicate-reviews` (чистка дублей) +
  `20260808000001-add-reviews-consultation-unique` (индекс). Покрыто review-session.test.js
  (параллель 201+409, повтор 409) и reviews.test.js. Дублей в dev-БД: 0.

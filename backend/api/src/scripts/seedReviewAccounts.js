/*
  Учебные кабинеты для проверяющего App Store и Google Play: клиент и юрист с наполненным делом.
  Имена и дело вымышленные. Вход обычный, почтой и паролем: код из SMS или письма им не нужен,
  потому что почта подтверждена и двухэтапный вход выключен — правила входа для всех прочих не меняются.
  Пароли только из окружения, в репозитории и журнале их нет:
    REVIEW_SEED=1 REVIEW_CLIENT_PASSWORD=… REVIEW_LAWYER_PASSWORD=… node src/scripts/seedReviewAccounts.js
  Повторный запуск обновляет пароли и не плодит записи. Юрист «на проверке»: в каталог не попадает.
*/
const CLIENT_EMAIL = 'review.client@emaslaxat.com';
const LAWYER_EMAIL = 'review.lawyer@emaslaxat.com';
const LEGAL_VERSION = '2026-08-13';
const CASE_TITLE = 'Возврат залога за квартиру';

function readPasswords() {
  if (process.env.REVIEW_SEED !== '1') throw new Error('REVIEW_SEED=1 is required');
  const client = process.env.REVIEW_CLIENT_PASSWORD || '';
  const lawyer = process.env.REVIEW_LAWYER_PASSWORD || '';
  if (client.length < 12 || lawyer.length < 12) throw new Error('REVIEW_CLIENT_PASSWORD and REVIEW_LAWYER_PASSWORD: 12+ chars');
  return { client, lawyer };
}

// Статьи для ярлыков в ответе elex берём из базы законов, а не пишем от руки; базы нет — ответ без ярлыков
const lawSources = async (refs) => {
  try {
    const { getArticle } = require('../services/lawBase');
    const found = await Promise.all(refs.map(([code, num]) => getArticle({ code, num }).catch(() => null)));
    return found.filter(Boolean).map(({ ref, title, text, url, active, edition }) => ({ ref, title, text, url, active, edition }));
  } catch { return []; }
};

const day = (n) => new Date(Date.now() + n * 86400000);

async function seed(models, passwords) {
  const { User, LawyerProfile, ClientCase, CaseDeadline, Consultation, Message, Matter, TimeEntry, Invoice, AIConversation, AIMessage } = models;
  const person = async (email, fields, password) => {
    const found = await User.findOne({ where: { email } });
    const base = { ...fields, password, isVerified: true, isActive: true, twoFactorEnabled: false, legalAcceptedAt: new Date(), legalVersion: LEGAL_VERSION };
    return found ? found.update(base) : User.create({ email, ...base });
  };
  const client = await person(CLIENT_EMAIL, { name: 'Нодира Каримова', role: 'client' }, passwords.client);
  const lawyer = await person(LAWYER_EMAIL, { name: 'Бахтиёр Рашидов', role: 'lawyer' }, passwords.lawyer);
  if (!await LawyerProfile.findOne({ where: { userId: lawyer.id } })) {
    await LawyerProfile.create({
      userId: lawyer.id, specialization: 'Гражданское право', specializations: ['Гражданское право', 'Жилищное право'],
      professionalTitle: 'Юрист по жилищным спорам', location: 'Ташкент', region: 'Ташкент', languages: ['ru', 'uz'],
      description: 'Учебный профиль для проверки приложения. Ведёт жилищные и договорные споры.',
      timezone: 'Asia/Tashkent', consultationFormats: ['chat', 'audio', 'webrtc'], consultationDurations: [30, 60],
      experience: 8, price: 150000, schedule: { mon: { enabled: true, from: '09:00', to: '18:00' } },
      isAvailable: false, verificationStatus: 'pending_review', balance: 0, pendingBalance: 0,
    });
  }
  if (await ClientCase.findOne({ where: { clientId: client.id, title: CASE_TITLE } })) return { client, lawyer, created: false };

  const talk = await AIConversation.create({ userId: client.id, title: 'Хозяин не возвращает залог' });
  await AIMessage.bulkCreate([
    { conversationId: talk.id, isUser: true, text: 'Я съехала из съёмной квартиры месяц назад, а хозяин не возвращает залог 3 000 000 сум. Что делать?' },
    { conversationId: talk.id, isUser: false, sources: await lawSources([['ГК', '1023'], ['ГК', '603']]), text: 'Если найм закончился, а хозяин держит залог без оснований, его можно требовать как неосновательное обогащение: по ст. 1023 ГК РУз полученное нужно вернуть, если основание отпало.\n\nДоговор найма жилья заключается письменно (ст. 603 ГК РУз). Найдите его, расписку или перевод залога и акт передачи квартиры.\n\nНаправьте хозяину письменную претензию с суммой и сроком возврата. Если он не ответит, можно обратиться в суд. Точный порядок лучше проверить с юристом по вашему договору.' },
  ]);
  const legalCase = await ClientCase.create({
    clientId: client.id, title: CASE_TITLE, status: 'in_progress', conversationId: talk.id,
    description: 'Съехала из квартиры 20 ноября, ключи и квартиру передала по акту. Залог 3 000 000 сум хозяин не вернул, на звонки не отвечает.',
  });
  await CaseDeadline.bulkCreate([
    { clientCaseId: legalCase.id, title: 'Отправить претензию хозяину', dueAt: day(3), priority: 'high', source: 'lawyer' },
    { clientCaseId: legalCase.id, title: 'Срок ответа на претензию', dueAt: day(13), priority: 'medium', source: 'lawyer' },
  ]);
  const consultation = await Consultation.create({
    clientId: client.id, lawyerId: lawyer.id, type: 'chat', status: 'completed', question: 'Как вернуть залог за квартиру',
    specialization: 'Жилищное право', duration: 30, price: 0, isFree: true, billingStatus: 'none',
    scheduledStartAt: day(-2), scheduledEndAt: new Date(day(-2).getTime() + 30 * 60000), scheduleTimezone: 'Asia/Tashkent',
  });
  const lines = [
    [client, 'Здравствуйте! Хозяин не возвращает залог, договор и акт у меня есть.'],
    [lawyer, 'Здравствуйте, Нодира. Пришлите, пожалуйста, договор и акт передачи — подготовлю претензию.'],
    [client, 'Отправила в дело. Спасибо!'],
    [lawyer, 'Претензию составлю сегодня. Срок отправки — через три дня, он уже в разделе «Сроки».'],
  ];
  for (const [sender, text] of lines) await Message.create({ consultationId: consultation.id, senderId: sender.id, text, isRead: true });
  const matter = await Matter.create({
    lawyerId: lawyer.id, clientId: client.id, consultationId: consultation.id, clientCaseId: legalCase.id,
    title: CASE_TITLE, scope: 'Претензия хозяину и, если понадобится, иск о возврате залога', rate: 150000, hoursFrom: 1, hoursTo: 3,
    status: 'active', acceptedAt: day(-2), caseSharedAt: day(-2),
  });
  // Счёт за час работы: клиент видит его в деле и в платежах
  const work = await TimeEntry.create({ matterId: matter.id, lawyerId: lawyer.id, startedAt: day(-1), minutes: 60, note: 'Составил претензию хозяину квартиры' });
  const invoice = await Invoice.create({
    matterId: matter.id, minutes: 60, rate: 150000, amount: 150000,
    lines: [{ date: work.startedAt, note: work.note, minutes: 60, manual: false, amount: 150000 }],
  });
  await work.update({ invoiceId: invoice.id });
  return { client, lawyer, created: true };
}

async function main() {
  const passwords = readPasswords();
  const models = require('../models');
  const out = await seed(models, passwords);
  console.log(`review accounts ready: ${CLIENT_EMAIL}, ${LAWYER_EMAIL}; case ${out.created ? 'created' : 'kept'}`); // пароли не печатаем
  await models.sequelize.close();
}

if (require.main === module) main().catch((err) => { console.error(err.message); process.exit(1); });

module.exports = { seed, CLIENT_EMAIL, LAWYER_EMAIL };

const { paymentProvider } = require('./paymeCheckout');
const { Op } = require('sequelize');
const {
  sequelize, User, Consultation, ClientCase, Matter, TimeEntry, Invoice, Payment, LawyerProfile, FinancialEvent, Document, CaseDeadline, CaseAuditEvent, DeadlineReminder,
} = require('../models');
const { analysisView } = require('./caseAnalysisService');
const { areaName } = require('./costForecast');
const { createNotification } = require('./notificationService');
const { emitToUser } = require('../socket/io');

const MAX_RATE = 10_000_000;
const MAX_HOURS = 200; // ставка × часы помещаются в INTEGER
const MAX_ENTRY_MINUTES = 12 * 60;
const OPEN_INVOICE = ['sent', 'disputed'];
const STAGES = ['pretrial', 'first', 'appeal', 'cassation', 'enforcement'];
const OUTCOMES = ['won', 'partly', 'settled', 'lost', 'stopped'];
const OUTCOME_NAMES = { won: 'решено в вашу пользу', partly: 'решено частично в вашу пользу', settled: 'закончилось мировым соглашением', lost: 'решено не в вашу пользу', stopped: 'прекращено без решения' };
const STAGE_NAMES = { pretrial: 'досудебная работа', first: 'суд первой инстанции', appeal: 'апелляция', cassation: 'кассация', enforcement: 'исполнение решения' };

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const int = (value, min, max, message) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw fail(400, message);
  return n;
};
const text = (value, max) => String(value ?? '').trim().slice(0, max);
const noteOf = (value) => text(value, 500) || (() => { throw fail(400, 'Напишите, что сделано: это увидит клиент'); })();
// Паузы в работу не входят: время считается до начала текущей паузы и без прошлых
const elapsed = (entry) => Math.max(1, Math.ceil(((entry.pausedAt ? new Date(entry.pausedAt).getTime() : Date.now()) - new Date(entry.startedAt)) / 60000 - entry.pausedSeconds / 60));
const spaced = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');

const people = [
  { model: User, as: 'lawyer', attributes: ['id', 'name', 'avatar'] },
  { model: User, as: 'client', attributes: ['id', 'name', 'avatar'] },
];
const PUBLIC_OUTCOMES_MIN = 5; // меньше дел — цифры ничего не говорят и выдают отдельных клиентов
const invoiceView = ({ id, matterId, minutes, rate, amount, lines, status, disputeReason, paidAt, createdAt }) => ({
  id, matterId, minutes, rate, amount, lines, status, disputeReason, paidAt, createdAt,
});

/** Одинаковая картина для обеих сторон: клиент видит те же часы, что и юрист. */
const view = (matter) => {
  const m = matter.toJSON();
  const all = m.entries.filter((e) => e.minutes !== null);
  // Оплаченная отдельно консультация — в часах дела и под потолком (он в часах), но не в счёте и не в сумме денег
  const billable = all.filter((e) => !e.paidApart);
  const running = m.entries.find((e) => e.minutes === null);
  const sum = (list) => list.reduce((total, e) => total + e.minutes, 0);
  return {
    id: m.id, title: m.title, scope: m.scope, category: m.category, rate: m.rate, hoursFrom: m.hoursFrom, hoursTo: m.hoursTo, status: m.status,
    requestedHoursTo: m.requestedHoursTo, limitReason: m.limitReason, caseId: m.clientCaseId, caseShared: Boolean(m.caseSharedAt), stage: m.stage, stageAt: m.stageAt, outcome: m.outcome, outcomeNote: m.outcomeNote, outcomeAnswer: m.outcomeAnswer, lawyer: m.lawyer, client: m.client,
    createdAt: m.createdAt, acceptedAt: m.acceptedAt, closedAt: m.closedAt,
    running: running ? { id: running.id, startedAt: running.startedAt, pausedAt: running.pausedAt, pausedSeconds: running.pausedSeconds } : null,
    minutes: sum(all),
    paidMinutes: sum(all.filter((e) => e.paidApart)),
    unbilledMinutes: sum(billable.filter((e) => !e.invoiceId)),
    entries: all.map(({ id, startedAt, minutes, note, manual, invoiceId, offReport, offReason, consultationId, paidApart }) => ({ id, startedAt, minutes, note, manual, invoiceId, offReport, offReason, call: Boolean(consultationId), paidApart })),
    invoices: m.invoices.map(invoiceView),
  };
};

const sideOf = (user) => (user.role === 'lawyer' ? 'lawyerId' : 'clientId');
const list = async (user, { caseId, clientId } = {}) => {
  const rows = (await Matter.findAll({
  where: { [sideOf(user)]: user.id, ...(caseId ? { clientCaseId: caseId } : {}), ...(clientId ? { clientId } : {}) },
  include: [
    ...people,
    { model: TimeEntry, as: 'entries', separate: true, order: [['startedAt', 'DESC']] },
    { model: Invoice, as: 'invoices', separate: true, order: [['id', 'DESC']] },
  ],
  order: [['createdAt', 'DESC']], limit: 200,
})).map(view);
  // клиенту видно, когда юрист открывал материалы после того, как их открыли: журнал просмотров уже ведётся
  const sharedAt = new Map((await Matter.findAll({ where: { id: rows.filter((m) => m.caseShared && m.caseId).map((m) => m.id) }, attributes: ['id', 'clientCaseId', 'lawyerId', 'caseSharedAt'] })).map((m) => [m.id, m]));
  // одним запросом на все дела: меню спрашивает этот список раз в минуту
  const seen = new Map((sharedAt.size ? await CaseAuditEvent.findAll({
    where: { clientCaseId: [...sharedAt.values()].map((m) => m.clientCaseId), eventType: 'case_viewed_by_lawyer' },
    attributes: ['clientCaseId', 'actorUserId', [sequelize.fn('MAX', sequelize.col('created_at')), 'at']], group: ['clientCaseId', 'actorUserId'], raw: true,
  }) : []).map((e) => [`${e.clientCaseId} ${e.actorUserId}`, e.at]));
  return rows.map((m) => {
    const row = sharedAt.get(m.id);
    const last = row && seen.get(`${row.clientCaseId} ${row.lawyerId}`);
    const caseSeenAt = last && last >= row.caseSharedAt ? last : null;
    if (user.role === 'lawyer') return { ...m, caseWaitingSince: row && !caseSeenAt ? row.caseSharedAt : null }; // клиент открыл, юрист ещё не смотрел
    return { ...m, caseSeenAt, canNudge: Boolean(row && !caseSeenAt && Date.now() - new Date(row.caseSharedAt) >= NUDGE_DAYS * 86400000), entries: m.entries.map(({ offReport, offReason, ...e }) => e) };
  });
};

/** Изменение под блокировкой строки дела: таймер, счёт и потолок не разъедутся при двух вкладках. */
const change = (user, id, role, statuses, work) => sequelize.transaction(async (transaction) => {
  const matter = await Matter.findOne({ where: { id, [sideOf(user)]: user.id }, transaction, lock: transaction.LOCK.UPDATE });
  if (!matter || (role && user.role !== role)) throw fail(404, 'Дело не найдено');
  if (!statuses.includes(matter.status)) throw fail(409, 'Состояние дела уже изменилось. Обновите страницу.', 'MATTER_STATE');
  return work(matter, transaction);
});
const tell = (userId, type, title, matter, message = matter.title) => createNotification(userId, type, title, message, {
  matterId: matter.id, caseId: matter.clientCaseId,
});

// Дело можно предложить только своему клиенту: была принятая консультация
const clients = async (lawyerId) => {
  const rows = await Consultation.findAll({
    where: { lawyerId, status: ['accepted', 'in_progress', 'completed'], [Op.or]: [{ freeSource: null }, { freeSource: { [Op.ne]: THREAD } }] },
    attributes: ['id', 'question', 'createdAt'], include: [{ model: User, as: 'client', attributes: ['id', 'name'] }],
    order: [['createdAt', 'DESC']], limit: 200,
  });
  return rows.map((c) => ({ consultationId: c.id, question: c.question.slice(0, 160), createdAt: c.createdAt, client: c.client }));
};

/** Условия работы: одинаковы для предложения после консультации и для приглашения по ссылке. */
const termsOf = (body) => {
  const title = text(body.title, 200);
  if (title.length < 3) throw fail(400, 'Назовите дело');
  const rate = int(body.rate, 1000, MAX_RATE, 'Укажите ставку за час от 1 000 до 10 000 000 сум');
  const hoursTo = int(body.hoursTo, 1, MAX_HOURS, 'Укажите потолок часов от 1 до 200');
  const hoursFrom = int(body.hoursFrom, 1, hoursTo, 'Нижняя граница часов не может быть больше потолка');
  return { title, scope: text(body.scope, 3000), rate, hoursFrom, hoursTo };
};

const offer = async (user, body) => {
  const consultation = await Consultation.findOne({
    where: { id: body.consultationId, lawyerId: user.id, status: ['accepted', 'in_progress', 'completed'] },
  });
  if (!consultation) throw fail(404, 'Начать дело можно с клиентом, чью консультацию вы приняли');
  const terms = termsOf(body);
  const { title, rate, hoursTo } = terms;
  const linked = consultation.clientCaseId && await ClientCase.findByPk(consultation.clientCaseId, { attributes: ['analysis'] });
  const matter = await Matter.create({
    lawyerId: user.id, clientId: consultation.clientId, consultationId: consultation.id, clientCaseId: consultation.clientCaseId,
    ...terms, category: linked?.analysis?.category || areaName(consultation.specialization),
  });
  await tell(matter.clientId, 'matter_offer', `${user.name} предлагает вести ваше дело`, matter,
    `${title}: ${spaced(rate)} сум в час, не больше ${hoursTo} ч без вашего согласия`);
  return matter.id;
};

// Переписка на всё время ведения: чат консультации закрывается вместе с ней, а у приглашённого клиента его и не было.
// shortcut: это та же запись Consultation с freeSource='matter', свою таблицу заводить, когда понадобятся групповые чаты
const THREAD = 'matter';
const openThread = async ({ lawyerId, clientId, clientCaseId, title }, transaction) => {
  const where = { lawyerId, clientId, clientCaseId, freeSource: THREAD };
  const [thread, created] = await Consultation.findOrCreate({ where, defaults: { ...where, type: 'chat', status: 'accepted', price: 0, isFree: false, question: title }, transaction });
  if (!created) await thread.update({ archivedAt: null }, { transaction });
};
const closeThread = ({ lawyerId, clientId, clientCaseId }, transaction) => Consultation.update({ archivedAt: new Date() }, { where: { lawyerId, clientId, clientCaseId, freeSource: THREAD }, transaction });

const answer = async (user, id, accept) => {
  const matter = await change(user, id, 'client', ['offered'], async (m, transaction) => {
    if (!accept) return m.update({ status: 'declined' }, { transaction });
    // Часы и счета живут на странице дела: если дела ещё нет, заводим
    if (!m.clientCaseId) {
      const created = await ClientCase.create({ clientId: m.clientId, title: m.title, description: m.scope, status: 'in_progress' }, { transaction });
      await Consultation.update({ clientCaseId: created.id }, { where: { id: m.consultationId, clientCaseId: null }, transaction });
      m.clientCaseId = created.id;
    }
    m.set({ status: 'active', acceptedAt: new Date() });
    await openThread(m, transaction);
    return m.save({ transaction });
  });
  await tell(matter.lawyerId, 'matter_answer', accept ? 'Клиент согласился, можно начинать' : 'Клиент отказался от предложения', matter);
};

// Материалы дела юрист видит только с согласия клиента и только пока дело по часам активно.
const share = async (user, id, on) => {
  const matter = await change(user, id, 'client', ['active'], async (m, transaction) => {
    await m.update({ caseSharedAt: on ? new Date() : null }, { transaction });
    await CaseAuditEvent.create({ clientCaseId: m.clientCaseId, actorUserId: user.id, eventType: on ? 'case_shared_with_lawyer' : 'case_unshared_with_lawyer', metadata: { matterId: m.id } }, { transaction });
    return m;
  });
  if (on) await tell(matter.lawyerId, 'matter_case_shared', 'Клиент открыл вам материалы дела', matter);
};
const NUDGE_DAYS = 3;
const seenSince = (matter) => CaseAuditEvent.findOne({ where: { clientCaseId: matter.clientCaseId, actorUserId: matter.lawyerId, eventType: 'case_viewed_by_lawyer', createdAt: { [Op.gte]: matter.caseSharedAt } }, attributes: ['id', 'createdAt'], order: [['createdAt', 'DESC']] });
// Клиент напоминает юристу о материалах: открыты три дня, юрист не смотрел; не чаще раза в сутки
const nudgeCase = async (user, id) => {
  const matter = await Matter.findOne({ where: { id, clientId: user.id, status: 'active', caseSharedAt: { [Op.ne]: null } } });
  if (!matter?.clientCaseId) throw fail(404, 'Дело не найдено');
  if (Date.now() - new Date(matter.caseSharedAt) < NUDGE_DAYS * 86400000 || await seenSince(matter)) throw fail(409, 'Напоминание пока не нужно', 'MATTER_STATE');
  if ((await toldRecently([matter.lawyerId], 'matter_case_nudge', user.id, 24)).size) throw fail(429, 'Сегодня уже напоминали. Повторить можно через сутки');
  await createNotification(matter.lawyerId, 'matter_case_nudge', 'Клиент просит посмотреть материалы дела', matter.title, { matterId: matter.id, caseId: matter.clientCaseId, by: user.id });
};
// После встречи клиент просит вести дело: её чат уже закрыт, поэтому просьба приходит юристу уведомлением
const askLead = async (user, consultationId) => {
  const c = await Consultation.findOne({ where: { id: consultationId, clientId: user.id } });
  if (!c) throw fail(404, 'Встреча не найдена');
  if (c.status !== 'completed' && !c.lawyerEndedAt) throw fail(409, 'Встреча ещё не закончилась', 'MATTER_STATE');
  if ((await toldRecently([c.lawyerId], 'matter_ask', user.id, 24)).size) throw fail(429, 'Юрист уже получил вашу просьбу. Повторить можно через сутки');
  await createNotification(c.lawyerId, 'matter_ask', `${user.name} просит вести дело`, c.question.slice(0, 160), { consultationId: c.id, by: user.id });
};
const sharedMatter = async (user, id) => {
  const matter = await Matter.findOne({ where: { id, lawyerId: user.id, status: 'active', caseSharedAt: { [Op.ne]: null } } });
  if (!matter?.clientCaseId) throw fail(404, 'Дело не найдено'); // закрытое и чужое неотличимы
  return matter;
};
const sharedCase = async (user, id) => {
  const matter = await sharedMatter(user, id);
  const item = await ClientCase.findByPk(matter.clientCaseId);
  const [documents, deadlines, done] = await Promise.all([
    Document.findAll({ where: { clientCaseId: item.id, archivedAt: null }, attributes: ['id', 'name', 'type', 'size', 'createdAt', 'aiAnalysis'], order: [['createdAt', 'ASC']] }),
    CaseDeadline.findAll({ where: { clientCaseId: item.id }, attributes: ['id', 'title', 'dueAt', 'status', 'priority'], order: [['dueAt', 'ASC']] }),
    CaseAuditEvent.findAll({ where: { clientCaseId: item.id, eventType: 'ai_step_done' }, attributes: ['id', 'metadata', 'createdAt'], order: [['createdAt', 'ASC']], limit: 50 }),
  ]);
  const first = !(await seenSince(matter));
  await CaseAuditEvent.create({ clientCaseId: item.id, actorUserId: user.id, eventType: 'case_viewed_by_lawyer', metadata: { matterId: matter.id } });
  if (first) await tell(matter.clientId, 'matter_case_seen', 'Юрист открыл материалы вашего дела', matter); // один раз на каждое открытие доступа
  const { status, analysis, doneSteps, board } = analysisView(item);
  return { matterId: matter.id, title: item.title, description: item.description, analysisStatus: status, analysis, doneSteps, board, documents: documents.map((doc) => { const { aiAnalysis, ...d } = doc.get({ plain: true }); return { ...d, notes: aiAnalysis?.notes || [] }; }), deadlines, clientDone: done.map((e) => ({ id: e.id, title: e.metadata?.title, at: e.createdAt })) };
};
const saveBoard = async (user, id, body) => {
  const matter = await sharedMatter(user, id);
  const item = await ClientCase.findByPk(matter.clientCaseId);
  return require('./caseBoard').save(item, body, 'lawyer');
};
const caseWords = async (user, id, lang) => require('./caseWords').wordsFor(await ClientCase.findByPk((await sharedMatter(user, id)).clientCaseId), lang);
const askBoard = async (user, id, body) => {
  const matter = await sharedMatter(user, id);
  return require('./caseBoardAsk').ask(await ClientCase.findByPk(matter.clientCaseId), body);
};
// Своя доска юриста у любого его дела, кроме отклонённого: клиент её не видит
const ownMatter = async (user, id) => {
  const matter = await Matter.findOne({ where: { id, lawyerId: user.id, status: { [Op.ne]: 'declined' } } });
  if (!matter) throw fail(404, 'Дело не найдено');
  return matter;
};
const ownBoard = async (user, id) => {
  const m = await ownMatter(user, id);
  const client = await User.findByPk(m.clientId, { attributes: ['name'] });
  return { id: m.id, title: m.title, client: client?.name || '', status: m.status, caseShared: Boolean(m.caseSharedAt && m.clientCaseId), board: m.board || {} };
};
const saveOwnBoard = async (user, id, body) => require('./caseBoard').save(await ownMatter(user, id), body, 'lawyer');
const askOwnBoard = async (user, id, body) => require('./caseBoardAsk').ask(await ownMatter(user, id), body);
/** Доска юриста как цепочка для PDF: листы по порядку, у каждого — из чего следует. */
const ownBoardPdf = async (user, id) => {
  const m = await ownMatter(user, id);
  const { sheets = [], links = [] } = m.board || {};
  if (!sheets.length) throw fail(404, 'Доска пустая');
  const chain = sheets.map((s) => ({ id: s.id, title: s.kind === 'event' ? s.title : `${s.title}${s.role ? `, ${s.role}` : ''}`, text: s.text, proof: 'drawn', from: links.filter((l) => l.to === s.id).map((l) => ({ id: l.from })) }));
  return { title: m.title, analysis: { chain }, drawn: true };
};
/** «Взять из доски клиента»: разбор elex, участники и начерченное клиентом ложатся на доску юриста своими листами. Повтор не дублирует. */
const importClientBoard = async (user, id) => {
  const m = await ownMatter(user, id);
  // после закрытия дела свежие материалы клиента юристу уже не принадлежат
  if (m.status !== 'active' || !m.caseSharedAt || !m.clientCaseId) throw fail(409, 'Клиент не открыл материалы дела');
  const item = await ClientCase.findByPk(m.clientCaseId);
  const a = item?.analysis || {};
  const theirs = item?.board || {};
  const key = (x) => `uk${String(x).toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 25); // свой id, не пересекается с листами юриста
  const now = m.board || {};
  const sheets = [...(now.sheets || [])];
  const have = new Set(sheets.map((s) => s.id));
  const put = (s) => { if (s.title && !have.has(s.id) && sheets.length < require('./caseBoard').LIMIT.sheets) { have.add(s.id); sheets.push(s); } };
  (a.parties || []).forEach((p) => put({ id: key(p.id), kind: p.kind === 'person' ? 'person' : 'company', title: p.name, role: p.role || '', side: p.side || 'neutral', text: '' }));
  (a.chain || []).forEach((e) => put({ id: key(e.id), kind: 'event', title: e.title, text: [e.date, e.text].filter(Boolean).join(' · ') }));
  (theirs.sheets || []).forEach((s) => put({ ...s, id: key(s.id) }));
  const wanted = [
    ...(a.chain || []).flatMap((e) => (e.from || []).map((f) => [f.id, e.id])),
    ...(a.parties || []).flatMap((p) => (p.ties || []).map((t) => [p.id, t.to])),
    ...(theirs.links || []).map((l) => [l.from, l.to]),
  ].map(([from, to]) => ({ from: key(from), to: key(to) })).filter((l) => have.has(l.from) && have.has(l.to) && l.from !== l.to);
  const links = [...(now.links || []), ...wanted].slice(0, require('./caseBoard').LIMIT.links);
  const added = sheets.length - (now.sheets || []).length;
  const board = await require('./caseBoard').save(m, { rev: now.rev || 0, sheets, links, marks: now.marks || [] }, 'lawyer');
  return { board, added };
};
const sharedDocument = async (user, id, documentId) => {
  const matter = await sharedMatter(user, id);
  const document = await Document.findOne({ where: { id: documentId, clientCaseId: matter.clientCaseId, archivedAt: null } });
  if (!document) throw fail(404, 'Документ не найден');
  await CaseAuditEvent.create({ clientCaseId: matter.clientCaseId, actorUserId: user.id, eventType: 'document_accessed', metadata: { documentId: document.id, matterId: matter.id } });
  return document;
};

// ─── Стадия и общие сроки ───────────────────────────────────

// Дело, которое юрист выбрал в чате ИИ: сводка текстом идёт в начало беседы с elex (файлы elex не читает).
// Своё дело видно всегда — название, клиент, стадия, предмет; рассказ, разбор и сроки клиента — только пока он открыл материалы.
const BRIEF_MAX = 8000;
const aiBrief = async (user, id) => {
  const matter = await Matter.findOne({ where: { id, lawyerId: user.id }, include: [people[1]] });
  if (!matter) throw fail(404, 'Дело не найдено');
  const lines = [`Я юрист. Вопрос по моему делу «${matter.title}». Клиент: ${matter.client?.name || '—'}.`,
    matter.stage && `Стадия: ${STAGE_NAMES[matter.stage]}.`, matter.scope && `Что я делаю по делу: ${matter.scope}`];
  if (matter.status === 'active' && matter.caseSharedAt && matter.clientCaseId) {
    const item = await ClientCase.findByPk(matter.clientCaseId);
    const deadlines = await CaseDeadline.findAll({ where: { clientCaseId: item.id, status: 'pending' }, attributes: ['title', 'dueAt'], order: [['dueAt', 'ASC']], limit: 10 });
    const { sources, ...analysis } = item.analysis || {};
    lines.push(`Рассказ клиента: ${item.description || '—'}`,
      deadlines.length && `Сроки: ${deadlines.map((d) => `${d.title} — ${new Date(d.dueAt).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' })}`).join('; ')}`,
      item.analysis && `Прошлый разбор: ${JSON.stringify(analysis)}`);
    await CaseAuditEvent.create({ clientCaseId: item.id, actorUserId: user.id, eventType: 'case_viewed_by_lawyer', metadata: { matterId: matter.id, via: 'ai' } });
  }
  return { id: matter.id, title: matter.title, client: matter.client?.name, text: lines.filter(Boolean).join('\n').slice(0, BRIEF_MAX) };
};

const setStage = async (user, id, stage) => {
  if (!STAGES.includes(stage)) throw fail(400, 'Неизвестная стадия дела');
  const matter = await change(user, id, 'lawyer', ['active'], async (m, transaction) => {
    if (m.stage === stage) return null;
    if (m.clientCaseId) await CaseAuditEvent.create({ clientCaseId: m.clientCaseId, actorUserId: user.id, eventType: 'stage_changed', metadata: { matterId: m.id, stage } }, { transaction });
    return m.update({ stage, stageAt: new Date() }, { transaction });
  });
  if (matter) await tell(matter.clientId, 'matter_stage', `Дело перешло на стадию: ${STAGE_NAMES[stage]}`, matter);
};

/** Исход отмечает юрист, когда работа закончена; поправить можно, клиент узнаёт о каждой записи. */
const setOutcome = async (user, id, body) => {
  if (!OUTCOMES.includes(body.outcome)) throw fail(400, 'Выберите, чем закончилось дело');
  const matter = await change(user, id, 'lawyer', ['closed'], (m, transaction) => {
    if (!m.acceptedAt) throw fail(409, 'Работа по этому делу не начиналась'); // отозванное предложение итога не имеет
    return m.update({ outcome: body.outcome, outcomeNote: text(body.note, 500) || null, outcomeAnswer: null, outcomeAnsweredAt: null }, { transaction }); // новый итог клиент подтверждает заново
  });
  await tell(matter.clientId, 'matter_outcome', `Юрист записал итог дела: ${OUTCOME_NAMES[matter.outcome]}`, matter);
};

/** Клиент отвечает на записанный итог один раз; после правки итога юристом — заново. */
const answerOutcome = async (user, id, agree) => {
  const matter = await change(user, id, 'client', ['closed'], (m, transaction) => {
    if (!m.outcome) throw fail(409, 'Юрист ещё не записал итог');
    if (m.outcomeAnswer) throw fail(409, 'Вы уже ответили на этот итог');
    return m.update({ outcomeAnswer: agree ? 'confirmed' : 'disputed', outcomeAnsweredAt: new Date() }, { transaction });
  });
  await tell(matter.lawyerId, 'matter_outcome', agree ? 'Клиент подтвердил итог дела' : 'Клиент не согласен с итогом дела', matter);
};

/** Итоги для открытого профиля: только подтверждённые клиентами и только когда их набралось достаточно. */
const publicOutcomes = async (lawyerId) => {
  const rows = await Matter.findAll({ where: { lawyerId, status: 'closed', outcomeAnswer: 'confirmed' }, attributes: ['outcome'], raw: true });
  if (rows.length < PUBLIC_OUTCOMES_MIN) return null;
  return { total: rows.length, ...Object.fromEntries(OUTCOMES.map((o) => [o, rows.filter((r) => r.outcome === o).length])) };
};

// ─── Конфликт интересов ─────────────────────────────────────
// Сверка по именам (падежи срезаем до основы: «Каримовой Азизе» = «Азиза Каримова») и по номерам: телефон, ИНН, ПИНФЛ. Это подсказка, решает юрист.
// shortcut: сумма от 100 000 000 тоже выглядит как номер, совпасть должна цифра в цифру; при ложных срабатываниях брать номер только рядом со словами «ИНН», «тел».
// Номер — от 9 цифр подряд, внутри допустимы пробелы, скобки и дефисы; у телефона отбрасываем код страны 998.
const numbersOf = (value) => (String(value || '').match(/\d[\d\s()-]{7,}\d/g) || []).map((n) => n.replace(/\D/g, '')).filter((n) => n.length >= 9 && n.length <= 14).map((n) => (n.length === 12 && n.startsWith('998') ? n.slice(3) : n));
// Латиница приводится к кириллице, узбекские буквы и мягкий знак сглаживаются: «Yusupova Dilnoza» = «Дильноза Юсупова».
// shortcut: гласные не угадываем («Qodirov» и «Кадыров» не совпадут), при жалобах — сравнивать по согласным.
const PAIRS = [['sh', 'ш'], ['ch', 'ч'], ['ya', 'я'], ['yu', 'ю'], ['yo', 'е'], ['ye', 'е'], ['kh', 'х'], ['zh', 'ж'], ['ts', 'ц']];
const LATIN = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х', y: 'й', z: 'з' };
const FOLD = { ё: 'е', қ: 'к', ғ: 'г', ў: 'у', ҳ: 'х' };
const sameScript = (value) => PAIRS.reduce((v, [from, to]) => v.replaceAll(from, to), String(value || '').toLowerCase().replace(/['’ʻ`ьъ]/g, ''))
  .replace(/[a-zёқғўҳ]/g, (ch) => LATIN[ch] || FOLD[ch]);
const nameWords = (value) => sameScript(value).match(/\p{L}+/gu) || [];
const stemsOf = (name) => nameWords(name).filter((w) => w.length >= 3).map((w) => w.slice(0, Math.max(4, w.length - 2)));
const mentions = (textValue, name, min = 2) => {
  const stems = stemsOf(name);
  const found = nameWords(textValue);
  return stems.length >= min && stems.every((stem) => found.some((w) => w.startsWith(stem)));
};

/**
 * consultationId — новый клиент: (1) не назван ли в его обращении другой клиент юриста, (2) не назван ли он сам в чужих обращениях и делах.
 * name — другая сторона, введённая вручную: нет ли её среди клиентов юриста.
 */
const conflicts = async (user, { consultationId, name }) => {
  const [consultations, own] = await Promise.all([
    Consultation.findAll({ where: { lawyerId: user.id }, attributes: ['id', 'clientId', 'question', 'createdAt'], include: [{ ...people[1], attributes: ['id', 'name', 'phone'] }], order: [['createdAt', 'DESC']], limit: 1000 }),
    Matter.findAll({ where: { lawyerId: user.id }, attributes: ['clientId', 'title', 'scope', 'createdAt'], limit: 1000 }),
  ]);
  const clientsById = new Map(consultations.filter((c) => c.client).map((c) => [c.clientId, c.client.name]));
  const current = consultationId && consultations.find((c) => c.id === consultationId);
  if (consultationId && !current) throw fail(404, 'Консультация не найдена');
  const hits = [];
  const add = (hit) => hits.some((h) => h.kind === hit.kind && h.name === hit.name) || hits.push(hit);
  const others = [...clientsById].filter(([id]) => id !== current?.clientId);

  const opponent = text(name, 120);
  if (opponent) for (const [, clientName] of others) if (mentions(clientName, opponent, 1) || mentions(opponent, clientName)) add({ kind: 'opponentIsClient', name: clientName });

  // Номера: телефон клиента против названного номера, и один и тот же номер (ИНН, телефон) в чужих обращениях и делах
  const phones = new Map(consultations.filter((c) => c.client?.phone).map((c) => [c.clientId, numbersOf(c.client.phone)[0]]));
  const texts = [...consultations.map((c) => ({ clientId: c.clientId, words: c.question })), ...own.map((m) => ({ clientId: m.clientId, words: `${m.title} ${m.scope}` }))];
  const asked = new Set([...numbersOf(opponent), ...(current ? numbersOf(current.question) : [])]);
  if (asked.size) {
    for (const [id, clientName] of others) if (asked.has(phones.get(id))) add({ kind: 'opponentIsClient', name: clientName });
    for (const item of texts) if (item.clientId !== current?.clientId && numbersOf(item.words).some((n) => asked.has(n))) add({ kind: 'numberSeen', name: clientsById.get(item.clientId) || '' });
  }
  if (current) {
    const own9 = phones.get(current.clientId);
    if (own9) for (const item of texts) if (item.clientId !== current.clientId && numbersOf(item.words).includes(own9)) add({ kind: 'clientIsOpponent', name: clientsById.get(item.clientId) || '' });
    for (const [, clientName] of others) if (mentions(current.question, clientName)) add({ kind: 'opponentIsClient', name: clientName });
    const self = clientsById.get(current.clientId);
    const told = [
      ...consultations.filter((c) => c.clientId !== current.clientId).map((c) => ({ clientId: c.clientId, words: c.question, date: c.createdAt })),
      ...own.filter((m) => m.clientId !== current.clientId).map((m) => ({ clientId: m.clientId, words: `${m.title} ${m.scope}`, date: m.createdAt })),
    ];
    for (const item of told) if (mentions(item.words, self)) add({ kind: 'clientIsOpponent', name: clientsById.get(item.clientId) || '', date: item.date });
  }
  return { hits, checked: clientsById.size };
};

/** Сроки по всем делам, которые клиенты открыли юристу: один список на обе стороны. */
const deadlines = async (user) => {
  const open = await Matter.findAll({
    where: { lawyerId: user.id, status: 'active', caseSharedAt: { [Op.ne]: null }, clientCaseId: { [Op.ne]: null } },
    attributes: ['id', 'title', 'clientCaseId'], include: [people[1]],
  });
  const byCase = new Map(open.map((m) => [m.clientCaseId, m]));
  const rows = await CaseDeadline.findAll({
    where: { clientCaseId: [...byCase.keys()], status: 'pending' },
    attributes: ['id', 'title', 'dueAt', 'priority', 'source', 'clientCaseId'], order: [['dueAt', 'ASC']], limit: 500,
  });
  // Рядом со сроками — предстоящие консультации из расписания: один календарь на всё
  const meetings = await Consultation.findAll({
    where: { lawyerId: user.id, status: ['accepted', 'in_progress'], scheduledStartAt: { [Op.gte]: new Date(Date.now() - 86400000) } },
    attributes: ['id', 'scheduledStartAt'], include: [people[1]], order: [['scheduledStartAt', 'ASC']], limit: 200,
  });
  const profile = await LawyerProfile.findOne({ where: { userId: user.id }, attributes: ['timezone'] });
  return {
    timezone: profile?.timezone || 'Asia/Tashkent', // в нём же сервер понимает время переноса встречи
    consultations: meetings.map((c) => ({ id: c.id, startAt: c.scheduledStartAt, client: c.client?.name })),
    matters: open.map((m) => ({ id: m.id, title: m.title, client: m.client?.name })),
    deadlines: rows.map(({ id, title, dueAt, priority, source, clientCaseId }) => {
      const m = byCase.get(clientCaseId);
      return { id, title, dueAt, priority, source, matterId: m.id, matterTitle: m.title, client: m.client?.name };
    }),
  };
};

/** Всё, что у юриста есть по одному клиенту, одной страницей: дела и часы, деньги, сроки, листы, встречи. Чужой клиент и незнакомый неотличимы. */
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TASHKENT = 5 * 3600000; // UTC+5 без перехода на летнее время

/** Что сделано за месяц: работы с суммой по ставке дела, выставлено и оплачено счетами, встречи. */
const periodOf = (month, rows, meetings, deadlines, forClient) => {
  const [y, m] = month.split('-').map(Number);
  const from = Date.UTC(y, m - 1, 1) - TASHKENT;
  const to = Date.UTC(y, m, 1) - TASHKENT;
  const inside = (date) => date && new Date(date).getTime() >= from && new Date(date).getTime() < to;
  const after = Date.UTC(y, m + 1, 1) - TASHKENT;
  const next = (date) => date && new Date(date).getTime() >= to && new Date(date).getTime() < after;
  // В файл клиенту не идут записи, которые юрист снял с отчёта; на экране юриста они видны с пометкой
  const entries = rows.flatMap((r) => r.entries.filter((e) => inside(e.startedAt) && !(forClient && e.offReport)).map((e) => ({ id: e.id, matterId: r.id, offReport: e.offReport, offReason: e.offReason, call: e.call, paidApart: e.paidApart, date: e.startedAt, minutes: e.minutes, note: e.note, matterTitle: r.title, amount: e.paidApart ? 0 : Math.round((e.minutes * r.rate) / 60) })))
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  const invoices = rows.flatMap((r) => r.invoices);
  const total = (list, pick) => list.reduce((acc, item) => acc + pick(item), 0);
  return {
    month,
    entries,
    minutes: total(entries, (e) => e.minutes), // оплаченная отдельно консультация в часах есть, в сумме (amount) — нет
    amount: total(entries, (e) => e.amount),
    issued: total(invoices.filter((i) => i.status !== 'cancelled' && inside(i.createdAt)), (i) => i.amount),
    paid: total(invoices.filter((i) => i.status === 'paid' && inside(i.paidAt)), (i) => i.amount),
    meetings: meetings.filter((c) => c.status === 'completed' && inside(c.scheduledStartAt)).length,
    // Что впереди: сроки открытых дел и назначенные встречи следующего месяца
    plan: {
      month: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7),
      deadlines: deadlines.filter((d) => next(d.dueAt)),
      meetings: meetings.filter((c) => ['accepted', 'pending'].includes(c.status) && next(c.scheduledStartAt)).map((c) => c.scheduledStartAt),
      meetingIds: meetings.filter((c) => ['accepted', 'pending'].includes(c.status) && next(c.scheduledStartAt)).map((c) => c.id),
    },
  };
};

const clientReport = async (user, clientId, month, { forClient = false } = {}) => {
  if (month && !MONTH_RE.test(month)) throw fail(400, 'Месяц указывается как ГГГГ-ММ');
  const { SheetRequest } = require('../models');
  const [rows, meetings, client, sheets] = await Promise.all([
    list(user, { clientId }),
    Consultation.findAll({ where: { lawyerId: user.id, clientId }, attributes: ['id', 'status', 'scheduledStartAt'], order: [['scheduledStartAt', 'ASC']], limit: 300 }),
    User.findByPk(clientId, { attributes: ['id', 'name'] }),
    SheetRequest.findAll({ where: { lawyerId: user.id, clientId, status: 'sent' }, attributes: ['id', 'title', 'createdAt', 'remindedAt'], order: [['createdAt', 'ASC']] }),
  ]);
  if (!client || (!rows.length && !meetings.length)) throw fail(404, 'Клиент не найден');
  const shared = new Map(rows.filter((m) => m.status === 'active' && m.caseShared && m.caseId).map((m) => [m.caseId, m]));
  const due = await CaseDeadline.findAll({ where: { clientCaseId: [...shared.keys()], status: 'pending' }, attributes: ['id', 'title', 'dueAt', 'clientCaseId'], order: [['dueAt', 'ASC']], limit: 20 });
  const invoices = rows.flatMap((m) => m.invoices.map((i) => ({ id: i.id, amount: i.amount, status: i.status, createdAt: i.createdAt, matterTitle: m.title })));
  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
  const now = Date.now();
  const deadlines = due.map(({ id, title, dueAt, clientCaseId }) => ({ id, title, dueAt, matterId: shared.get(clientCaseId).id, matterTitle: shared.get(clientCaseId).title }));
  const done = meetings.filter((c) => c.status === 'completed');
  const period = month ? periodOf(month, rows, meetings, deadlines, forClient) : null;
  if (period) {
    // Клиент отметил в уведомлении об отчёте, что план видел
    // shortcut: отметка живёт в самом уведомлении; понадобится история согласований — вынести в свою таблицу
    const { Notification } = require('../models');
    const all = (await Notification.findAll({ where: { userId: clientId, type: 'client_report', metadata: { by: user.id } }, attributes: ['metadata', 'createdAt'], order: [['createdAt', 'DESC']], limit: 30 }));
    period.sentAt = all.find((n) => (n.metadata.month || n.metadata.auto || (n.metadata.plan?.month === period.plan.month && month)) === month)?.createdAt || null; // отчёт за этот месяц уже уходил клиенту
    const notes = all.filter((n) => n.metadata.plan?.month === period.plan.month);
    period.plan.seenAt = notes.find((n) => n.metadata.planSeenAt)?.metadata.planSeenAt || null;
    // Встречи, про которые клиент ответил «не смогу»
    period.plan.cant = [...new Set(notes.flatMap((n) => n.metadata.plan.items.filter((i) => i.cant).map((i) => i.consultationId)))];
  }
  return {
    client: { id: client.id, name: client.name },
    totals: {
      minutes: sum(rows, (m) => m.minutes),
      unbilled: sum(rows, (m) => Math.round((m.unbilledMinutes * m.rate) / 60)),
      owed: sum(invoices.filter((i) => OPEN_INVOICE.includes(i.status)), (i) => i.amount),
      paid: sum(invoices.filter((i) => i.status === 'paid'), (i) => i.amount),
    },
    matters: rows.map(({ id, title, status, stage, outcome, minutes, unbilledMinutes, hoursFrom, hoursTo, rate, caseShared, running }) => ({ id, title, status, stage, outcome, minutes, unbilledMinutes, hoursFrom, hoursTo, rate, caseShared, running: Boolean(running) })),
    invoices: invoices.filter((i) => OPEN_INVOICE.includes(i.status)),
    deadlines,
    sheets: sheets.map(({ id, title, createdAt, remindedAt }) => ({ id, title, createdAt, remindedAt })),
    period,
    meetings: {
      done: done.length,
      last: done.at(-1)?.scheduledStartAt || null,
      next: meetings.find((c) => ['accepted', 'pending', 'in_progress'].includes(c.status) && c.scheduledStartAt && new Date(c.scheduledStartAt).getTime() > now - 3600000)?.scheduledStartAt || null,
    },
  };
};

/** Было ли клиенту такое уведомление от этого юриста за последние часы: чтобы кнопкой нельзя было засыпать человека. */
const toldRecently = async (clientIds, type, lawyerId, hours) => {
  const { Notification } = require('../models');
  const rows = await Notification.findAll({ where: { userId: clientIds, type, metadata: { by: lawyerId }, createdAt: { [Op.gt]: new Date(Date.now() - hours * 3600000) } }, attributes: ['userId'] });
  return new Set(rows.map((n) => n.userId));
};

const reportFile = async (user, clientId, month) => {
  const { reportPdf, titleOf } = require('./reportPdf');
  const report = await clientReport(user, clientId, month, { forClient: true });
  return { report, title: titleOf(report), buffer: await reportPdf(report, user.name || 'юрист') };
};

/** Отчёт уходит клиенту файлом в «Документы»; в последнюю общую переписку встаёт строка о нём. */
const sendReport = async (user, clientId, month, { auto = false } = {}) => {
  const { report, title, buffer } = await reportFile(user, clientId, month);
  if (!auto && (await toldRecently([clientId], 'client_report', user.id, 1)).size) throw fail(429, 'Отчёт уже отправлен. Повторить можно через час');
  const document = await require('./docxTemplate').storeDocx(clientId, `${title} — ${user.name || 'юрист'}`, buffer, 'Другое', 'pdf');
  const ahead = report.period?.plan;
  const items = ahead ? [...ahead.deadlines.map((d) => ({ title: d.title, at: d.dueAt })), ...ahead.meetings.map((at, i) => ({ title: 'Встреча с юристом', at, consultationId: ahead.meetingIds[i] }))].sort((a, b) => new Date(a.at) - new Date(b.at)).slice(0, 10) : [];
  const plan = items.length ? { plan: { month: ahead.month, items } } : {};
  const chat = await Consultation.findOne({ where: { lawyerId: user.id, clientId, status: ['accepted', 'in_progress', 'completed'] }, order: [['createdAt', 'DESC']] });
  await createNotification(clientId, 'client_report', auto ? 'Отчёт юриста за прошлый месяц' : 'Юрист прислал отчёт', `${title}: файл лежит в ваших документах`, { documentId: document.id, by: user.id, ...(month && { month }), ...(auto && { auto: month }), ...plan, ...(chat && { chatId: chat.id }) });
  if (chat) await require('./chatService').createIdempotentMessage({ consultation: chat, senderId: user.id, text: `${title}: файл лежит в ваших документах, «${document.name}»`, notify: false });
  return { documentId: document.id, name: document.name, chat: Boolean(chat), client: report.client.name };
};

/** Клиент отмечает в уведомлении об отчёте, что план на следующий месяц видел; юрист об этом узнаёт. Один раз. */
const planSeen = async (user, notificationId) => {
  const { Notification } = require('../models');
  const note = await Notification.findOne({ where: { id: notificationId, userId: user.id, type: 'client_report' } });
  if (!note?.metadata.plan) throw fail(404, 'План не найден');
  if (note.metadata.planSeenAt) return { seenAt: note.metadata.planSeenAt };
  const seenAt = new Date().toISOString();
  await note.update({ metadata: { ...note.metadata, planSeenAt: seenAt } });
  const { monthName } = require('./reportPdf');
  await createNotification(note.metadata.by, 'client_plan_seen', `${user.name || 'Клиент'}: план на ${monthName(note.metadata.plan.month)} видел`, 'Клиент подтвердил, что знает сроки и встречи следующего месяца', { clientId: user.id, month: note.metadata.plan.month });
  return { seenAt };
};

/** Клиент отвечает на встречу из плана «не смогу в этот день»: юрист узнаёт сразу, перенос остаётся за людьми. Один раз на встречу. */
const planCant = async (user, notificationId, consultationId) => {
  const { Notification } = require('../models');
  const note = await Notification.findOne({ where: { id: notificationId, userId: user.id, type: 'client_report' } });
  const item = note?.metadata.plan?.items.find((i) => i.consultationId && i.consultationId === consultationId);
  if (!item) throw fail(404, 'Встреча не найдена');
  if (item.cant) return { cant: true };
  await note.update({ metadata: { ...note.metadata, plan: { ...note.metadata.plan, items: note.metadata.plan.items.map((i) => (i === item ? { ...i, cant: true } : i)) } } });
  const when = new Date(item.at).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'long' });
  await createNotification(note.metadata.by, 'client_cant', `${user.name || 'Клиент'} не сможет прийти ${when}`, 'Клиент ответил на план. Предложите другое время в расписании', { clientId: user.id, consultationId });
  return { cant: true };
};

/** Что уйдёт клиентам первого числа: у кого в текущем месяце записаны работы. Юрист видит это заранее и успевает поправить записи. */
const autoPreview = async (user) => {
  const profile = await LawyerProfile.findOne({ where: { userId: user.id }, attributes: ['autoReports'] });
  const local = new Date(Date.now() + TASHKENT);
  const month = local.toISOString().slice(0, 7);
  const sendAt = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1) - TASHKENT);
  if (profile?.autoReports === false) return { on: false, month, sendAt, clients: [] };
  const from = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - TASHKENT;
  const byClient = new Map();
  for (const m of await list(user)) {
    const minutes = m.entries.filter((e) => new Date(e.startedAt).getTime() >= from).reduce((acc, e) => acc + e.minutes, 0);
    if (minutes) byClient.set(m.client.id, { id: m.client.id, name: m.client.name, minutes: (byClient.get(m.client.id)?.minutes || 0) + minutes });
  }
  return { on: true, month, sendAt, clients: [...byClient.values()] };
};

/** Напоминание об оплате по счетам, которые ждут клиента; оспоренные не трогаем — там спор, а не забывчивость. */
const remindPayment = async (user, clientId) => {
  const rows = await list(user, { clientId });
  const waiting = rows.flatMap((m) => m.invoices.filter((i) => i.status === 'sent').map((i) => ({ ...i, matterTitle: m.title, matterId: m.id }))).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (!waiting.length) throw fail(409, 'Нет счетов, которые ждут оплаты');
  if ((await toldRecently([clientId], 'invoice', user.id, 24)).size) throw fail(429, 'Сегодня уже напоминали. Повторить можно через сутки');
  const sum = waiting.reduce((acc, i) => acc + i.amount, 0);
  await createNotification(clientId, 'invoice', `Юрист напоминает об оплате: ${spaced(sum)} сум`, waiting.length > 1 ? `Счетов: ${waiting.length}, первый по делу «${waiting[0].matterTitle}»` : waiting[0].matterTitle,
    { invoiceId: waiting[0].id, matterId: waiting[0].matterId, by: user.id, pay: waiting[0].amount });
  return { amount: sum, invoices: waiting.length };
};

/**
 * Все клиенты юриста, у каждого одна строка «что горит»: ближайший срок, долг по счетам, спор, листы в ожидании.
 * Сначала те, где нужно действие; спокойные — по давности последней работы.
 */
const clientsOverview = async (user) => {
  const { SheetRequest } = require('../models');
  const [rows, meetings, sheets] = await Promise.all([
    list(user),
    Consultation.findAll({ where: { lawyerId: user.id, status: ['accepted', 'in_progress', 'completed'] }, attributes: ['clientId', 'createdAt'], include: [people[1]], order: [['createdAt', 'DESC']], limit: 500 }),
    SheetRequest.findAll({ where: { lawyerId: user.id, status: 'sent' }, attributes: ['clientId', 'createdAt'], order: [['createdAt', 'ASC']] }),
  ]);
  const shared = new Map(rows.filter((m) => m.status === 'active' && m.caseShared && m.caseId).map((m) => [m.caseId, m.client.id]));
  const due = await CaseDeadline.findAll({ where: { clientCaseId: [...shared.keys()], status: 'pending' }, attributes: ['title', 'dueAt', 'clientCaseId'], order: [['dueAt', 'ASC']], limit: 500 });
  const byClient = new Map();
  const of = (person, at) => {
    if (!byClient.has(person.id)) byClient.set(person.id, { id: person.id, name: person.name, active: 0, unbilled: 0, owed: 0, waiting: 0, payReminded: false, disputed: false, deadline: null, sheets: 0, sheetSince: null, lastAt: at });
    const c = byClient.get(person.id);
    if (new Date(at) > new Date(c.lastAt)) c.lastAt = at;
    return c;
  };
  for (const m of rows) {
    const c = of(m.client, m.createdAt);
    if (m.status === 'active') c.active += 1;
    c.unbilled += Math.round((m.unbilledMinutes * m.rate) / 60);
    for (const i of m.invoices.filter((x) => OPEN_INVOICE.includes(x.status))) { c.owed += i.amount; if (i.status === 'sent') c.waiting += i.amount; c.disputed = c.disputed || i.status === 'disputed'; }
  }
  for (const c of meetings) if (c.client) of(c.client, c.createdAt);
  for (const s of sheets) { const c = byClient.get(s.clientId); if (c) { c.sheets += 1; c.sheetSince = c.sheetSince || s.createdAt; } }
  for (const d of due) { const c = byClient.get(shared.get(d.clientCaseId)); if (c && !c.deadline) c.deadline = { title: d.title, dueAt: d.dueAt }; }
  for (const id of await toldRecently([...byClient.keys()], 'invoice', user.id, 24)) byClient.get(id).payReminded = true;
  // когда клиенту последний раз уходил отчёт (вручную или 1-го числа)
  const { Notification } = require('../models');
  const sentRows = byClient.size ? await Notification.findAll({ where: { userId: [...byClient.keys()], type: 'client_report', metadata: { by: user.id } }, attributes: ['userId', [sequelize.fn('MAX', sequelize.col('created_at')), 'at']], group: ['userId'], raw: true }) : [];
  for (const c of byClient.values()) c.reportSentAt = null;
  for (const s of sentRows) byClient.get(s.userId).reportSentAt = s.at;
  const week = Date.now() + 7 * 864e5;
  const heat = (c) => (c.disputed ? 4 : 0) + (c.deadline && new Date(c.deadline.dueAt) < week ? 3 : 0) + (c.owed ? 2 : 0) + (c.sheets ? 1 : 0);
  return [...byClient.values()].sort((a, b) => heat(b) - heat(a) || new Date(b.lastAt) - new Date(a.lastAt));
};

// Практика юриста в цифрах для графиков: время по дням, долг по возрасту, клиенты, деньги по неделям.
// Считает код по тем же делам, что видит юрист; дни и недели — по Ташкенту (UTC+5, без перевода часов).
const TZ_SHIFT = 5 * 3600000;
const dayKey = (at) => new Date(new Date(at).getTime() + TZ_SHIFT).toISOString().slice(0, 10);
const weekKey = (at) => { const t = new Date(at).getTime(); return dayKey(t - ((new Date(t + TZ_SHIFT).getUTCDay() + 6) % 7) * 864e5); };
const practiceOf = (rows, days, now = Date.now()) => {
  const span = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  const byDay = new Map(), byWeek = new Map(), byClient = new Map();
  for (let i = span - 1; i >= 0; i -= 1) byDay.set(dayKey(now - i * 864e5), { date: dayKey(now - i * 864e5), billed: 0, off: 0 });
  for (let i = 7; i >= 0; i -= 1) byWeek.set(weekKey(now - i * 7 * 864e5), { week: weekKey(now - i * 7 * 864e5), issued: 0, paid: 0 });
  const aging = [{ key: 'week', upTo: 7 }, { key: 'month', upTo: 30 }, { key: 'older', upTo: Infinity }].map((b) => ({ ...b, sum: 0, count: 0 }));
  for (const m of rows) {
    if (!byClient.has(m.client.id)) byClient.set(m.client.id, { id: m.client.id, name: m.client.name, minutes: 0, billed: 0, paid: 0 });
    const c = byClient.get(m.client.id);
    for (const e of m.entries) {
      c.minutes += e.minutes;
      const d = byDay.get(dayKey(e.startedAt));
      if (d) d[e.offReport ? 'off' : 'billed'] += e.minutes;
    }
    for (const i of m.invoices.filter((x) => x.status !== 'cancelled')) {
      c.billed += i.amount;
      const issued = byWeek.get(weekKey(i.createdAt));
      if (issued) issued.issued += i.amount;
      if (i.status === 'paid') {
        c.paid += i.amount;
        const paid = byWeek.get(weekKey(i.paidAt || i.createdAt));
        if (paid) paid.paid += i.amount;
      } else {
        const bucket = aging.find((b) => (now - new Date(i.createdAt)) / 864e5 <= b.upTo);
        bucket.sum += i.amount; bucket.count += 1;
      }
    }
  }
  return {
    span, days: [...byDay.values()], weeks: [...byWeek.values()],
    aging: aging.map(({ key, sum, count }) => ({ key, sum, count })),
    clients: [...byClient.values()].filter((c) => c.minutes || c.billed).sort((a, b) => b.billed - a.billed || b.minutes - a.minutes).slice(0, 5),
  };
};
const practice = async (user, days) => practiceOf(await list(user), days);

const REMIND_BEFORE = [4320, 1440]; // за три дня и за день, как у срока из калькулятора
const addDeadline = async (user, id, body) => {
  const title = text(body.title, 200);
  const dueAt = new Date(body.dueAt);
  if (!title) throw fail(400, 'Назовите срок');
  if (typeof body.dueAt !== 'string' || !/(Z|[+-]\d{2}:?\d{2})$/i.test(body.dueAt) || Number.isNaN(dueAt.getTime())) throw fail(400, 'Укажите дату срока');
  if (dueAt < new Date()) throw fail(400, 'Срок уже прошёл');
  const matter = await sharedMatter(user, id);
  const deadline = await sequelize.transaction(async (transaction) => {
    const created = await CaseDeadline.create({ clientCaseId: matter.clientCaseId, title, dueAt, source: 'lawyer', priority: 'high' }, { transaction });
    for (const intervalMinutes of REMIND_BEFORE) {
      const remindAt = new Date(dueAt.getTime() - intervalMinutes * 60000);
      if (remindAt < new Date()) continue;
      await DeadlineReminder.create({
        deadlineId: created.id, channel: 'in_app', intervalMinutes, remindAt, nextAttemptAt: remindAt, idempotencyKey: `${created.id}:in_app:${remindAt.toISOString()}`,
      }, { transaction });
    }
    await CaseAuditEvent.create({ clientCaseId: matter.clientCaseId, actorUserId: user.id, eventType: 'deadline_created', metadata: { deadlineId: created.id, source: 'lawyer', matterId: matter.id } }, { transaction });
    return created;
  });
  await tell(matter.clientId, 'case_deadline', 'Юрист поставил срок по вашему делу', matter, `${title}: до ${dueAt.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' })}`);
  return { id: deadline.id };
};

/** Юрист снимает только срок, который поставил сам; сроки клиента не трогает. */
const removeDeadline = async (user, id, deadlineId) => {
  const matter = await sharedMatter(user, id);
  const deadline = await CaseDeadline.findOne({ where: { id: deadlineId, clientCaseId: matter.clientCaseId, source: 'lawyer', status: 'pending' } });
  if (!deadline) throw fail(404, 'Срок не найден');
  await sequelize.transaction(async (transaction) => {
    await deadline.update({ status: 'cancelled' }, { transaction });
    await DeadlineReminder.update({ state: 'cancelled', leaseOwner: null, leaseExpiresAt: null }, { where: { deadlineId: deadline.id, state: { [Op.ne]: 'sent' } }, transaction });
    await CaseAuditEvent.create({ clientCaseId: matter.clientCaseId, actorUserId: user.id, eventType: 'deadline_deleted', metadata: { deadlineId: deadline.id, matterId: matter.id } }, { transaction });
  });
};

// О 80 % потолка обе стороны узнают один раз: когда запись времени пересекла черту
const nearLimit = async (matter, minutes, transaction) => {
  const total = await TimeEntry.sum('minutes', { where: { matterId: matter.id }, transaction }) || 0; // потолок в часах: платная консультация тоже их тратит // уже с новой записью
  const line = matter.hoursTo * 48; // 80 % от часов, в минутах
  return total >= line && total - minutes < line ? { matter, total } : null;
};
const warnNear = async (hit) => {
  if (!hit) return;
  const { matter, total } = hit;
  const note = `${matter.title}: отработано ${Math.floor(total / 60)} ч ${total % 60} мин из ${matter.hoursTo} ч`;
  await tell(matter.clientId, 'matter_limit', 'Часы по делу подходят к потолку', matter, `${note}. Сверх потолка юрист работает только с вашего согласия.`);
  await tell(matter.lawyerId, 'matter_limit', 'Часы по делу подходят к потолку', matter, `${note}. Если не хватит, попросите клиента поднять потолок заранее.`);
};

// Пока юрист говорит по видео, таймер стоит: иначе одни и те же минуты легли бы и в таймер, и в запись звонка
const LIVE_HOURS = 4; // звонок, конца которого сервер не увидел (перезапуск), дольше не держит таймер
const liveCall = (lawyerId, transaction) => Consultation.findOne({ where: { lawyerId, callLiveAt: { [Op.gt]: new Date(Date.now() - LIVE_HOURS * 3600000) } }, attributes: ['id'], transaction });
const notDuringCall = async (lawyerId, transaction) => {
  if (await liveCall(lawyerId, transaction)) throw fail(409, 'Идёт видеозвонок: его время записывается само. Таймер можно продолжить после звонка.', 'CALL_LIVE');
};

const start = (user, id) => change(user, id, 'lawyer', ['active'], async (matter, transaction) => {
  await notDuringCall(user.id, transaction);
  const running = await TimeEntry.findOne({ where: { lawyerId: user.id, minutes: null }, include: [{ model: Matter, as: 'matter', attributes: ['title'] }], transaction });
  if (running) throw fail(409, `Таймер уже идёт: «${running.matter.title}». Сначала остановите его.`, 'TIMER_RUNNING');
  await TimeEntry.create({ matterId: matter.id, lawyerId: user.id, startedAt: new Date() }, { transaction });
});

// at — с какого момента человека не было: настольный таймер замечает это через пять минут и просит не считать их.
const pause = (user, id, on, at) => change(user, id, 'lawyer', ['active'], async (matter, transaction) => {
  const entry = await TimeEntry.findOne({ where: { matterId: matter.id, minutes: null }, transaction });
  if (!entry) throw fail(409, 'Таймер уже остановлен');
  if (Boolean(entry.pausedAt) === on) return; // повторное нажатие ничего не меняет
  if (!on) await notDuringCall(user.id, transaction);
  // Не раньше начала уже засчитанной работы и не в будущем: паузой нельзя ни приписать время, ни увести счёт в минус
  const since = Math.min(Date.now(), Math.max(new Date(at || Date.now()).getTime() || Date.now(), +entry.startedAt + entry.pausedSeconds * 1000));
  await entry.update(on ? { pausedAt: new Date(since) } : { pausedAt: null, pausedSeconds: entry.pausedSeconds + Math.round((Date.now() - entry.pausedAt) / 1000) }, { transaction });
});

const stop = async (user, id, body) => warnNear(await change(user, id, 'lawyer', ['active'], async (matter, transaction) => {
  const entry = await TimeEntry.findOne({ where: { matterId: matter.id, minutes: null }, transaction });
  if (!entry) throw fail(409, 'Таймер уже остановлен');
  // Забытый таймер можно только укоротить: приписать время сверх прошедшего нельзя
  const minutes = body.minutes === undefined ? elapsed(entry) : int(body.minutes, 1, elapsed(entry), 'Нельзя записать больше времени, чем прошло на таймере');
  await entry.update({ minutes, note: noteOf(body.note) }, { transaction });
  return nearLimit(matter, minutes, transaction);
}));

const addEntry = async (user, id, body) => warnNear(await change(user, id, 'lawyer', ['active'], async (matter, transaction) => {
  const startedAt = new Date(body.startedAt);
  if (Number.isNaN(startedAt.getTime()) || startedAt > new Date()) throw fail(400, 'Укажите прошедшую дату работы');
  if (startedAt < matter.acceptedAt && startedAt.toDateString() !== matter.acceptedAt.toDateString()) throw fail(400, 'Нельзя записать время раньше, чем клиент согласился');
  const minutes = int(body.minutes, 1, MAX_ENTRY_MINUTES, 'Укажите время от 1 минуты до 12 часов');
  await TimeEntry.create({ matterId: matter.id, lawyerId: user.id, startedAt, minutes, note: noteOf(body.note), manual: true }, { transaction });
  return nearLimit(matter, minutes, transaction);
}));

const removeEntry = (user, id, entryId) => change(user, id, 'lawyer', ['active', 'closed'], async (matter, transaction) => {
  const removed = await TimeEntry.destroy({ where: { id: entryId, matterId: matter.id, invoiceId: null }, transaction });
  if (!removed) throw fail(409, 'Эта работа уже в счёте. Отмените счёт, чтобы изменить её.');
});

/** Запись можно не включать в отчёт клиенту; в деле и в счёте она остаётся как была. */
const OFF_REASONS = ['internal', 'gift', 'other'];
const reportEntry = async (user, id, entryId, off, reason) => {
  const matter = await Matter.findOne({ where: { id, lawyerId: user.id }, attributes: ['id'] });
  const offReason = off === true && OFF_REASONS.includes(reason) ? reason : null;
  const [changed] = matter ? await TimeEntry.update({ offReport: off === true, offReason }, { where: { id: entryId, matterId: id } }) : [0];
  if (!changed) throw fail(404, 'Запись не найдена');
  return { offReport: off === true, offReason };
};

const askLimit = async (user, id, body) => {
  const matter = await change(user, id, 'lawyer', ['active'], (m, transaction) => m.update({
    requestedHoursTo: int(body.hoursTo, m.hoursTo + 1, MAX_HOURS, 'Новый потолок должен быть больше нынешнего'),
    limitReason: text(body.reason, 500) || (() => { throw fail(400, 'Объясните клиенту, почему нужно больше часов'); })(),
  }, { transaction }));
  await tell(matter.clientId, 'matter_limit', 'Юрист просит больше часов', matter, `${matter.requestedHoursTo} ч вместо ${matter.hoursTo}: ${matter.limitReason}`);
};

const answerLimit = async (user, id, accept) => {
  const matter = await change(user, id, 'client', ['active'], (m, transaction) => {
    if (!m.requestedHoursTo) throw fail(409, 'Запроса уже нет. Обновите страницу.');
    return m.update({ hoursTo: accept ? m.requestedHoursTo : m.hoursTo, requestedHoursTo: null, limitReason: null }, { transaction });
  });
  await tell(matter.lawyerId, 'matter_answer', accept ? `Клиент согласился: до ${matter.hoursTo} ч` : 'Клиент не согласился на больше часов', matter);
};

const bill = async (user, id) => {
  const { matter, invoice } = await change(user, id, 'lawyer', ['active', 'closed'], async (m, transaction) => {
    const entries = await TimeEntry.findAll({ where: { matterId: m.id, invoiceId: null, paidApart: false, minutes: { [Op.ne]: null } }, order: [['startedAt', 'ASC']], transaction });
    if (!entries.length) throw fail(409, 'Нет новых часов для счёта');
    const minutes = entries.reduce((sum, e) => sum + e.minutes, 0);
    const before = await Invoice.sum('minutes', { where: { matterId: m.id, status: { [Op.ne]: 'cancelled' } }, transaction }) || 0;
    const apart = await TimeEntry.sum('minutes', { where: { matterId: m.id, paidApart: true }, transaction }) || 0; // в счёт не идут, но часы потолка заняли
    if (before + minutes + apart > m.hoursTo * 60) {
      throw fail(409, `Часов больше, чем согласовал клиент (${m.hoursTo} ч). Попросите поднять потолок или уберите лишнее.`, 'OVER_LIMIT');
    }
    const lines = entries.map((e) => ({ date: e.startedAt, note: e.note, minutes: e.minutes, manual: e.manual, amount: Math.round((e.minutes * m.rate) / 60) }));
    const created = await Invoice.create({
      matterId: m.id, minutes, rate: m.rate, lines, amount: lines.reduce((sum, l) => sum + l.amount, 0),
    }, { transaction });
    await TimeEntry.update({ invoiceId: created.id }, { where: { id: entries.map((e) => e.id) }, transaction });
    return { matter: m, invoice: created };
  });
  await createNotification(matter.clientId, 'invoice', `Счёт № ${invoice.id} на ${spaced(invoice.amount)} сум`, matter.title, { invoiceId: invoice.id, matterId: matter.id, pay: invoice.amount });
  return invoice.id;
};

/** Закончить может любая сторона. Идущий таймер останавливается, записанные часы ещё можно выставить. */
const close = async (user, id) => {
  const matter = await change(user, id, null, ['offered', 'active'], async (m, transaction) => {
    if (m.status === 'offered') return m.update({ status: 'declined' }, { transaction });
    const entry = await TimeEntry.findOne({ where: { matterId: m.id, minutes: null }, transaction });
    if (entry) await entry.update({ minutes: Math.min(elapsed(entry), MAX_ENTRY_MINUTES), note: entry.note || 'Работа до закрытия дела' }, { transaction });
    await closeThread(m, transaction);
    return m.update({ status: 'closed', closedAt: new Date(), requestedHoursTo: null, limitReason: null }, { transaction });
  });
  const other = user.id === matter.lawyerId ? matter.clientId : matter.lawyerId;
  await tell(other, 'matter_answer', matter.status === 'closed' ? 'Работа по делу закончена' : 'Предложение отозвано', matter);
};

// ─── Счета ──────────────────────────────────────────────────

const getInvoice = async (user, id) => {
  const invoice = await Invoice.findByPk(id, { include: [{ model: Matter, as: 'matter', include: people }] });
  if (!invoice || ![invoice.matter.lawyerId, invoice.matter.clientId].includes(user.id)) throw fail(404, 'Счёт не найден');
  const { matter } = invoice;
  return { ...invoiceView(invoice), title: matter.title, caseId: matter.clientCaseId, lawyer: matter.lawyer, client: matter.client };
};

const changeInvoice = (user, id, role, work) => sequelize.transaction(async (transaction) => {
  const invoice = await Invoice.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  const matter = invoice && await Matter.findOne({ where: { id: invoice.matterId, [sideOf(user)]: user.id }, transaction });
  if (!matter || user.role !== role) throw fail(404, 'Счёт не найден');
  if (!OPEN_INVOICE.includes(invoice.status)) throw fail(409, invoice.status === 'paid' ? 'Счёт уже оплачен' : 'Счёт отменён');
  return work(invoice, matter, transaction);
});

const dispute = async (user, id, reason) => {
  const why = text(reason, 1000);
  if (why.length < 5) throw fail(400, 'Напишите, с чем вы не согласны');
  const matter = await changeInvoice(user, id, 'client', async (invoice, m, transaction) => {
    await invoice.update({ status: 'disputed', disputeReason: why }, { transaction });
    return m;
  });
  await createNotification(matter.lawyerId, 'invoice', `Клиент не согласен со счётом № ${id}`, why, { invoiceId: Number(id), matterId: matter.id });
};

/** Отмена возвращает часы в дело: их можно исправить и выставить заново. */
// Click не всегда сообщает, что человек закрыл страницу оплаты: через час начатая оплата считается брошенной.
// Опоздавший Complete получит отказ (платёж уже failed), и Click вернёт деньги
const PAYING_MS = 60 * 60000;
const paysNow = (p) => Boolean(p?.transactionId) && !(p.provider === 'click' && Date.now() - (p.providerResponse?.createTime || 0) > PAYING_MS);
const cancelInvoice = async (user, id) => {
  const matter = await changeInvoice(user, id, 'lawyer', async (invoice, m, transaction) => {
    const paying = await Payment.findOne({ where: { invoiceId: invoice.id, status: 'pending' }, transaction, lock: transaction.LOCK.UPDATE });
    if (paysNow(paying)) throw fail(409, 'Клиент сейчас оплачивает этот счёт');
    if (paying) await paying.update({ status: 'failed' }, { transaction });
    await invoice.update({ status: 'cancelled' }, { transaction });
    await TimeEntry.update({ invoiceId: null }, { where: { invoiceId: invoice.id }, transaction });
    return m;
  });
  await createNotification(matter.clientId, 'invoice', `Счёт № ${id} отменён`, matter.title, { invoiceId: Number(id), matterId: matter.id });
};

/** Платёж по счёту: незавершённый переиспользуем, чтобы не плодить дубли. */
const openPayment = (user, id) => changeInvoice(user, id, 'client', async (invoice, matter, transaction) => {
  const pending = await Payment.findOne({ where: { invoiceId: invoice.id, status: 'pending' }, transaction });
  if (pending) return pending.transactionId ? pending : pending.update({ provider: paymentProvider() }, { transaction }); // начатую оплату не переносим в другую систему
  return Payment.create({ invoiceId: invoice.id, userId: user.id, amount: invoice.amount, currency: 'UZS', provider: paymentProvider(), status: 'pending' }, { transaction });
});

/**
 * Провести платёж по счёту. Работа уже сделана, поэтому деньги идут сразу на баланс юриста, без эскроу.
 * Возвращает { error: true }, если проводить нельзя; повторный вызов ничего не начисляет.
 */
const settlePayment = async (paymentId, performTime = Date.now()) => {
  const { invoiceId } = await Payment.findByPk(paymentId, { attributes: ['invoiceId'] });
  const result = await sequelize.transaction(async (transaction) => {
    const invoice = await Invoice.findByPk(invoiceId, { transaction, lock: transaction.LOCK.UPDATE });
    const payment = await Payment.findByPk(paymentId, { transaction, lock: transaction.LOCK.UPDATE });
    if (payment.status === 'paid') return { payment, performed: false };
    if (payment.status !== 'pending' || !OPEN_INVOICE.includes(invoice.status)) return { error: true };
    const matter = await Matter.findByPk(invoice.matterId, { transaction });
    const profile = await LawyerProfile.findOne({ where: { userId: matter.lawyerId }, transaction, lock: transaction.LOCK.UPDATE });
    if (!profile) return { error: true };
    await payment.update({ status: 'paid', escrowReleased: true, providerResponse: { ...payment.providerResponse, performTime } }, { transaction });
    await invoice.update({ status: 'paid', paidAt: new Date(performTime) }, { transaction });
    await profile.increment('balance', { by: Number(payment.amount), transaction });
    await FinancialEvent.create({
      paymentId: payment.id, actorUserId: matter.clientId, source: payment.provider, type: 'invoice_paid', amount: payment.amount,
      idempotencyKey: `invoice_paid:${payment.id}`, metadata: { invoiceId: invoice.id, matterId: matter.id },
    }, { transaction });
    return { payment, performed: true, matter, invoice };
  });
  if (result.performed) {
    // У оплаченного счёта кнопка «Оплатить» в старых уведомлениях больше не нужна
    await require('../models').Notification.update({ metadata: sequelize.literal("metadata - 'pay'") }, { where: { type: 'invoice', metadata: { invoiceId: result.invoice.id } } });
    await createNotification(result.matter.lawyerId, 'invoice', `Счёт № ${result.invoice.id} оплачен`, `${spaced(result.invoice.amount)} сум на балансе`, { invoiceId: result.invoice.id, matterId: result.matter.id });
  }
  return result;
};

// Дело звонка: по карточке дела консультации, иначе единственное активное дело этой пары; несколько — не угадываем
const matterOfCall = async ({ lawyerId, clientId, clientCaseId }, transaction) => {
  const pair = { lawyerId, clientId, status: 'active' };
  const byCase = clientCaseId ? await Matter.findAll({ where: { ...pair, clientCaseId }, limit: 2, transaction }) : [];
  const found = byCase.length ? byCase : await Matter.findAll({ where: pair, limit: 2, transaction });
  return found.length === 1 ? found[0] : null;
};

/** Оба собеседника на связи: идущий таймер юриста встаёт с этой минуты, по какому бы клиенту он ни шёл. */
const callStarted = async (consultationId, at = new Date()) => {
  const lawyerId = await sequelize.transaction(async (transaction) => {
    const c = await Consultation.findByPk(consultationId, { attributes: ['id', 'lawyerId', 'callLiveAt'], transaction, lock: transaction.LOCK.UPDATE });
    if (!c || (c.callLiveAt && Date.now() - c.callLiveAt < LIVE_HOURS * 3600000)) return null; // второй конец сообщил о том же разговоре; давний — конца не дождались, начинаем заново
    await c.update({ callLiveAt: at }, { transaction });
    await TimeEntry.update({ pausedAt: at }, { where: { lawyerId: c.lawyerId, minutes: null, pausedAt: null }, transaction });
    return c.lawyerId;
  });
  if (lawyerId) emitToUser(lawyerId, 'call-live', { consultationId });
};

/** Разговор кончился: его минуты — своя запись в деле клиента; юристу — что записано и продолжить ли таймер. */
const callEnded = async (consultationId, at = new Date()) => {
  const done = await sequelize.transaction(async (transaction) => {
    const c = await Consultation.findByPk(consultationId, { attributes: ['id', 'lawyerId', 'clientId', 'clientCaseId', 'callLiveAt', 'price', 'isFree'], transaction, lock: transaction.LOCK.UPDATE });
    if (!c?.callLiveAt) return null; // уже записан: о конце сообщили оба
    const startedAt = c.callLiveAt;
    await c.update({ callLiveAt: null }, { transaction });
    const minutes = Math.max(1, Math.ceil((at - startedAt) / 60000));
    const stale = at - startedAt > LIVE_HOURS * 3600000; // конца не видели: сколько длился разговор, не знаем — не пишем
    // Платная консультация оплачена отдельно: в часах дела она есть, в счёт не идёт — иначе клиент заплатит дважды
    const paid = !c.isFree && c.price > 0;
    const matter = stale ? null : await matterOfCall(c, transaction);
    if (matter) await TimeEntry.create({ matterId: matter.id, lawyerId: c.lawyerId, consultationId, startedAt, minutes, note: 'Видеоконсультация', paidApart: paid }, { transaction });
    const resume = await TimeEntry.findOne({ where: { lawyerId: c.lawyerId, minutes: null, pausedAt: { [Op.gte]: startedAt } }, include: [{ model: Matter, as: 'matter', attributes: ['id', 'title'] }], transaction });
    return { c, minutes, paid, matter, resume: resume && { matterId: resume.matter.id, title: resume.matter.title }, hit: matter && await nearLimit(matter, minutes, transaction) };
  });
  if (!done) return null;
  const { c, minutes, paid, matter, resume, hit } = done;
  const client = await User.findByPk(c.clientId, { attributes: ['name'] });
  // имя после двоеточия: так оно не склоняется
  const title = matter ? `Звонок ${minutes} мин записан в дело клиента: ${client?.name || 'без имени'}` : `Звонок ${minutes} мин`;
  const why = matter && paid ? `Дело «${matter.title}». В часах, в счёт не входит: консультация оплачена отдельно.`
    : paid ? 'Консультация оплачена отдельно.'
    : matter ? `Дело «${matter.title}». Видеоконсультация учтена один раз.`
      : 'В часы не записан: у клиента нет активного дела или их несколько. Добавьте время вручную в нужное дело.';
  const ask = resume ? ` Продолжить таймер по «${resume.title}»?` : '';
  // в metadata — всё для своего текста на языке программы и сайта и для кнопки «Продолжить»
  await createNotification(c.lawyerId, 'call_time', title, why + ask, { consultationId, matterId: matter?.id || null, matterTitle: matter?.title || null, client: client?.name || '', paid, minutes, resume });
  await warnNear(hit);
  return done;
};

module.exports = {
  callStarted, callEnded, LIVE_HOURS,
  OPEN_INVOICE, OUTCOMES, STAGES, addDeadline, answerOutcome, conflicts, sameScript, publicOutcomes, setOutcome, addEntry, answer, answerLimit, askLimit, bill, cancelInvoice, autoPreview, clientReport, clients, clientsOverview, planCant, planSeen, remindPayment, reportEntry, reportFile, sendReport, close, dispute, getInvoice, list, offer, openPayment, removeEntry,
  termsOf, openThread, settlePayment, deadlines, removeDeadline, setStage, share, nudgeCase, askLead, practice, practiceOf, sharedCase, aiBrief, saveBoard, caseWords, askBoard, ownBoard, saveOwnBoard, askOwnBoard, ownBoardPdf, importClientBoard, sharedDocument, start, pause, stop,
};

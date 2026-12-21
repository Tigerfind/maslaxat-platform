const { Op, fn, col, literal } = require('sequelize');
const { ClientCase, Consultation, Document, CaseDeadline, Message, User } = require('../models');
const matters = require('./matterService');
const invites = require('./inviteService');

const TALK = ['accepted', 'in_progress', 'completed']; // в этих статусах есть переписка
const AHEAD = ['payment_pending', 'pending', 'accepted', 'in_progress'];
const SHOWN = 20;

const unreadBy = async (userId, consultationIds) => new Map((consultationIds.length ? await Message.findAll({
  where: { consultationId: consultationIds, senderId: { [Op.ne]: userId }, isRead: false },
  attributes: ['consultationId', [fn('COUNT', col('id')), 'n']], group: ['consultationId'], raw: true,
}) : []).map((r) => [r.consultationId, Number(r.n)]));

const fresh = (c) => c.status !== 'payment_pending' || !c.paymentExpiresAt || c.paymentExpiresAt > new Date();
// Прошедшая встреча без отметки не должна висеть в меню вечно: сутки после назначенного времени
const current = (c) => c.freeSource !== 'matter' && AHEAD.includes(c.status) && fresh(c) && !c.lawyerEndedAt
  && (c.scheduledStartAt ? c.scheduledStartAt > new Date(Date.now() - 86400000) : c.createdAt > new Date(Date.now() - 30 * 86400000));
const meetingOf = (list) => {
  const next = list.filter(current).sort((a, b) => (a.scheduledStartAt || a.createdAt) - (b.scheduledStartAt || b.createdAt))[0];
  return next ? { id: next.id, status: next.status, type: next.type, startAt: next.scheduledStartAt } : null;
};
// Разговор, куда вести: где есть непрочитанное, иначе последний принятый
const chatOf = (list, unread) => {
  const last = list.filter((c) => TALK.includes(c.status)).sort((a, b) => Boolean(unread.get(b.id)) - Boolean(unread.get(a.id)) || b.createdAt - a.createdAt)[0];
  return last ? { id: last.id, unread: list.reduce((n, c) => n + (unread.get(c.id) || 0), 0) } : null;
};
const owedOf = (m) => m.invoices.filter((i) => i.status === 'sent').map(({ id, amount }) => ({ id, amount }))[0] || null;
const people = (as) => [{ model: User, as, attributes: ['id', 'name'] }];
const FIELDS = ['id', 'status', 'type', 'question', 'scheduledStartAt', 'paymentExpiresAt', 'lawyerEndedAt', 'freeSource', 'clientCaseId', 'clientId', 'lawyerId', 'createdAt'];

/** Меню клиента: дело — папка, внутри всё, что по нему есть. Записи без дела идут отдельными строками. */
const forClient = async (user) => {
  const where = { clientId: user.id, archivedAt: null };
  const [{ rows, count }, consultations, works] = await Promise.all([
    ClientCase.findAndCountAll({ where, attributes: ['id', 'title', 'conversationId', 'updatedAt',
      // листов на доске: звенья разбора elɘx + начерченное людьми; jsonb_typeof — у старых дел поля нет или оно не массив
      [literal(`(CASE WHEN jsonb_typeof("analysis"->'chain') = 'array' THEN jsonb_array_length("analysis"->'chain') ELSE 0 END) + (CASE WHEN jsonb_typeof("board"->'sheets') = 'array' THEN jsonb_array_length("board"->'sheets') ELSE 0 END)`), 'sheets']], order: [['updatedAt', 'DESC']], limit: SHOWN }),
    Consultation.findAll({ where: { ...where, status: [...new Set([...AHEAD, ...TALK])] }, attributes: FIELDS, include: people('lawyer'), order: [['createdAt', 'DESC']], limit: 200 }),
    matters.list(user),
  ]);
  const ids = rows.map((c) => c.id);
  const [docs, deadlines, unread] = await Promise.all([
    Document.findAll({ where: { clientCaseId: ids, userId: user.id, archivedAt: null }, attributes: ['clientCaseId', [fn('COUNT', col('id')), 'n']], group: ['clientCaseId'], raw: true }),
    CaseDeadline.findAll({ where: { clientCaseId: ids, status: 'pending' }, attributes: ['clientCaseId', 'title', 'dueAt'], order: [['dueAt', 'ASC']] }),
    unreadBy(user.id, consultations.map((c) => c.id)),
  ]);
  const docsBy = new Map(docs.map((d) => [d.clientCaseId, Number(d.n)]));
  const inCase = new Set(ids);
  return {
    total: count,
    cases: rows.map((item) => {
      const own = consultations.filter((c) => c.clientCaseId === item.id);
      const work = works.find((m) => m.caseId === item.id && m.status === 'active') || works.find((m) => m.caseId === item.id && m.status === 'offered');
      const due = deadlines.find((d) => d.clientCaseId === item.id);
      return {
        id: item.id, title: item.title, conversationId: item.conversationId, sheets: Number(item.get('sheets')) || 0,
        documents: docsBy.get(item.id) || 0, deadline: due ? { title: due.title, dueAt: due.dueAt } : null,
        lawyer: work?.lawyer?.name || own.find((c) => c.status !== 'payment_pending')?.lawyer?.name || null,
        work: work ? { id: work.id, status: work.status, minutes: work.minutes, hoursTo: work.hoursTo, owed: owedOf(work) } : null,
        meeting: meetingOf(own), chat: chatOf(own, unread),
      };
    }),
    // Предложение юриста или запись, которые ещё не легли ни в одно дело
    offers: works.filter((m) => m.status === 'offered' && !inCase.has(m.caseId)).map((m) => ({ id: m.id, title: m.title, lawyer: m.lawyer?.name })),
    meetings: consultations.filter((c) => !inCase.has(c.clientCaseId) && current(c)).map((c) => ({ ...meetingOf([c]), lawyer: c.lawyer?.name })),
  };
};

/** Меню юриста: клиенты, у каждого — его дела. Порядок тот же, что на странице клиентов: сначала где нужно действие. */
const forLawyer = async (user) => {
  const [overview, works, consultations, open] = await Promise.all([
    matters.clientsOverview(user), matters.list(user),
    Consultation.findAll({ where: { lawyerId: user.id, archivedAt: null, status: ['pending', ...TALK] }, attributes: FIELDS, include: people('client'), order: [['createdAt', 'DESC']], limit: 500 }),
    invites.list(user),
  ]);
  const unread = await unreadBy(user.id, consultations.map((c) => c.id));
  return {
    requests: consultations.filter((c) => c.status === 'pending' && current(c)).length,
    invites: open,
    total: overview.length,
    clients: overview.slice(0, SHOWN).map((c) => {
      const own = consultations.filter((x) => x.clientId === c.id);
      return {
        id: c.id, name: c.name, deadline: c.deadline, owed: c.owed, unbilled: c.unbilled,
        meeting: meetingOf(own.filter((x) => x.status !== 'pending')), chat: chatOf(own, unread),
        matters: works.filter((m) => m.client?.id === c.id && ['active', 'offered'].includes(m.status))
          .map((m) => ({ id: m.id, title: m.title, status: m.status, shared: m.caseShared && Boolean(m.caseId), minutes: m.minutes, hoursTo: m.hoursTo, running: Boolean(m.running) })),
      };
    }),
  };
};

module.exports = { menu: (user) => (user.role === 'lawyer' ? forLawyer(user) : forClient(user)) };

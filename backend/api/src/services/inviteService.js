const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, User, LawyerProfile, ClientCase, CaseAuditEvent, Matter, MatterInvite } = require('../models');
const { termsOf, openThread } = require('./matterService');
const { createNotification } = require('./notificationService');

const DAYS = 30;
const MAX_OPEN = 50; // ссылка живёт месяц; больше пятидесяти открытых — уже рассылка, а не свои клиенты
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const openWhere = () => ({ matterId: null, revokedAt: null, expiresAt: { [Op.gt]: new Date() } });
const view = ({ id, token, clientName, title, scope, rate, hoursFrom, hoursTo, expiresAt, createdAt }) => ({
  id, token, clientName, title, scope, rate, hoursFrom, hoursTo, expiresAt, createdAt,
});

const create = async (user, body) => {
  const clientName = String(body.clientName ?? '').trim().slice(0, 120);
  if (clientName.length < 2) throw fail(400, 'Напишите, как зовут клиента');
  const terms = termsOf(body);
  const profile = await LawyerProfile.findOne({ where: { userId: user.id }, attributes: ['verificationStatus'] });
  if (profile?.verificationStatus !== 'approved') throw fail(403, 'Приглашать клиентов можно после проверки профиля', 'NOT_VERIFIED');
  if (await MatterInvite.count({ where: { lawyerId: user.id, ...openWhere() } }) >= MAX_OPEN) throw fail(429, 'Слишком много неотвеченных приглашений. Отзовите старые');
  return view(await MatterInvite.create({
    ...terms, clientName, lawyerId: user.id, token: crypto.randomBytes(18).toString('base64url'), expiresAt: new Date(Date.now() + DAYS * 86400000),
  }));
};

const list = async (user) => (await MatterInvite.findAll({ where: { lawyerId: user.id, ...openWhere() }, order: [['createdAt', 'DESC']] })).map(view);

const revoke = async (user, id) => {
  const [count] = await MatterInvite.update({ revokedAt: new Date() }, { where: { id, lawyerId: user.id, matterId: null } });
  if (!count) throw fail(404, 'Приглашение не найдено');
};

const gone = () => fail(410, 'Ссылка больше не работает. Попросите у юриста новую', 'INVITE_CLOSED');

/** Открыта любому, у кого есть ссылка, поэтому имя клиента сюда не попадает. */
const preview = async (token) => {
  const invite = await MatterInvite.findOne({
    where: { token: String(token) },
    include: [{ model: User, as: 'lawyer', attributes: ['id', 'name', 'avatar', 'isActive'], include: [{ model: LawyerProfile, as: 'profile', attributes: ['specialization', 'experience', 'rating', 'reviewsCount', 'verificationStatus'] }] }],
  });
  if (!invite) throw fail(404, 'Приглашение не найдено');
  if (invite.matterId || invite.revokedAt || invite.expiresAt <= new Date() || !invite.lawyer?.isActive) throw gone();
  const { title, scope, rate, hoursFrom, hoursTo, expiresAt, lawyer } = invite;
  return {
    title, scope, rate, hoursFrom, hoursTo, expiresAt,
    lawyer: { id: lawyer.id, name: lawyer.name, avatar: lawyer.avatar, specialization: lawyer.profile?.specialization, experience: lawyer.profile?.experience, rating: lawyer.profile?.rating, reviewsCount: lawyer.profile?.reviewsCount, verified: lawyer.profile?.verificationStatus === 'approved' },
  };
};

/** Клиент соглашается один раз; дело либо новое, либо то, которое у него уже есть (caseId). */
const accept = async (user, token, caseId) => {
  const matter = await sequelize.transaction(async (transaction) => {
    const invite = await MatterInvite.findOne({ where: { token: String(token) }, transaction, lock: transaction.LOCK.UPDATE });
    if (!invite) throw fail(404, 'Приглашение не найдено');
    if (invite.matterId || invite.revokedAt || invite.expiresAt <= new Date()) throw gone();
    if (!await User.count({ where: { id: invite.lawyerId, isActive: true }, transaction })) throw gone();
    let clientCase = null;
    if (caseId) {
      clientCase = await ClientCase.findOne({ where: { id: caseId, clientId: user.id, archivedAt: null }, transaction });
      if (!clientCase) throw fail(404, 'Дело не найдено');
      if (await Matter.count({ where: { clientCaseId: caseId, status: 'active' }, transaction })) throw fail(409, 'Это дело уже ведёт юрист. Выберите другое или начните новое');
    } else {
      clientCase = await ClientCase.create({ clientId: user.id, title: invite.title, description: invite.scope || null, status: 'in_progress' }, { transaction });
      await CaseAuditEvent.create({ clientCaseId: clientCase.id, actorUserId: user.id, eventType: 'case_created', metadata: { status: 'in_progress' } }, { transaction });
    }
    const { lawyerId, title, scope, rate, hoursFrom, hoursTo } = invite;
    const created = await Matter.create({
      lawyerId, clientId: user.id, clientCaseId: clientCase.id, title, scope, rate, hoursFrom, hoursTo,
      category: clientCase.analysis?.category, status: 'active', acceptedAt: new Date(),
    }, { transaction });
    await openThread(created, transaction);
    await invite.update({ matterId: created.id }, { transaction });
    return created;
  });
  await createNotification(matter.lawyerId, 'matter_answer', `${user.name || 'Клиент'} принял ваше приглашение`, matter.title, { matterId: matter.id, caseId: matter.clientCaseId });
  return { matterId: matter.id, caseId: matter.clientCaseId };
};

module.exports = { create, list, revoke, preview, accept };

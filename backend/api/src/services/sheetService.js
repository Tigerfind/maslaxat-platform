const fs = require('fs');
const { Matter, SheetRequest, User } = require('../models');
const { createNotification } = require('./notificationService');
const { blanksOf, cleanValues, fillDocx, fillText, loadTemplate, storeDocx } = require('./docxTemplate');
const { toDocx } = require('./docx');

const fail = (status, message) => Object.assign(new Error(message), { status });
const name = { model: User, attributes: ['id', 'name'] };

/** Юрист отправляет клиенту активного дела лист своего шаблона: что знает, уже вписал, остальное заполнит клиент. */
const send = async (user, matterId, body) => {
  const matter = await Matter.findOne({ where: { id: matterId, lawyerId: user.id, status: 'active' } });
  if (!matter) throw fail(404, 'Дело не найдено');
  const template = await loadTemplate(user.id, body.templateId); // текст листа берём из файла, а не из запроса
  if (!template.blanks) throw fail(400, 'В шаблоне нет пустых мест: клиенту нечего заполнять');
  const sheet = await SheetRequest.create({
    matterId: matter.id, lawyerId: user.id, clientId: matter.clientId, templateId: template.document.id, title: template.title, body: template.body, values: cleanValues(body.values),
  });
  await createNotification(matter.clientId, 'sheet_request', 'Юрист просит заполнить документ', `${template.title}: впишите недостающее, юрист получит готовый файл`, { matterId: matter.id, sheetId: sheet.id });
  return { id: sheet.id };
};

/** Клиенту — листы, которые ждут его; юристу — все отправленные с состоянием. */
const list = async (user) => {
  const lawyer = user.role === 'lawyer';
  const rows = await SheetRequest.findAll({
    where: lawyer ? { lawyerId: user.id } : { clientId: user.id, status: 'sent' },
    include: [{ ...name, as: lawyer ? 'client' : 'lawyer' }], order: [['createdAt', 'DESC']], limit: 50,
  });
  return rows.map((s) => (lawyer
    ? { id: s.id, title: s.title, status: s.status, client: s.client?.name, documentId: s.lawyerDocumentId, createdAt: s.createdAt, filledAt: s.filledAt, remindedAt: s.remindedAt }
    : { id: s.id, title: s.title, body: s.body, values: s.values, lawyer: s.lawyer?.name, createdAt: s.createdAt }));
};

/** Клиент заполнил лист: файл в оформлении юриста уходит обоим. Второй раз тот же лист не отправить. */
const fill = async (user, id, body) => {
  const sheet = await SheetRequest.findOne({ where: { id, clientId: user.id } });
  if (!sheet) throw fail(404, 'Лист не найден');
  const values = { ...sheet.values, ...cleanValues(body.values) };
  if (blanksOf(sheet.body).some((hint) => !values[hint])) throw fail(400, 'Заполните все пустые места');
  const [taken] = await SheetRequest.update({ status: 'filled' }, { where: { id, status: 'sent' } });
  if (!taken) throw fail(409, 'Этот лист уже отправлен юристу');
  try {
    const { Document } = require('../models');
    const template = await Document.findOne({ where: { id: sheet.templateId, userId: sheet.lawyerId } });
    // Юрист мог убрать шаблон: тогда документ собирается из текста листа
    const file = template?.path && fs.existsSync(template.path) ? await fillDocx(await fs.promises.readFile(template.path), values) : await toDocx(fillText(sheet.body, values));
    const forLawyer = await storeDocx(sheet.lawyerId, `${sheet.title} — ${user.name || 'клиент'}`, file, 'От клиента');
    const forClient = await storeDocx(user.id, sheet.title, file, 'Другое');
    await sheet.update({ values, lawyerDocumentId: forLawyer.id, clientDocumentId: forClient.id, filledAt: new Date() });
    await createNotification(sheet.lawyerId, 'sheet_filled', 'Клиент заполнил документ', `${sheet.title}: файл лежит в шаблонах, в разделе отправленных`, { matterId: sheet.matterId, sheetId: sheet.id });
    return { id: forClient.id, name: forClient.name };
  } catch (err) {
    await SheetRequest.update({ status: 'sent' }, { where: { id } });
    throw err;
  }
};

/** Юрист напоминает сам, не дожидаясь трёх дней; не чаще раза в сутки, чтобы кнопкой нельзя было засыпать клиента. */
const remind = async (user, id) => {
  const sheet = await SheetRequest.findOne({ where: { id, lawyerId: user.id } });
  if (!sheet) throw fail(404, 'Лист не найден');
  if (sheet.status !== 'sent') throw fail(409, 'Клиент уже заполнил этот лист');
  const { Op } = require('sequelize');
  const now = new Date();
  const [taken] = await SheetRequest.update({ remindedAt: now }, { where: { id, status: 'sent', [Op.or]: [{ remindedAt: null }, { remindedAt: { [Op.lt]: new Date(now - 24 * 3600 * 1000) } }] } });
  if (!taken) throw fail(429, 'Сегодня клиенту уже напоминали');
  await createNotification(sheet.clientId, 'sheet_request', 'Юрист ждёт документ', `${user.name || 'Юрист'} напоминает: «${sheet.title}» — осталось вписать недостающее`, { matterId: sheet.matterId, sheetId: sheet.id, reminder: true });
  return { remindedAt: now };
};

module.exports = { fill, list, remind, send };

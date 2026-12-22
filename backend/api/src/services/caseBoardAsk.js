const legalAi = require('./legalAi');

/**
 * «Спросить по делу» рядом с доской: ответ только по разбору этого дела (цепочка, участники, начерченное),
 * со ссылками на листы, чтобы доска подсветила, о чём ответ.
 */
const fail = (status, message) => Object.assign(new Error(message), { status, statusCode: status });
const SCHEMA = { type: 'object', properties: { text: { type: 'string' }, refs: { type: 'array', items: { type: 'string' } } } };

const material = (analysis = {}, board = {}) => {
  const line = (e) => [
    `[${e.id}]`, e.date, e.title, e.text && `— ${e.text}`, e.amount && `сумма: ${e.amount}`,
    e.duty && `(обязанность: ${[e.duty.who, e.duty.to].filter(Boolean).join(' → ')}, срок ${e.duty.due || 'не назван'}, ${e.duty.state})`,
    e.proof === 'missing' ? '(документа нет)' : e.source?.name && `(источник: ${e.source.name}${e.source.page ? `, с. ${e.source.page}` : ''})`,
    e.quote && `«${e.quote}»`,
    e.from?.length && `вытекает из ${e.from.map((f) => `${f.id}${f.why ? ` (${f.why})` : ''}`).join(', ')}`,
  ].filter(Boolean).join(' ');
  const party = (p) => `[${p.id}] ${p.name}${p.role ? `, ${p.role}` : ''} (${p.side === 'ours' ? 'наша сторона' : p.side === 'theirs' ? 'противная сторона' : 'третьи лица'})${p.ties?.length ? `: ${p.ties.map((t) => `${t.label || 'связан с'} ${t.to}`).join('; ')}` : ''}`;
  const own = (board.sheets || []).map((s) => `[${s.id}] ${s.kind === 'person' || s.kind === 'company' ? `${s.title}${s.role ? `, ${s.role}` : ''}` : s.title}${s.text ? ` — ${s.text}` : ''} (начерчено вручную)`);
  const links = (board.links || []).map((l) => `${l.from} → ${l.to} (нить начерчена вручную)`);
  return [
    analysis.summary && `ВЫВОД РАЗБОРА: ${analysis.summary}`,
    analysis.chain?.length && `ЦЕПОЧКА ДЕЛА:\n${analysis.chain.map(line).join('\n')}`,
    analysis.parties?.length && `УЧАСТНИКИ:\n${analysis.parties.map(party).join('\n')}`,
    own.length && `НАЧЕРЧЕНО НА ДОСКЕ:\n${[...own, ...links].join('\n')}`,
    analysis.docs?.some((d) => d.facts?.length) && `В ДОКУМЕНТАХ:\n${analysis.docs.filter((d) => d.facts?.length).map((d) => `${d.name}: ${d.facts.join('; ')}`).join('\n')}`,
    analysis.risks?.length && `РИСКИ:\n${analysis.risks.map((r) => `- ${r.title}: ${r.why}`).join('\n')}`,
    analysis.missing?.length && `НЕ ХВАТАЕТ: ${analysis.missing.join('; ')}`,
  ].filter(Boolean).join('\n\n');
};

const ask = async (item, body) => {
  const question = typeof body?.question === 'string' ? body.question.trim().slice(0, 1000) : '';
  if (!question) throw fail(400, 'Напишите вопрос');
  const analysis = item.analysis || {};
  if (!analysis.chain?.length && !item.board?.sheets?.length) throw fail(409, 'Сначала разберите дело или положите листы на доску: спрашивать пока не по чему');
  const history = (Array.isArray(body.history) ? body.history : []).slice(-6)
    .filter((m) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  const { text, refs } = await legalAi.json({
    system: `Ты помогаешь юристу и клиенту разобраться в деле. Отвечай только по материалам ниже, ничего не придумывай: имён, сумм, дат и документов, которых там нет. Если ответа в материалах нет, так и скажи и подскажи, какой документ нужен. Отвечай коротко, 2–5 предложений, на языке вопроса.
text — ответ. refs — id листов из материалов ([e1], [p2], [u…]), о которых ответ, самый важный первым, не больше шести, без скобок.

${material(analysis, item.board)}`,
    messages: [...history, { role: 'user', content: question }],
    schema: SCHEMA,
    maxTokens: 700,
  });
  const known = new Set([...(analysis.chain || []), ...(analysis.parties || []), ...(item.board?.sheets || [])].map((x) => x.id));
  return { text: String(text || '').trim(), refs: [...new Set((refs || []).map((r) => String(r).replace(/[[\]\s]/g, '')))].filter((r) => known.has(r)).slice(0, 6) };
};

module.exports = { ask, material };

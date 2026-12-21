// PDF профиля LinkedIn («Ещё → Сохранить в PDF») → черновик анкеты юриста.
// Ничего не сохраняет: юрист видит заполненные поля и сохраняет сам.
const logger = require('../config/logger');

const SPECS = ['Гражданское право', 'Семейное право', 'Уголовное право', 'Корпоративное право', 'Коммерческое право', 'Трудовое право',
  'Налоговое право', 'Административное право', 'Земельное право', 'Интеллектуальная собственность', 'Жилищное право', 'Страховое право'];

const str = { type: 'string' };
const obj = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
const SCHEMA = obj({
  professionalTitle: str, description: str, location: str, linkedinUrl: str, experienceYears: str,
  languages: { type: 'array', items: str }, // коды ru, uz, en…; лишнее отсеет clean
  specializations: { type: 'array', items: str }, // строго из SPECS отсеет clean
  skills: { type: 'array', items: str },
  experiences: { type: 'array', items: obj({ organization: str, position: str, startDate: str, endDate: str, isCurrent: str, description: str }) },
  educations: { type: 'array', items: obj({ university: str, specialty: str, degree: str, startYear: str, endYear: str, country: str, city: str }) },
  certificates: { type: 'array', items: obj({ title: str, organization: str, issuedAt: str }) },
});

const PROMPT = `Это текст PDF профиля LinkedIn юриста. Перенеси его в анкету юридической платформы Узбекистана.
Правила:
- Бери только то, что написано в тексте. Не придумывай. Нет данных — пустая строка, 0 или пустой список.
- professionalTitle — заголовок (headline) профиля, по-русски, до 120 знаков.
- description — раздел «About» / «Общие сведения», по-русски, 2–5 предложений от первого лица, до 1200 знаков.
- location — город. linkedinUrl — адрес профиля linkedin.com/in/..., с https://.
- experienceYears — сколько полных лет юридической практики по датам мест работы.
- specializations — только из списка: ${SPECS.join(', ')}; только явно видные из опыта, навыков или заголовка.
- skills — навыки из раздела Top Skills / «Основные навыки» / Skills, как написаны, до 15. Нет раздела — пустой список.
- languages — двухбуквенные коды (ru, uz, en…) только из раздела Languages / «Языки». Нет такого раздела — пустой список, язык самого профиля не в счёт.
- country и city учёбы — только если написаны рядом с вузом.
- Даты мест работы — YYYY-MM-01 (месяц из текста, иначе 01-01). Текущее место: isCurrent "да", endDate пустая; прошлое — isCurrent "нет".
- Годы учёбы и experienceYears — числом строкой ("2015"), нет данных — пустая строка.
- Должности, организации и вузы оставляй как написаны.`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const cut = (value, max) => String(value || '').trim().slice(0, max);
const year = (raw) => { const value = Number.parseInt(raw, 10); return (Number.isInteger(value) && value >= 1950 && value <= new Date().getFullYear() + 6 ? value : null); };
const day = (value) => (DATE.test(String(value || '')) && !Number.isNaN(Date.parse(value)) ? value : '');

/** Чистит ответ ИИ: обрезает длину, выкидывает невозможные даты и пустые строки. */
function clean(found) {
  const url = cut(found.linkedinUrl, 200).replace(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com/i, 'https://www.linkedin.com');
  return {
    professionalTitle: cut(found.professionalTitle, 120),
    description: cut(found.description, 1200),
    location: cut(found.location, 80),
    linkedinUrl: /^https:\/\/www\.linkedin\.com\/in\/[\w%-]+\/?$/.test(url) ? url : '',
    experience: Math.min(Math.max(Number.parseInt(found.experienceYears, 10) || 0, 0), 60),
    languages: [...new Set((found.languages || []).map((l) => String(l).trim().toLowerCase()).filter((l) => /^[a-z]{2}$/.test(l)))].slice(0, 8),
    specializations: [...new Set((found.specializations || []).filter((s) => SPECS.includes(s)))],
    skills: ((seen) => (found.skills || []).map((s) => cut(s, 60)).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase())).slice(0, 15))(new Set()),
    experiences: (found.experiences || []).map((r) => ({ ...r, isCurrent: r.isCurrent === true || /^(да|yes|true)$/i.test(String(r.isCurrent).trim()) })).map((r) => ({
      organization: cut(r.organization, 150), position: cut(r.position, 150), startDate: day(r.startDate),
      endDate: r.isCurrent ? '' : day(r.endDate), isCurrent: Boolean(r.isCurrent), description: cut(r.description, 1000),
    })).filter((r) => r.organization && r.position).slice(0, 15),
    educations: (found.educations || []).map((r) => ({
      university: cut(r.university, 150), specialty: cut(r.specialty, 150), degree: cut(r.degree, 80),
      startYear: year(r.startYear), endYear: year(r.endYear), country: cut(r.country, 80), city: cut(r.city, 80),
    })).filter((r) => r.university).slice(0, 10),
    certificates: (found.certificates || []).map((r) => ({ title: cut(r.title, 150), organization: cut(r.organization, 150), issuedAt: day(r.issuedAt) }))
      .filter((r) => r.title).slice(0, 15),
  };
}

async function textOf(buffer) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  try {
    return ((await parser.getText()).text || '').replace(/\n-- \d+ of \d+ --\n/g, '\n').trim();
  } finally {
    await parser.destroy();
  }
}

async function ask(text) {
  // Как весь сайт: наш ИИ (AI_BASE_URL), если настроен, иначе Claude
  const studio = require('./studio');
  if (studio.aiReady()) {
    return studio.json({ system: PROMPT, schema: SCHEMA, maxTokens: 4000, messages: [{ role: 'user', content: text.slice(0, 20000) }] });
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || /CHANGE_ME/.test(key)) throw Object.assign(new Error('AI_OFF'), { status: 503 });
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: key, timeout: 120000, maxRetries: 1 });
  const response = await client.beta.messages.create({
    model: 'claude-sonnet-5-5', max_tokens: 6000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: PROMPT,
    messages: [{ role: 'user', content: text.slice(0, 40000) }],
  });
  if (response.stop_reason !== 'end_turn') throw new Error(`stop ${response.stop_reason}`);
  return JSON.parse(response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

/** PDF → поля анкеты. Ошибки со status понятны человеку, остальные — «не получилось». */
async function fromPdf(buffer) {
  if (!buffer || buffer.subarray(0, 5).toString() !== '%PDF-') throw Object.assign(new Error('NOT_PDF'), { status: 400 });
  let text;
  try { text = await module.exports.textOf(buffer); } catch { throw Object.assign(new Error('NOT_PDF'), { status: 400 }); }
  if (text.length < 150) throw Object.assign(new Error('NO_TEXT'), { status: 422 }); // скан без текста или пустой файл
  try {
    return clean(await module.exports.ask(text));
  } catch (err) {
    if (err.status === 503) throw err;
    logger.error(`[LinkedIn PDF] ${err.message}`);
    throw Object.assign(new Error('AI_FAILED'), { status: 502 });
  }
}

module.exports = { fromPdf, clean, textOf, ask, SPECS };

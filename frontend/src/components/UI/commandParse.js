// Разбор фразы «поставь срок Каримовой на 9 января» → { title, day: 'YYYY-MM-DD' }. Без ИИ: только срок и дата.
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'ма', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const pad = (n) => String(n).padStart(2, '0');

// shortcut: понимает только русские фразы и даты «9 января», «09.01», «09.01.2027»; узбекский и «завтра» — когда попросят
export function parseCommand(text, today = new Date().toISOString().slice(0, 10)) {
  const m = /^\s*(?:поставь|поставить|добавь|добавить)?\s*срок\s+(.+?)\s+(?:на|до|к)\s+(\d.*?)\s*$/i.exec(text || '');
  if (!m) return null;
  const d = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/.exec(m[2]) || /^(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?/i.exec(m[2]);
  if (!d) return null;
  const month = /^\d+$/.test(d[2]) ? Number(d[2]) : MONTHS.findIndex((x) => d[2].toLowerCase().startsWith(x) && (x !== 'ма' || !d[2].toLowerCase().startsWith('мар'))) + 1;
  const dayNum = Number(d[1]);
  if (month < 1 || month > 12 || dayNum < 1 || dayNum > 31) return null;
  let year = Number(d[3] || today.slice(0, 4));
  // год не назван, а дата уже прошла — значит, речь о следующем годе
  if (!d[3] && `${year}-${pad(month)}-${pad(dayNum)}` < today) year += 1;
  const day = `${year}-${pad(month)}-${pad(dayNum)}`;
  // 31 февраля и подобное Date сдвигает на другой месяц
  if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) return null;
  return { title: m[1].trim(), day };
}

// К какому делу относится фраза: по первым буквам фамилии клиента или слова из названия («Каримовой» → «Каримова»)
export function matchMatter(title, matters = []) {
  const words = (title || '').toLowerCase().split(/[^a-zа-яёўқғҳ0-9]+/i).filter((w) => w.length >= 4);
  return matters.find((m) => `${m.client || ''} ${m.title || ''}`.toLowerCase().split(/\s+/)
    .some((x) => x.length >= 4 && words.some((w) => w.slice(0, 5) === x.slice(0, 5)))) || null;
}

// «отчёт Каримова», «клиент Ким» или просто фамилия в любом падеже → клиенты юриста. named — человек прямо попросил отчёт
export function matchClients(text, clients = []) {
  const named = /^\s*(?:отч[её]т|клиент)(?:\s+по)?\s+/i.test(text || '');
  const words = (text || '').replace(/^\s*(?:отч[её]т|клиент)(?:\s+по)?\s+/i, '').toLowerCase().split(/[^a-zа-яёўқғҳ]+/i).filter((w) => w.length >= 3);
  if (!words.length) return { named, found: [] };
  const stem = (w) => w.slice(0, Math.max(3, Math.min(5, w.length - 1)));
  return { named, found: clients.filter((c) => (c.name || '').toLowerCase().split(/\s+/).some((x) => words.some((w) => x.startsWith(stem(w))))).slice(0, 5) };
}

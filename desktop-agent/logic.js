// Чистый счёт времени: без Electron и сети, проверяется в test/logic.test.js.
const IDLE_LIMIT = 5 * 60; // секунд без клавиатуры и мыши
const GRACE = 20 * 1000; // запас на опрос сервера раз в 15 с и на целые секунды системного счётчика
const MIN_CUT = 60; // меньше минуты не вычитаем: сервер всё равно пишет целые минуты

/** Секунды на таймере, как useElapsed в MatterCard.js: паузы не считаются, на паузе часы стоят. */
const elapsedSeconds = (running, now) => (running
  ? Math.max(0, Math.floor(((running.pausedAt ? Date.parse(running.pausedAt) : now) - Date.parse(running.startedAt)) / 1000) - (running.pausedSeconds || 0))
  : 0);

const pad = (n) => String(n).padStart(2, '0');
const clock = (s) => `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
const shortClock = (s) => `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}`;

/**
 * Ушёл ли человек от компьютера. Таймер, запущенный с телефона уже после последнего касания мыши
 * (например, в суде), не трогаем: since — когда таймер пошёл.
 */
const leftDesk = ({ idle, now, since, locked }) => (locked || idle >= IDLE_LIMIT) && now - idle * 1000 >= since - GRACE;

/**
 * Отлучка с from до back. cut — сколько сервер успел посчитать до паузы (вычтем при остановке),
 * lost — целые минуты, которые выпали из-за паузы (вернуть их можно только отдельной записью).
 */
const splitAway = ({ from, back, pausedAt }) => ({
  cut: Math.max(0, Math.round(((pausedAt ?? back) - from) / 1000)),
  lost: pausedAt && back ? Math.max(0, Math.floor((back - pausedAt) / 60000)) : 0,
});

/** Минуты для записи; undefined — вычитать нечего, пусть сервер посчитает сам. */
const minutesToRecord = (seconds, cut) => (cut >= MIN_CUT ? Math.max(1, Math.ceil((seconds - cut) / 60)) : undefined);

/** Активные дела, последние по работе — первыми. */
const recentFirst = (matters) => {
  const last = (m) => Math.max(...[m.running?.startedAt, m.entries?.[0]?.startedAt, m.acceptedAt].map((d) => Date.parse(d) || 0));
  return matters.filter((m) => m.status === 'active').sort((a, b) => last(b) - last(a));
};

/** Версия с сайта новее нашей: «0.2.0» > «0.1.9». */
const newer = (theirs, ours) => {
  const [a, b] = [theirs, ours].map((v) => String(v).split('.').map((n) => parseInt(n, 10) || 0));
  const i = [0, 1, 2].find((k) => (a[k] || 0) !== (b[k] || 0));
  return i !== undefined && (a[i] || 0) > (b[i] || 0);
};

const isUuid = (id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

/** Адрес страницы нашего сайта; чужой адрес не открываем. */
const pageUrl = (page, server) => {
  const url = new URL(page, server);
  return url.origin === new URL(server).origin ? url.href : null;
};

/**
 * Что открыть по «Скачать»: сразу установщик под этот компьютер, иначе страницу на сайте.
 * Файлы — только по https с сайта или его поддомена (dl.emaslaxat.com).
 */
const downloadOf = (info, platform, arch, site) => {
  const file = platform === 'darwin' ? (arch === 'x64' ? info.macIntel : info.mac) : platform === 'win32' ? info.win : null;
  try {
    const url = new URL(String(file)), host = new URL(site).hostname;
    if (url.protocol === 'https:' && (url.hostname === host || url.hostname.endsWith(`.${host}`))) return url.href;
  } catch { /* ссылки нет — ведём на страницу */ }
  return pageUrl(String(info.page || '/desktop'), site);
};

/** О чём говорим уведомлением: сообщение или пропущенный звонок. Остальное ждёт на сайте. Страницы — как в NotificationCenter.js. */
const newsOf = ({ type, metadata } = {}) => {
  const id = metadata?.consultationId;
  if (!isUuid(id)) return null;
  if (type === 'chat_message') return { kind: 'newMessage', id, page: `/consultations/chat/${id}` };
  return metadata.missedCall ? { kind: 'missedCall', id, page: `/consultations/video/${id}` } : null;
};

/** Дела по клиентам, клиенты в порядке недавних дел; поиск по клиенту и названию без регистра. */
const groupByClient = (rows, query = '') => {
  const q = query.trim().toLowerCase();
  const groups = new Map();
  for (const m of rows) {
    if (q && !`${m.client} ${m.title}`.toLowerCase().includes(q)) continue;
    if (!groups.has(m.client)) groups.set(m.client, []);
    groups.get(m.client).push(m);
  }
  return [...groups].map(([client, matters]) => ({ client, matters }));
};

/** Сколько за сегодня (по часам компьютера) и у скольких клиентов; идущий таймер — целыми минутами, как его запишет сервер. */
const todayOf = (matters, now, runningSeconds = 0) => {
  const day = new Date(now).toDateString();
  const clients = new Set();
  let minutes = 0;
  for (const m of matters) {
    const today = (m.entries || []).filter((e) => e.minutes && new Date(e.startedAt).toDateString() === day).reduce((s, e) => s + e.minutes, 0)
      + (m.running && runningSeconds > 0 ? Math.ceil(runningSeconds / 60) : 0); // shortcut: таймер с вечера весь идёт в «сегодня», пока нет деления в полночь
    if (today > 0) { minutes += today; clients.add(m.client?.id ?? m.client?.name); }
  }
  return { minutes, clients: clients.size };
};

module.exports = { todayOf, groupByClient, IDLE_LIMIT, newer, isUuid, pageUrl, downloadOf, newsOf, elapsedSeconds, clock, shortClock, leftDesk, splitAway, minutesToRecord, recentFirst };

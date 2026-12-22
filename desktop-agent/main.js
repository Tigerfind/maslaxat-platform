const { app, BrowserWindow, Menu, Tray, globalShortcut, dialog, ipcMain, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const logic = require('./logic');
const { pickLang, translator } = require('./strings');

// Один адрес на всё: сайт, /api и /socket.io. В сборку попадает из EMASLAXAT_SERVER, см. package.json
const SERVER = new URL((!app.isPackaged && process.env.EMASLAXAT_SERVER) || require('./package.json').server).origin;
const API = `${SERVER}/api`;
// На бою сайт и сервер — разные адреса: страницы и latest.json на сайте, /api и линия — на сервере
const SITE = new URL((!app.isPackaged && process.env.EMASLAXAT_SITE) || require('./package.json').site || SERVER).origin;
const MAC = process.platform === 'darwin';
const WIDTH = 300;
const PILL = { width: 244, height: 44 }; // время и клиент: видно, на кого идёт время, не разворачивая
const SHORTCUT = 'CommandOrControl+Shift+Space';

// Токен и время клиента не должны уйти по открытому каналу
const isSafe = (url) => /^https:$/.test(new URL(url).protocol) || ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
if (!isSafe(SERVER) || !isSafe(SITE)) throw new Error('EMASLAXAT_SERVER и EMASLAXAT_SITE: нужен https');

// Своя связка ключей и папка у запуска из исходников, чтобы не мешать собранному приложению
if (!app.isPackaged) app.setName('eMaslaXat Dev');
if (!app.requestSingleInstanceLock()) process.exit();
if (!MAC) app.setAppUserModelId('uz.emaslaxat.desktop'); // как appId: без него Windows не покажет уведомления

let t, win, tray;
let lang = 'ru';
let quitting = false;
let token = null;
let tempToken = null; // вызов 2FA между паролем и кодом
let link = null; // вход через браузер: { code, poll, until } — poll-секрет только в памяти
let find = ''; // поиск клиента или дела в списке
let linkMissing = false; // сервер ещё без входа через браузер: показываем вход почтой
let matters = [];
let since = 0; // когда таймер пошёл: с запуска или с последнего «Продолжить»
let seen = ''; // прошлое состояние таймера, по нему видно запуск и продолжение с другого устройства
let away = null; // { id, from, back, pausedAt, cut }
let talking = 0; // идёт видеозвонок с этого момента: сервер сам поставил таймер на паузу и сам запишет звонок
let afterCall = null; // что записано за звонок и какой таймер продолжить: { id, minutes, client, matterTitle, paid, resume }
const TALK_LIMIT = 4 * 3600000; // как на сервере: конца звонка не дождались — не держим
let ask = null; // { kind: 'stop', next } | { kind: 'away' }
let error = '';
let offline = false;
let lastOk = 0; // последний ответ сервера: «нет связи с 14:32»
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
let busy = false;
let skew = 0; // насколько часы сервера впереди
let pollNo = 0;
let shortcutOn = false;
const gone = new Set(); // 'lock' и 'sleep'
let started = false; // первый ответ сервера после запуска уже разобран
let line = null; // соединение для звонков и сообщений
let lineLost = 0; // когда оно пропало: столько сообщений догоняем
let ring = null; // { id, name, hidden, timer } — сейчас звонят
const toasts = new Map(); // ключ → Notification; без ссылки уведомление соберёт мусорщик и нажатие пропадёт
const told = new Set(); // id уведомлений, о которых уже сказали

// ---------- Настройки: одна запись на диске, пароля в ней нет ----------
const storeFile = () => path.join(app.getPath('userData'), 'store.json');
let store = {};
const save = (patch) => {
  store = { ...store, ...patch };
  fs.writeFileSync(storeFile(), JSON.stringify(store), { mode: 0o600 });
};
const load = () => {
  try { store = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { store = {}; }
  try { token = store.token ? safeStorage.decryptString(Buffer.from(store.token, 'base64')) : null; } catch { token = null; }
};
const keepToken = (value) => {
  token = value;
  // нет системного хранилища — вход живёт до закрытия приложения, открытым текстом не пишем
  save({ token: value && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value).toString('base64') : null });
};

// ---------- Сервер ----------
const now = () => Date.now() + skew;

const api = async (method, url, body) => {
  let res, data;
  try {
    // fetch из Node, не net.fetch: Chromium после обрыва сам повторяет POST, и работа записалась бы дважды
    res = await fetch(API + url, {
      method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', 'X-UI-Lang': lang, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    });
  } catch { throw Object.assign(new Error(t('noNet')), { offline: true }); }
  data = await res.json().catch(() => ({})); // старый сервер на незнакомый адрес отвечает не JSON: это не «нет связи»
  const ahead = Date.parse(res.headers.get('date')) - Date.now();
  if (Math.abs(ahead - skew) > 3000) skew = Math.abs(ahead) > 3000 ? ahead : 0;
  if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
  return data;
};

const current = () => matters.find((m) => m.running);
const seconds = () => logic.elapsedSeconds(current()?.running, now());
const cutOf = (id) => (store.cut?.id === id ? store.cut.seconds : 0);

const signOut = (message = '') => {
  keepToken(null);
  matters = []; away = null; ask = null; tempToken = null; link = null; find = ''; seen = ''; offline = false; error = message;
  talking = 0; afterCall = null;
  syncLine(); lineLost = 0;
  for (const toast of toasts.values()) toast.close();
  toasts.clear();
};

const poll = async () => {
  if (!token) return push();
  const mine = ++pollNo;
  try {
    const list = await api('GET', '/matters');
    if (mine !== pollNo || !token) return;
    matters = logic.recentFirst(list);
    offline = false; lastOk = Date.now();
    afterPoll();
  } catch (e) {
    if (mine !== pollNo || !token) return;
    if (e.status === 401) signOut(t('session'));
    else offline = true;
  }
  push();
};

const afterPoll = () => {
  const r = current()?.running;
  if (talking && r && !r.pausedAt) talking = 0; // во время звонка сервер не даст продолжить: идёт — значит звонок кончился, хоть уведомление и прочли на сайте
  const key = r ? `${r.id} ${r.pausedAt || ''} ${r.pausedSeconds}` : '';
  if (key !== seen) since = r && !seen.startsWith(r.id) ? Date.parse(r.startedAt) : now();
  seen = key;
  if (!started && r && !r.pausedAt && store.alive?.key === key && now() - store.alive.at >= logic.IDLE_LIMIT * 1000) {
    // Компьютер выключили или программа упала, а таймер на сервере шёл: это та же отлучка
    away = { id: r.id, from: store.alive.at, back: null, pausedAt: null, cut: 0 };
    setImmediate(holdAway);
  }
  started = true;
  if (ask?.kind === 'stop' && !r) { ask = null; error = ''; } // остановили с другого устройства или ответ сервера потерялся
  if (!away) return;
  if (!r || r.id !== away.id || (away.pausedAt && !r.pausedAt)) { // остановили или продолжили с другого устройства
    away = null;
    if (ask?.kind === 'away') ask = null;
  } else if (r.pausedAt && !away.pausedAt) {
    away.pausedAt = Date.parse(r.pausedAt);
    cutAway();
  }
};

// ---------- Команды: по одной, ошибка остаётся на экране ----------
const command = async (label, work) => {
  if (busy) return;
  busy = true; error = ''; push();
  let ok = false;
  try { await work(); ok = true; } catch (e) {
    if (e.status === 401 && token) signOut(t('session'));
    else { error = label ? t('failed', { what: t(label), why: e.message }) : e.message[0].toUpperCase() + e.message.slice(1); reveal(); }
  }
  busy = false;
  await poll();
  return ok;
};
const act = (id, action, body = {}) => api('POST', `/matters/${id}/${action}`, body);

const start = (id) => command('failStart', () => act(id, 'start'));
const pause = () => current() && command('failPause', () => act(current().id, 'pause'));
const resume = () => current() && command('failResume', async () => { await act(current().id, 'resume'); away = null; });

const toggle = () => {
  if (!token || (matters.length === 0)) return reveal(true);
  const m = current();
  if (!m) return start(matters[0].id);
  return m.running.pausedAt ? resume() : pause();
};

const askStop = (next = null) => { if (current()) { ask = { kind: 'stop', next }; error = ''; reveal(true); push(); } };
const pickMatter = (id) => (current() ? askStop(id) : start(id)); // сервер держит один таймер: сначала запись по текущему

const stopWith = async (note) => {
  const m = current(), { next } = ask;
  const ok = await command('failStop', async () => {
    const minutes = logic.minutesToRecord(seconds(), cutOf(m.running.id));
    await act(m.id, 'stop', { note, ...(minutes ? { minutes } : {}) });
    away = null; ask = null; save({ cut: null });
  });
  if (ok && next) start(next);
};

// ---------- Отлучка ----------
const cutAway = () => {
  const { cut } = logic.splitAway(away);
  save({ cut: { id: away.id, seconds: Math.max(0, cutOf(away.id) - away.cut + cut) } });
  away.cut = cut;
};
const holdAway = () => command('failPause', () => act(current().id, 'pause', { at: new Date(away.from).toISOString() })); // пауза с момента, когда человек ушёл

const watchDesk = () => {
  if (quitting) return;
  syncLine();
  const idle = powerMonitor.getSystemIdleTime();
  const r = current()?.running;
  if (r && !r.pausedAt && !away && !offline && !(store.alive?.key === seen && now() - store.alive.at < 60000)) save({ alive: { key: seen, at: now() } });
  if (!away && r && !r.pausedAt && !busy && !onCall() && logic.leftDesk({ idle, now: now(), since, locked: gone.size > 0 })) {
    away = { id: r.id, from: now() - idle * 1000, back: null, pausedAt: null, cut: 0 };
    holdAway();
  } else if (away && !away.back && !away.pausedAt && (gone.size || idle >= 10)) {
    if (!offline && !busy) holdAway(); // пауза не дошла: повторяем, пока человека нет
  } else if (away && !away.back && !gone.size && idle < 10 && !busy) {
    away.back = now();
    if (!away.pausedAt) cutAway(); // пауза так и не дошла: сервер считал всё это время
    if (away.back - away.from < 60000) return away.pausedAt ? resume() : drop();
    reveal();
    push();
  }
};

const drop = () => { if (away?.pausedAt) return resume(); away = null; push(); };
const keep = async (note) => {
  const { id, from, pausedAt, back } = away;
  const { lost } = logic.splitAway({ from, pausedAt, back });
  const giveBack = () => save({ cut: { id, seconds: Math.max(0, cutOf(id) - away.cut) } });
  if (!lost) { giveBack(); return drop(); }
  if (!note) { ask = { kind: 'away' }; error = ''; return push(); }
  const ok = await command('failKeep', async () => {
    const m = (await api('GET', '/matters')).find((x) => x.running?.id === id);
    if (!m) throw new Error(t('noTimer'));
    // пауза на сервере времени не возвращает, поэтому выпавшее идёт отдельной записью вручную
    // свежий список — чтобы при повторе после обрыва не записать дважды
    if (!m.entries.some((e) => e.manual && Date.parse(e.startedAt) === pausedAt)) await act(m.id, 'entries', { note, minutes: lost, startedAt: new Date(pausedAt).toISOString() });
    giveBack(); away = null; ask = null;
  });
  if (ok) resume();
};

// ---------- Вход ----------
const finishLogin = (data) => {
  tempToken = null; link = null;
  if (data.role !== 'lawyer') throw new Error(t('notLawyer'));
  keepToken(data.token);
  syncLine();
};
const login = ({ email, password } = {}) => command('', async () => {
  const data = await api('POST', '/auth/login', { email: String(email), password: String(password) })
    .catch((e) => { throw e.status === 401 ? new Error(t('badLogin')) : e; });
  if (data.twoFactorRequired) tempToken = data.tempToken;
  else finishLogin(data);
});
const loginCode = (code) => command('', async () => {
  finishLogin(await api('POST', '/auth/login/2fa', { tempToken, code: String(code).trim() })
    .catch((e) => { if (e.status === 401) tempToken = null; throw e; }));
});

// Вход через сайт: там юрист уже вошёл как угодно (Google, Telegram, пароль, 2FA) и подтверждает код с экрана программы
const openLink = () => link && openWeb(`/desktop/link?code=${encodeURIComponent(link.code)}`);
const browserLogin = () => command('', async () => {
  const data = await api('POST', '/auth/desktop/start')
    .catch((e) => { if (e.status === 404) linkMissing = true; else throw e; });
  if (!data) return; // старый сервер: окно само раскроет вход почтой с пояснением
  link = { code: data.userCode, poll: data.pollToken, until: Date.now() + data.expiresIn * 1000, every: (data.interval || 3) * 1000 };
  openLink();
  setTimeout(waitLink, link.every, link);
});
const waitLink = async (mine) => {
  if (link !== mine || token) return; // отменили, начали заново или уже вошли
  if (Date.now() > mine.until) { link = null; error = t('linkGone'); return push(); }
  try {
    const data = await api('POST', '/auth/desktop/poll', { pollToken: mine.poll });
    if (link !== mine) return;
    if (!data.pending) { finishLogin(data); offline = false; await poll(); win.show(); return; }
    offline = false;
  } catch (e) {
    if (link !== mine) return;
    if (!e.offline) { link = null; error = e.status === 410 ? t('linkGone') : e.message; return push(); }
    offline = true; // нет связи: ждём дальше, код ещё живой
  }
  push();
  setTimeout(waitLink, mine.every, mine);
};

// ---------- Звонки и сообщения ----------
const openWeb = (page = '/lawyer/matters') => { const url = logic.pageUrl(page, SITE); if (url) shell.openExternal(url); };

/**
 * Пока соединение открыто, клиенты видят юриста «онлайн» и его вызов звонит, а не отвечает «не в сети».
 * Поэтому держим его, только когда за компьютером есть кому ответить.
 */
const syncLine = () => {
  // во время видеозвонка мышь у программы не двигается, но человек занят разговором, а не ушёл
  const here = !gone.size && (ring || onCall() || powerMonitor.getSystemIdleTime() < logic.IDLE_LIMIT);
  if (!token || store.lineOff || !here || quitting) {
    if (!line) return;
    line.disconnect(); line = null;
    endRing();
  } else if (!line) {
    const { io } = require('socket.io-client'); // ~120 мс: грузим после входа, не до первого окна
    line = io(SERVER, { auth: { token, app: 'desktop' }, transports: ['websocket', 'polling'], forceNew: true });
    line.on('connect', catchUp);
    line.on('disconnect', () => { lineLost = now(); });
    line.on('incoming-call', startRing);
    line.on('call-cancelled', (data) => { if (data?.consultationId === ring?.id) endRing(); });
    line.on('notification:new', tell);
    line.on('call-live', () => {
      if (away && !away.back) away.back = now(); // отлучка кончилась там, где начался звонок: иначе «что сделано» легло бы на звонок
      talking = now(); afterCall = null; poll();
    });
  } else if (!line.active) line.connect(); // сервер сам разорвал или отказал: socket.io больше не пробует
};

const toast = (key, options, onClick) => {
  if (quitting || !Notification.isSupported()) return;
  toasts.get(key)?.close();
  const note = new Notification(options);
  toasts.set(key, note);
  note.on('click', () => { toasts.delete(key); onClick(); });
  note.show();
};

const startRing = (data) => {
  const id = data?.consultationId;
  if (!logic.isUuid(id) || ring?.id === id) return; // после обрыва сервер присылает тот же звонок ещё раз
  endRing();
  // звонок снимает сервер через 45 с; свой срок — если связь с ним пропала
  // webOpen === false: вкладки сайта нет, мелодию играем сами; иначе её играет вкладка, а у нас один короткий звук системы
  ring = { id, name: String(data.callerName || t('someone')), melody: data.webOpen === false, hidden: !win.isVisible(), timer: setTimeout(endRing, 50000) };
  win.showInactive();
  toast('call', { title: ring.name, body: t('calling'), urgency: 'critical', timeoutType: 'never', silent: ring.melody }, () => answer(id));
  push();
};
const endRing = () => {
  if (!ring) return;
  clearTimeout(ring.timer);
  if (ring.hidden) win.hide();
  ring = null;
  toasts.get('call')?.close(); toasts.delete('call');
  push();
};
// Как «Принять» на сайте: остальные устройства замолкают сразу, а не после входа в комнату
const answer = (id) => {
  line?.emit('call-accept', { consultationId: id });
  openWeb(`/consultations/video/${id}`);
  if (ring?.id === id) endRing();
};
const decline = () => { line?.emit('call-decline', { consultationId: ring.id }); endRing(); };

const onCall = () => talking > now() - TALK_LIMIT;
const tell = async (note) => {
  if (note?.type === 'call_time' && !told.has(note.id)) {
    told.add(note.id);
    talking = 0;
    afterCall = { id: note.id, ...note.metadata };
    toast(`call ${note.id}`, { title: note.title, body: note.message }, () => reveal(true));
    return poll();
  }
  const news = logic.newsOf(note);
  if (!news || told.has(note.id)) return;
  told.add(note.id);
  // кто написал, в уведомлении нет; не узнали — скажем без имени
  const from = await api('GET', `/consultations/${news.id}`).then((data) => data.consultation?.client?.name, () => '');
  if (!token) return;
  toast(`${news.kind} ${news.id}`, { title: from || t(news.kind), body: from ? t(news.kind) : 'eMaslaXat' }, () => {
    openWeb(news.page);
    api('PATCH', `/notifications/${note.id}/read`).catch(() => {});
  });
};
/** Что пришло, пока соединения не было: сон, обрыв, простой. Минута запаса — обрыв замечают не сразу. */
const catchUp = async () => {
  if (!lineLost) return;
  const from = lineLost - 60000;
  const { notifications } = await api('GET', '/notifications?limit=20').catch(() => ({ notifications: [] }));
  notifications.filter((n) => (!n.isRead || (talking && n.type === 'call_time')) && Date.parse(n.createdAt) >= from).reverse().forEach(tell);
};

// ---------- Новая версия ----------
// Сама программа не обновляется: без подписи Mac не даст заменить её на ходу. Говорим, что есть новая, и ведём на страницу загрузки
let fresh = null; // { version, url }
const checkUpdate = async () => {
  try {
    const res = await fetch(`${SITE}/desktop/latest.json`, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const info = res.ok ? await res.json() : {};
    const url = logic.downloadOf(info, process.platform, process.arch, SITE);
    if (!url || !logic.newer(info.version, app.getVersion()) || fresh?.version === info.version) return;
    fresh = { version: String(info.version), url };
    toast('update', { title: t('update', { version: fresh.version }), body: t('updateHint') }, () => shell.openExternal(fresh.url));
    push();
  } catch { /* нет сайта или файла — проверим завтра */ }
};

// ---------- Окно ----------
const isSmall = () => Boolean(store.collapsed && token && !ring);
const view = () => {
  const m = current();
  const row = ({ id, title, client, minutes, hoursTo }) => ({ id, title, client: client?.name || '', minutes, hoursTo });
  const others = matters.filter((x) => x !== m).map(row);
  const s = seconds();
  const cut = m ? cutOf(m.running.id) : 0;
  return {
    lang, mac: MAC, shortcut: shortcutOn, call: onCall(), after: afterCall, signedIn: Boolean(token), needCode: Boolean(tempToken), offline, busy, error, collapsed: isSmall(), ring: ring?.name || '', melody: Boolean(ring?.melody),
    current: m ? { ...row(m), paused: Boolean(m.running.pausedAt) } : null,
    today: logic.todayOf(matters, now(), m ? s : 0),
    linkMissing, others, find, groups: logic.groupByClient(others, find),
    link: link && { code: link.code, minutes: Math.max(1, Math.ceil((link.until - Date.now()) / 60000)) },
    // меньше минуты таймер продолжает сам: вопрос не показываем даже на миг, пока уходит «Продолжить»
    away: away?.back && away.back - away.from >= 60000 ? { minutes: Math.round((away.back - away.from) / 60000), lost: logic.splitAway(away).lost, from: hhmm(away.from), to: hhmm(away.back) } : null,
    offlineSince: offline && lastOk ? hhmm(lastOk) : '',
    ask: ask && { kind: ask.kind, next: matters.find((x) => x.id === ask.next)?.title, cut: Math.round(cut / 60), hasCut: logic.minutesToRecord(s, cut) !== undefined, record: logic.minutesToRecord(s, cut) ?? Math.max(1, Math.ceil(s / 60)) },
    seconds: s, clock: logic.clock(s), short: logic.shortClock(s),
  };
};
// Пока приложение закрывается, окна уже нет, а таймеры и ответы сервера ещё приходят
const push = () => {
  if (quitting) return;
  win.webContents.send('state', view());
  drawTray();
};
const tick = () => {
  if (quitting) return;
  const s = seconds();
  if (win.isVisible() && current()) win.webContents.send('tick', { seconds: s, clock: logic.clock(s), short: logic.shortClock(s) });
  titleTray();
};

/** Окно растёт от правого верхнего угла, чтобы «пилюля» не убегала от края экрана, и не выходит за экран. */
const fit = (width, height) => {
  const old = win.getBounds();
  if (old.width !== width || old.height !== height) place({ x: old.x + old.width - width, y: old.y, width, height });
};
const place = (box) => {
  const area = screen.getDisplayMatching(box).workArea;
  const height = Math.min(box.height, area.height);
  win.setBounds({
    width: box.width, height,
    x: Math.max(area.x, Math.min(box.x, area.x + area.width - box.width)),
    y: Math.max(area.y, Math.min(box.y, area.y + area.height - height)),
  });
};
const reveal = (focus = false) => {
  if (quitting) return;
  if (store.collapsed) save({ collapsed: false });
  if (focus) win.show(); else win.showInactive();
};

const createWindow = () => {
  const area = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: WIDTH, height: 340, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, ...(MAC && { type: 'panel' }), // с Dock обычное окно не встаёт поверх чужого полного экрана, панель встаёт
    hasShadow: false, title: 'eMaslaXat',
    ...(MAC ? { vibrancy: 'under-window', visualEffectState: 'active', backgroundColor: '#00000000' } : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#16181B' : '#FFFFFF' }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', devTools: !app.isPackaged, spellcheck: false },
  });
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  place({ x: store.x ?? area.x + area.width - WIDTH - 16, y: store.y ?? area.y + 16, width: WIDTH, height: 340 });
  let moved;
  win.on('move', () => { clearTimeout(moved); moved = setTimeout(() => { const { x, y, width } = win.getBounds(); save({ x: x + width - WIDTH, y }); }, 400); }); // помним правый край
  win.on('close', (event) => { if (!quitting) { event.preventDefault(); win.hide(); } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.webContents.on('did-finish-load', () => { push(); if (token) win.showInactive(); else win.show(); }); // без входа ждём почту, иначе не отбираем клавиатуру
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
};

const isId = (id) => matters.some((m) => m.id === id);
const actions = {
  login, code: loginCode,
  loginBack: () => { tempToken = null; error = ''; push(); },
  pick: (id) => isId(id) && pickMatter(id),
  pause, resume, stop: () => askStop(),
  note: (text) => (ask?.kind === 'away' ? keep : ask && stopWith)?.(String(text).trim()),
  cancel: () => { ask = null; error = ''; push(); },
  keep: () => away && keep(), drop: () => away && drop(),
  collapse: (on) => { save({ collapsed: Boolean(on) }); push(); },
  close: () => win.hide(), // время идёт дальше: оно в строке меню, окно возвращают Dock и «Показать окно»
  web: () => openWeb(),
  forgot: () => openWeb('/forgot-password'), // вход через Google или Telegram оставляет случайный пароль: задать свой — тем же «Забыли пароль»
  register: () => openWeb('/register?role=lawyer'),
  privacy: () => showPrivacy(),
  browser: () => !token && browserLogin(),
  linkAgain: () => openLink(),
  linkCancel: () => { link = null; error = ''; push(); },
  find: (q) => { find = String(q ?? '').slice(0, 80); push(); },
  more: () => openWeb('/lawyer/matters'),
  answer: () => ring && answer(ring.id), decline: () => ring && decline(),
  afterResume: () => afterCall?.resume && command('failResume', async () => { await act(afterCall.resume.matterId, 'resume'); afterCall = null; }),
  afterDone: () => { if (afterCall) api('PATCH', `/notifications/${afterCall.id}/read`).catch(() => {}); afterCall = null; push(); },
  height: (h) => Number.isFinite(h) && fit(isSmall() ? PILL.width : WIDTH, isSmall() ? PILL.height : Math.max(80, Math.min(700, Math.ceil(h)))),
};

const showPrivacy = () => dialog.showMessageBox({ type: 'info', message: t('privacy'), detail: t('privacyText'), buttons: [t('gotIt')] });

// ---------- Строка меню ----------
let shownTitle = null, shownMenu = null;
const titleTray = () => {
  const r = current()?.running;
  const title = r ? `${r.pausedAt ? `${t('pausedShort')} ` : ''}${logic.shortClock(seconds())}` : '';
  if (title === shownTitle) return;
  shownTitle = title;
  if (MAC) tray.setTitle(title ? ` ${title}` : '', { fontType: 'monospacedDigit' });
  tray.setToolTip(['eMaslaXat', title, current()?.title].filter(Boolean).join(' · '));
};
const todayNow = () => logic.todayOf(matters, now(), current() ? seconds() : 0);
const cropped = (title) => (title.length > 44 ? `${title.slice(0, 43)}…` : title).replace(/&/g, '&&');
const drawTray = () => {
  titleTray();
  const m = current();
  const key = JSON.stringify([todayNow().minutes, fresh?.version, token && 1, store.lineOff, busy, offline, m?.id, m?.running.pausedAt, matters.map((x) => [x.id, x.title, x.client?.name])]);
  if (key === shownMenu) return;
  shownMenu = key;
  tray.setContextMenu(Menu.buildFromTemplate([
    ...(token ? [
      { label: m ? cropped(m.client?.name ? `${m.client.name}: ${m.title}` : m.title) : t('noTimer'), enabled: false },
      ...(offline ? [{ label: t(m ? 'offline' : 'offlineIdle'), enabled: false }] : []),
      ...(todayNow().minutes ? [{ label: t('today', { time: t.time(todayNow().minutes), n: todayNow().clients }), enabled: false }] : []),
      { label: t(m ? (m.running.pausedAt ? 'resume' : 'pause') : 'start'), enabled: !busy && matters.length > 0, click: toggle, ...(shortcutOn ? { accelerator: SHORTCUT, registerAccelerator: false } : {}) },
      { label: t('stopMenu'), enabled: Boolean(m) && !busy, click: () => askStop() },
      { label: t(m ? 'switchTo' : 'matters'), enabled: !busy && matters.length > (m ? 1 : 0), submenu: matters.slice(0, 8).map((x) => ({ label: cropped(x.client?.name ? `${x.client.name}: ${x.title}` : x.title), type: 'radio', checked: x === m, click: () => { shownMenu = null; if (x !== m) pickMatter(x.id); push(); } })) },
      { type: 'separator' },
    ] : []),
    ...(fresh ? [{ label: t('update', { version: fresh.version }), click: () => shell.openExternal(fresh.url) }, { type: 'separator' }] : []),
    { label: t('show'), click: () => { reveal(true); push(); } },
    { label: t('open'), click: () => openWeb() },
    ...(token ? [{ label: t('line'), type: 'checkbox', checked: !store.lineOff, click: (item) => { save({ lineOff: !item.checked }); syncLine(); push(); } }] : []),
    { label: `${t('privacy')}…`, click: showPrivacy },
    { label: t('atLogin'), type: 'checkbox', enabled: app.isPackaged, checked: app.isPackaged && app.getLoginItemSettings().openAtLogin, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    { type: 'separator' },
    ...(token ? [{ label: t('signOut'), click: () => leave(() => { signOut(); push(); }) }] : []),
    { label: t('quit'), click: quit },
  ]));
};

// ---------- Запуск ----------
/** Выход при идущем таймере: без программы некому заметить, что человек ушёл, и сервер считал бы до утра. */
const leave = async (go) => {
  const r = current()?.running;
  if (!r || r.pausedAt) return go();
  const { response } = await dialog.showMessageBox({ type: 'question', message: t('leaveAsk'), detail: t('leaveHint'), buttons: [t('leavePause'), t('leaveRun'), t('cancel')], defaultId: 0, cancelId: 2 });
  if (response === 2 || (response === 0 && !await pause())) return;
  save({ alive: null }); // решил сам — при следующем запуске не спрашиваем
  go();
};
// «Завершить» в Dock и ⌘Q идут мимо нашего меню: про идущий таймер спрашиваем и здесь; выключение Mac не держим
let sure = false;
const quit = () => leave(() => { sure = true; app.quit(); });
app.on('before-quit', (event) => {
  const r = current()?.running;
  if (!sure && r && !r.pausedAt) { event.preventDefault(); quit(); return; }
  quitting = true;
});
app.on('second-instance', () => { reveal(true); push(); });
app.on('activate', () => { if (win) { reveal(true); push(); } }); // нажали значок в Dock или открыли ещё раз из Finder
app.on('will-quit', () => globalShortcut.unregisterAll());

app.whenReady().then(() => {
  lang = pickLang(app.getPreferredSystemLanguages()[0] || '');
  t = translator(lang);
  load();
  if (MAC && !app.isPackaged) app.dock.setIcon(path.join(__dirname, 'build', 'icon.png')); // в сборке значок свой
  // без меню «Правка» в окне не работают ⌘C и ⌘V
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ label: 'eMaslaXat', submenu: [{ label: t('quit'), accelerator: 'Command+Q', click: quit }] }, { role: 'editMenu' }, { label: 'eMaslaXat', submenu: [{ role: 'close' }] }]) : null);
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', MAC ? 'trayTemplate.png' : 'tray.png'));
  tray = new Tray(icon);
  if (!MAC) tray.on('click', () => { reveal(true); push(); });
  shortcutOn = globalShortcut.register(SHORTCUT, toggle);
  createWindow();

  ipcMain.on('do', (event, name, arg) => {
    if (event.senderFrame === win.webContents.mainFrame && Object.hasOwn(actions, name)) actions[name](arg);
  });

  const left = (why) => () => { gone.add(why); watchDesk(); };
  const returned = (why) => () => { gone.delete(why); poll(); syncLine(); };
  powerMonitor.on('shutdown', () => { sure = true; });
  powerMonitor.on('lock-screen', left('lock'));
  powerMonitor.on('unlock-screen', returned('lock'));
  powerMonitor.on('suspend', left('sleep'));
  powerMonitor.on('resume', returned('sleep'));

  poll();
  syncLine();
  setInterval(tick, 1000);
  setInterval(watchDesk, 5000);
  setInterval(() => { if (!busy) poll(); }, 15000);
  checkUpdate();
  setInterval(checkUpdate, 6 * 3600e3);
});

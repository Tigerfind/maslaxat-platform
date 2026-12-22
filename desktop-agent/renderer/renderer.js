/* global agent, translator */
// Окно только показывает состояние из main и отправляет команды.
const $ = (id) => document.getElementById(id);
const show = (id, on) => { $(id).hidden = !on; };
let t, state, stage, listed;
let byMail = false; // вход почтой раскрыт
let picking = false; // при идущем таймере список дел открыт кнопкой «Сменить»
let pressed = null; // последняя нажатая кнопка: на ней крутится ожидание ответа сервера
let shownId = null;

const tick = ({ seconds, clock, short }) => {
  $('clock').textContent = clock;
  $('pillClock').textContent = short;
  const m = state.current;
  if (!m) return;
  const spent = m.minutes + Math.max(1, Math.ceil(seconds / 60)); // как на карточке дела в вебе
  const cap = m.hoursTo * 60;
  const over = spent > cap;
  const text = over ? t('over', { cap: t.time(cap), spent: t.time(spent - cap) }) : t('of', { spent: t.time(spent), cap: t.time(cap) });
  $('thread').style.setProperty('--at', Math.min(1, spent / cap));
  $('thread').classList.toggle('over', over);
  $('spent').classList.toggle('over', over);
  $('more').hidden = !over; // сверх потолка клиент может не оплатить: попросить часы можно только на сайте
  if ($('spentText').textContent !== text) { $('spentText').textContent = text; $('thread').setAttribute('aria-label', text); }
};

// Мелодия входящего, как utils/ring.js сайта: два тона, два гудка каждые 3 с. Играет, только когда вкладки сайта нет
let ctx = null, timer = null;
const burst = () => {
  const now = ctx.currentTime;
  [[0, 0.4], [0.6, 0.4]].forEach(([from, long]) => [440, 480].forEach((freq) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + from);
    gain.gain.exponentialRampToValueAtTime(0.18, now + from + 0.05);
    gain.gain.setValueAtTime(0.18, now + from + long - 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + from + long);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + from); osc.stop(now + from + long + 0.02);
  }));
};
const melody = (on) => {
  if (Boolean(on) === Boolean(ctx)) return;
  if (on) { ctx = new AudioContext(); burst(); timer = setInterval(burst, 3000); return; }
  clearInterval(timer); ctx.close(); ctx = null;
};

const closePicker = () => { picking = false; if (state.find) agent.do('find', ''); };
const el = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
// Клиент строкой над своими делами: время идёт в дело, а счёт — клиенту
const drawList = (groups) => {
  const key = JSON.stringify([groups, state.lang, Boolean(state.current)]);
  if (key === listed) return;
  listed = key;
  $('list').replaceChildren(...groups.flatMap(({ client, matters }) => [el('li', client, 'group'), ...matters.map((m) => {
    const button = el('button', '');
    button.type = 'button';
    button.title = `${m.client} · ${m.title}`;
    button.addEventListener('click', () => { closePicker(); agent.do('pick', m.id); });
    button.append(el('b', m.title), el('span', t('of', { spent: t.time(m.minutes), cap: t.time(m.hoursTo * 60) })));
    const li = el('li', '');
    li.append(button);
    return li;
  })]));
};

const draw = (next) => {
  const first = !state || state.lang !== next.lang;
  state = next;
  if (first) {
    t = translator(state.lang);
    document.documentElement.lang = state.lang;
    document.documentElement.classList.toggle('mac', state.mac);
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
    $('note').note.placeholder = t('whatDoneHint');
    $('find').placeholder = t('find');
    // частые записи одним нажатием: дописываются через запятую, текст можно поправить
    $('quick').replaceChildren(...t('quickNotes').split('|').map((text) => {
      const b = el('button', text, 'chip');
      b.type = 'button';
      b.addEventListener('click', () => { const f = $('note').note; f.value = f.value.trim() ? `${f.value.trim()}, ${text.toLowerCase()}` : text; f.focus(); });
      return b;
    }));
    $('find').setAttribute('aria-label', t('find'));
    $('clock').setAttribute('aria-label', t('clock'));
  }
  const { current: m, ask, away, collapsed, signedIn } = state;
  document.documentElement.classList.toggle('collapsed', collapsed);
  document.documentElement.classList.toggle('still', Boolean(m?.paused));

  const { after } = state;
  const now = !signedIn ? (state.link ? 'link' : state.needCode ? 'code' : 'login') : ask ? 'note' : away ? 'away' : after ? 'after' : 'idle';
  if ((m?.id ?? null) !== shownId) { shownId = m?.id ?? null; if (picking) closePicker(); } // дело сменилось — список закрыт
  const mailOpen = byMail || state.linkMissing;
  show('login', now === 'login');
  show('mail', mailOpen);
  show('byMail', !mailOpen);
  show('soon', state.linkMissing);
  show('browser', !state.linkMissing);
  $('browser').nextElementSibling.hidden = state.linkMissing;
  show('link', now === 'link');
  if (state.link) {
    $('linkCode').textContent = state.link.code;
    $('linkWait').textContent = t('linkWait', { time: t.time(state.link.minutes) });
  }
  show('code', now === 'code');
  show('now', signedIn && !collapsed && m);
  show('controls', now === 'idle' && !state.call); // во время звонка «Продолжить» сервер не примет
  show('after', now === 'after' && !collapsed);
  if (after) {
    $('afterText').textContent = after.matterTitle ? t('callWritten', { minutes: after.minutes, client: after.client }) : t(after.paid ? 'callPaid' : 'callLoose', { minutes: after.minutes });
    $('afterHint').textContent = after.matterTitle ? t(after.paid ? 'callApart' : 'callOnce', { title: after.matterTitle }) : ''; // что продолжить, видно сверху: дело под таймером
    $('after').querySelector('.main').textContent = t('resumeTimer');
    $('after').querySelector('.main').hidden = !after.resume;
  }
  show('away', now === 'away' && !collapsed);
  show('note', now === 'note' && !collapsed);
  show('matters', now === 'idle' && !collapsed && (!m || (picking && state.others.length > 0)));
  show('change', state.others.length > 0 && now === 'idle');
  $('change').setAttribute('aria-expanded', String(picking));
  show('findBox', state.others.length > 5);
  if ($('find').value !== state.find && document.activeElement !== $('find')) $('find').value = state.find;
  show('nothing', state.others.length > 0 && state.groups.length === 0);
  show('collapse', signedIn && !collapsed && !state.ring);
  show('pill', collapsed);
  show('close', !state.ring); // звонок сначала принимают или отклоняют
  $('close').title = t('close'); $('close').setAttribute('aria-label', t('close'));
  show('today', now === 'idle' && !collapsed && state.today.minutes > 0);
  $('today').textContent = t('today', { time: t.time(state.today.minutes), n: state.today.clients });

  show('ring', state.ring);
  melody(state.ring && state.melody);
  if ($('ringName').textContent !== state.ring) $('ringName').textContent = state.ring;

  show('offline', state.offline && !collapsed);
  $('offline').textContent = m && state.offlineSince ? t('offlineSince', { at: state.offlineSince }) : t(m ? 'offline' : 'offlineIdle');
  show('error', state.error && !collapsed);
  const near = now === 'login' ? (mailOpen ? $('mailGo') : $('browser')) : now === 'code' ? $('code').querySelector('.row') : now === 'note' ? $('note').querySelector('.row') : now === 'idle' && m ? $('controls') : null;
  if (near && $('error').nextElementSibling !== near) near.before($('error'));
  else if (!near && $('error').previousElementSibling !== $('offline')) $('offline').after($('error'));
  if ($('error').textContent !== state.error) $('error').textContent = state.error;

  if (m) {
    $('title').textContent = m.title;
    $('client').textContent = m.client;
    $('toggleText').textContent = t(m.paused ? 'resume' : 'pause');
    $('toggleIcon').setAttribute('href', m.paused ? '#i-play' : '#i-pause');
    $('now').querySelector('.who').title = t('goesTo', { title: m.title, client: m.client });
    $('toggle').title = state.shortcut ? t('shortcut', { keys: state.mac ? '⌘⇧Space' : 'Ctrl+Shift+Space' }) : '';
  }
  $('mailGo').textContent = t(state.busy && pressed === $('mailGo') ? 'signingIn' : 'signIn');
  $('paused').hidden = !m?.paused;
  $('paused').textContent = t(state.call ? 'onCall' : 'paused');
  $('pillPaused').textContent = m?.paused ? t('pausedShort') : '';
  $('pillWho').textContent = m?.client || '';
  document.documentElement.classList.toggle('ringing', Boolean(state.ring));
  $('pill').setAttribute('aria-label', [t('expand'), m && state.short].filter(Boolean).join(', '));
  $('pill').title = m ? `${m.client} · ${m.title}` : '';
  if (away) $('awayText').textContent = t(away.from ? 'away' : 'awayShort', { time: t.time(away.minutes), from: away.from, to: away.to });
  if (ask) {
    $('noteHint').textContent = ask.kind === 'away' ? t('awayNote', { time: t.time(away?.lost ?? 0) })
      : [t(ask.hasCut ? 'willSaveCut' : 'willSave', { time: t.time(ask.record), cut: t.time(ask.cut) }), ask.next && t('thenStart', { title: ask.next })].filter(Boolean).join(' ');
  }
  $('listTitle').textContent = state.others.length ? t(m ? 'switchTo' : 'pick') : t('empty');
  show('web', !state.others.length);
  $('web').textContent = t(m ? 'open' : 'propose');
  drawList(state.groups);
  tick(state);

  document.querySelectorAll('button').forEach((b) => { if (!['collapse', 'pill', 'close'].includes(b.id) && !b.closest('#ring')) b.disabled = state.busy; });
  document.querySelectorAll('.wait').forEach((b) => b.classList.remove('wait'));
  if (!state.busy) pressed = null; // ожидание кончилось; команда из трея или горячей клавиши кнопку не крутит
  else if (pressed?.offsetParent) pressed.classList.add('wait');

  // Фокус двигаем только при смене шага; текст записи при ошибке остаётся в поле
  if (now !== stage) {
    const left = stage;
    stage = now;
    if (left === 'note') $('note').reset();
    if (left === 'login' || left === 'code') { $('login').password.value = ''; $('code').reset(); }
    if (now === 'login' && mailOpen) $('login').email.focus(); // кнопку не фокусируем: рамка фокуса на ней выглядит ошибкой
    else if (now === 'note' || now === 'code') $(now).querySelector('input').focus();
    else if (left === 'note' && m) $('toggle').focus();
  }
  agent.do('height', $('root').scrollHeight);
};

$('login').addEventListener('submit', (e) => { e.preventDefault(); agent.do('login', { email: e.target.email.value.trim(), password: e.target.password.value }); });
$('code').addEventListener('submit', (e) => { e.preventDefault(); agent.do('code', e.target.code.value); });
$('note').addEventListener('submit', (e) => { e.preventDefault(); agent.do('note', e.target.note.value); });
$('toggle').addEventListener('click', () => agent.do(state.current.paused ? 'resume' : 'pause'));
$('byMail').addEventListener('click', () => { byMail = true; draw(state); $('login').email.focus(); });
$('change').addEventListener('click', () => {
  if (picking) closePicker(); else picking = true;
  draw(state);
  if (picking) ($('findBox').hidden ? $('list').querySelector('button') : $('find'))?.focus();
});
$('find').addEventListener('input', (e) => agent.do('find', e.target.value));
$('find').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('list').querySelector('button')?.click(); }); // Enter — первое найденное
document.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pressed = b; }, true);
document.addEventListener('submit', (e) => { pressed = e.submitter || e.target.querySelector('button:not([type=button])'); }, true); // Enter в поле — крутится кнопка формы, а не нажатая раньше
$('collapse').addEventListener('click', () => { agent.do('collapse', true); });
$('pill').addEventListener('click', () => { agent.do('collapse', false); });
document.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => agent.do(b.dataset.do)));
// Esc: отменить запись, а если спросить нечего — убрать окно в «пилюлю»
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !state) return;
  if (state.ask) agent.do('cancel');
  else if (picking) { closePicker(); draw(state); $('change').focus(); }
  else if (state.signedIn && !state.collapsed && !state.ring && !state.away) agent.do('collapse', true);
});
agent.onState(draw);
agent.onTick((x) => { if (state) tick(x); });

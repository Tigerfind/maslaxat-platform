import React, { useEffect, useRef, useState } from 'react';
import Logo from '../../components/Brand/Logo';
import { useTranslation } from '../../i18n';
import { LawBody } from '../../components/LawSources';
import { langOf } from './aiFormat';
import { CamelSeat } from './Camel';
import './thinking.css';

const STAGES = ['read', 'search', 'write', 'check'];
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const indexOf = (stage) => STAGES.indexOf(stage === 'translate' ? 'check' : stage);

/**
 * Сколько секунд занял каждый этап. log — отметки сервера [{ stage, t }], end — когда закончился последний.
 * Этапы, о которых сервер не сообщал, в ответ не попадают: не выдумываем.
 */
export const stageTimes = (log = [], end) => {
  const marks = [];
  log.forEach(({ stage, t }) => { const i = indexOf(stage); if (i >= 0 && !marks.some((m) => m.i === i)) marks.push({ i, t }); });
  return marks.map((m, n) => {
    const till = marks[n + 1]?.t ?? end;
    return { i: m.i, sec: till ? Math.max(1, Math.round((till - m.t) / 1000)) : null };
  });
};

// Ссылки из источников открываем только на lex.uz по https — текст движка считаем данными.
export const lexUrl = (url) => (/^https:\/\/(www\.)?lex\.uz\//.test(url || '') ? url : null);

/**
 * Найденные статьи. Со статьёй, у которой пришёл текст, строка — кнопка: раскрывает текст на месте, одна за раз, Esc закрывает.
 * Без текста (старый сервер) строка остаётся текстом. На телефоне четыре строки и «ещё N».
 */
export function Found({ sources, openAt = null, lang = 'ru', explain }) { // lang — язык ответа: о русском тексте закона говорим прямо
  const { t: tr } = useTranslation();
  const t = (key, params, x) => tr(key, params, x || lang); // подписи у статей — на языке хода; текст закона остаётся как есть
  const [open, setOpen] = useState(openAt); // openAt — статья, на которую сослались в ответе: открыта сразу
  const [all, setAll] = useState(false);
  return (
    <ul className={all ? 'ai-found all' : 'ai-found'} onKeyDown={(e) => { if (e.key === 'Escape' && open != null) { e.stopPropagation(); setOpen(null); } }}>
      {sources.map((s, n) => {
        const title = String(s.title || '').replace(`${s.ref} — `, ''); // движок иногда повторяет номер статьи в названии
        const label = <>{s.head ? <b>{s.head}</b> : title ? <><b>{s.ref}</b> — {title}</> : s.ref}{s.active === false && <em> ({t('cases.lawInactive')})</em>}</>;
        return (
          <li key={s.ref + n} style={{ animationDelay: `${n * 0.12}s` }}>
            {s.text ? <button type="button" aria-expanded={open === n} onClick={() => setOpen(open === n ? null : n)}>{label}</button> : label}
            {s.text && open === n && (
              <div className="ai-found-text">
                <LawBody s={s} lang={lang} explain={explain} t={t}><p lang={s.original ? 'ru' : undefined}>{s.text}</p></LawBody>
                {typeof s.edition === 'string' && s.edition && <small>{/^[\d.\-/ ]+$/.test(s.edition) ? t('ai.edition', { date: s.edition }) : s.edition}</small>}
                {lexUrl(s.url) && <a href={lexUrl(s.url)} target="_blank" rel="noopener noreferrer">{t('cases.openLex')}</a>}
              </div>
            )}
          </li>
        );
      })}
      {sources.length > 4 && !all && <li className="ai-found-more"><button type="button" onClick={() => setAll(true)}>{t('ai.foundMore', { n: sources.length - 4 })}</button></li>}
    </ul>
  );
}

/**
 * Ход работы растёт по мере сообщений сервера. at.notes — все строки «что делаю» с начала ответа (копятся),
 * поэтому новые — те, которых в журнале ещё нет; безымянный этап получает имя от первой своей строки.
 */
export const growLog = (log, at, t) => {
  const next = [...log];
  const last = () => next[next.length - 1];
  (at.notes || []).slice(log.filter((x) => x.note).length).forEach(({ stage, note }) => {
    if (last()?.stage === stage && !last().note) next[next.length - 1] = { ...last(), note };
    else next.push({ stage, t, note });
  });
  if (at.stage && last()?.stage !== at.stage) next.push({ stage: at.stage, t });
  return next;
};

/** Строки нити: настоящие действия ИИ, если он их назвал, иначе общие этапы. */
const rowsOf = (log, end, labels, lang) => {
  // ELEX называет действия по-русски; в других языках честнее показать переведённые этапы
  if (lang !== 'ru' || !log?.some((x) => x.note)) return stageTimes(log, end).map((x) => ({ ...x, label: labels[x.i] }));
  return log.filter((x) => indexOf(x.stage) >= 0).map((x, n, all) => {
    const till = all[n + 1]?.t ?? end;
    return { i: indexOf(x.stage), label: x.note || labels[indexOf(x.stage)], sec: till ? Math.max(1, Math.round((till - x.t) / 1000)) : null };
  });
};

/** Нить работы: сделанное — залитый ромб и время, текущее — живой ромб; впереди ничего не обещаем, если действия названы. */
function Steps({ rows, live, found, ahead = [], sources, lang }) {
  const { t: tr } = useTranslation();
  const t = (key, params) => tr(key, params, lang);
  const lastSearch = rows.reduce((at, r, n) => (r.i === 1 ? n : at), -1);
  return (
    <ol className="ai-trace-steps">
      {rows.map((r, n) => (
        <li key={n} className={live && n === rows.length - 1 ? 'now' : 'done'}>
          <span>{r.label}{n === lastSearch && found > 0 && ` · ${t('ai.foundLaws', { n: found })}`}</span>
          {!(live && n === rows.length - 1) && r.sec != null && <time>{clock(r.sec)}</time>}
          {n === lastSearch && sources?.length > 0 && <Found sources={sources} lang={lang} />}
        </li>
      ))}
      {ahead.map((label) => <li key={label}><span>{label}</span></li>)}
    </ol>
  );
}

/** Складная часть: высота меняется плавно, закрытое недоступно ни мыши, ни клавиатуре. */
const Fold = ({ open, id, children }) => (
  <div id={id} className={open ? 'ai-work-fold open' : 'ai-work-fold'} inert={open ? undefined : ''}><div>{children}</div></div>
);

/**
 * Пока ИИ работает: сверху одна строка — что он делает прямо сейчас, под ней нить сделанного. Строка сворачивает и разворачивает нить.
 * stage и log приходят с сервера (utils/aiStream); пока сервер этапы не сообщает, шаги показаны без «текущего».
 */
// lang — язык хода (сервер шлёт его первой строкой): ход работы на языке человека, а не интерфейса
export default function Thinking({ stage, found, files, log, sources, compact, writing = compact, understood, onWrong, lang: as, camel }) {
  const { t: tr, language } = useTranslation();
  const lang = as || language;
  const t = (key, params, x) => tr(key, params, x || lang);
  const [sec, setSec] = useState(0);
  const [open, setOpen] = useState(!compact);
  const chosen = useRef(false); // человек сам свернул или развернул — дальше не вмешиваемся
  const box = useRef(null);
  useEffect(() => { const id = setInterval(() => setSec((s) => s + 1), 1000); return () => clearInterval(id); }, []);
  // Пошёл черновик — нить сжимается в строку над ним и не уезжает под растущий текст.
  // Если человек в этот момент читает раскрытую статью, блок остаётся развёрнутым: текст из-под глаз не убираем.
  useEffect(() => { if (!chosen.current) setOpen(!compact || Boolean(box.current?.querySelector('.ai-found-text'))); }, [compact]);
  const labels = t('ai.steps');
  const rows = rowsOf(log, Date.now(), labels, lang);
  const now = rows[rows.length - 1]?.label || labels[indexOf(stage)] || t('ai.working');
  const named = lang === 'ru' && log?.some((x) => x.note);
  return (
    <div ref={box} className="ai-thinking">
      <button type="button" className="ai-thinking-now" aria-expanded={open} aria-controls="ai-work" onClick={() => { chosen.current = true; setOpen(!open); }}>
        <span className="ai-knot" aria-hidden="true"><Logo markOnly height={24} /></span>
        <b role="status"><span key={now}>{now}</span></b>
        <time aria-hidden="true">{clock(sec)}</time>
      </button>
      {understood && (
        <p className="ai-heard">
          <span role="status">{t('ai.heard', {}, langOf(understood))}: <q>{understood}</q></span>
          <button type="button" onClick={onWrong}>{t('ai.heardWrong', {}, langOf(understood))}</button>
        </p>
      )}
      <Fold open={open} id="ai-work">
        <Steps live lang={lang} rows={rows} found={found} sources={sources} ahead={named ? [] : labels.slice(rows.length ? rows[rows.length - 1].i + 1 : 0)} />
      </Fold>
      {!writing && sec >= 5 && <small>{sec >= 90 ? t('ai.longer') : t(files ? 'ai.usualFiles' : 'ai.usual')}</small>}
      {camel && <CamelSeat show={!writing} keep />}
    </div>
  );
}

/** Над готовым ответом: одна строка «Ход работы · 0:42», по нажатию — та же нить с временем каждого действия. */
export function Trace({ trace, lang: as }) {
  const { t: tr, language } = useTranslation();
  const lang = as || language;
  const t = (key, params) => tr(key, params, lang);
  const [open, setOpen] = useState(false);
  const rows = rowsOf(trace.log, trace.end, t('ai.steps'), lang);
  if (!rows.length) return null;
  return (
    <div className="ai-trace">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{t('ai.traceDone', { time: clock(Math.max(1, Math.round((trace.end - trace.t0) / 1000))) })}</button>
      <Fold open={open}><Steps rows={rows} found={trace.found} lang={lang} /></Fold>
    </div>
  );
}

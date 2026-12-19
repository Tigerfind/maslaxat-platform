import React, { useEffect, useRef, useState } from 'react';
import Logo from '../../components/Brand/Logo';
import { useTranslation } from '../../i18n';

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
export function Found({ sources, openAt = null }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(openAt); // openAt — статья, на которую сослались в ответе: открыта сразу
  const [all, setAll] = useState(false);
  return (
    <ul className={all ? 'ai-found all' : 'ai-found'} onKeyDown={(e) => { if (e.key === 'Escape' && open != null) { e.stopPropagation(); setOpen(null); } }}>
      {sources.map((s, n) => {
        const label = <>{s.title ? <><b>{s.ref}</b> — {s.title}</> : s.ref}{s.active === false && <em> ({t('cases.lawInactive')})</em>}</>;
        return (
          <li key={s.ref + n} style={{ animationDelay: `${n * 0.12}s` }}>
            {s.text ? <button type="button" aria-expanded={open === n} onClick={() => setOpen(open === n ? null : n)}>{label}</button> : label}
            {s.text && open === n && (
              <div className="ai-found-text">
                <p>{s.text}</p>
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

/** Список этапов: пройденный — с галочкой и временем, текущий — с ромбом, остальные приглушены. */
function Steps({ times, at, found, all, sources }) {
  const { t } = useTranslation();
  const labels = t('ai.steps');
  return (
    <ol className="ai-trace-steps">
      {STAGES.map((k, i) => ({ k, i, time: times.find((x) => x.i === i) })).filter((s) => all || s.time).map(({ k, i, time }) => (
        <li key={k} className={at < 0 ? undefined : i < at ? 'done' : i === at ? 'now' : undefined}>
          <span>{labels[i]}{k === 'search' && found > 0 && ` · ${t('ai.foundLaws', { n: found })}`}</span>
          {i < at && time?.sec != null && <time>{clock(time.sec)}</time>}
          {k === 'search' && sources?.length > 0 && <Found sources={sources} />}
        </li>
      ))}
    </ol>
  );
}

/**
 * Пока ИИ работает: что уже сделано, что идёт сейчас и что дальше — чтобы ожидание не выглядело зависанием.
 * stage и log приходят с сервера (utils/aiStream); пока сервер этапы не сообщает, шаги показаны без «текущего».
 */
export default function Thinking({ stage, found, files, log, sources, compact }) {
  const { t } = useTranslation();
  const [sec, setSec] = useState(0);
  const [unfolded, setUnfolded] = useState(false);
  const box = useRef(null);
  useEffect(() => { const id = setInterval(() => setSec((s) => s + 1), 1000); return () => clearInterval(id); }, []);
  // Пошёл черновик — этапы сжимаются в строку над ним и не уезжают под растущий текст; нажатие разворачивает их обратно.
  // Если человек в этот момент читает раскрытую статью, блок остаётся развёрнутым: текст из-под глаз не убираем.
  useEffect(() => { if (compact) setUnfolded(Boolean(box.current?.querySelector('.ai-found-text'))); }, [compact]);
  const open = !compact || unfolded;
  return (
    // один и тот же элемент в обоих видах: счётчик времени и раскрытая статья переживают появление черновика
    <details ref={box} className={compact ? 'ai-thinking ai-thinking-fold' : 'ai-thinking'} open={open}>
      <summary onClick={(e) => { e.preventDefault(); if (compact) setUnfolded(!unfolded); }} tabIndex={compact ? 0 : -1} aria-expanded={compact ? open : undefined}>
        <span className="ai-knot" aria-hidden="true"><Logo markOnly height={24} /></span>
        <b role="status">{compact ? (t('ai.steps')[indexOf(stage)] || t('ai.working')) : t('ai.working')}</b>
        {compact && found > 0 && <span>· {t('ai.foundLaws', { n: found })}</span>}
        <time aria-hidden="true">{clock(sec)}</time>
      </summary>
      <Steps all times={stageTimes(log, Date.now())} at={indexOf(stage)} found={found} sources={sources} />
      {!compact && <small>{sec >= 60 ? t('ai.longer') : t(files ? 'ai.usualFiles' : 'ai.usual')}</small>}
    </details>
  );
}

/** Над готовым ответом: одна строка «Ход работы · 0:42», по нажатию — те же этапы с временем каждого. */
export function Trace({ trace }) {
  const { t } = useTranslation();
  const times = stageTimes(trace.log, trace.end);
  if (!times.length) return null;
  return (
    <details className="ai-trace">
      <summary>{t('ai.traceDone', { time: clock(Math.max(1, Math.round((trace.end - trace.t0) / 1000))) })}</summary>
      <Steps times={times} at={STAGES.length} found={trace.found} />
    </details>
  );
}

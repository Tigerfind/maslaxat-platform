import React, { useEffect, useState } from 'react';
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
          {/* что именно нашёл — текстом (в потоке нет id статьи); на телефоне четыре строки и «ещё N» */}
          {k === 'search' && sources?.length > 0 && (
            <ul className="ai-found">
              {sources.map((s, n) => <li key={s.ref + n} style={{ animationDelay: `${n * 0.12}s` }}>{s.title ? <><b>{s.ref}</b> — {s.title}</> : s.ref}</li>)}
              {sources.length > 4 && <li className="ai-found-more">{t('ai.foundMore', { n: sources.length - 4 })}</li>}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * Пока ИИ работает: что уже сделано, что идёт сейчас и что дальше — чтобы ожидание не выглядело зависанием.
 * stage и log приходят с сервера (utils/aiStream); пока сервер этапы не сообщает, шаги показаны без «текущего».
 */
export default function Thinking({ stage, found, files, log, sources }) {
  const { t } = useTranslation();
  const [sec, setSec] = useState(0);
  useEffect(() => { const id = setInterval(() => setSec((s) => s + 1), 1000); return () => clearInterval(id); }, []);
  return (
    <div className="ai-thinking">
      <span className="ai-knot" aria-hidden="true"><Logo markOnly height={24} /></span>
      <div>
        <p><b role="status">{t('ai.working')}</b><time aria-hidden="true">{clock(sec)}</time></p>
        <Steps all times={stageTimes(log, Date.now())} at={indexOf(stage)} found={found} sources={sources} />
        <small>{sec >= 60 ? t('ai.longer') : t(files ? 'ai.usualFiles' : 'ai.usual')}</small>
      </div>
    </div>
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

import React, { useEffect, useState } from 'react';
import Logo from '../../components/Brand/Logo';
import { useTranslation } from '../../i18n';

const STAGES = ['read', 'search', 'write', 'check'];
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Пока ИИ работает: что он делает и сколько уже прошло, чтобы ожидание не выглядело зависанием.
 * stage приходит с сервера (utils/aiStream); пока сервер этапы не сообщает, шаги показаны без «текущего» — не выдумываем.
 */
export default function Thinking({ stage, found, files }) {
  const { t } = useTranslation();
  const [sec, setSec] = useState(0);
  useEffect(() => { const id = setInterval(() => setSec((s) => s + 1), 1000); return () => clearInterval(id); }, []);
  const at = STAGES.indexOf(stage === 'translate' ? 'check' : stage);
  const labels = t('ai.steps');
  return (
    <div className="ai-thinking">
      <span className="ai-knot" aria-hidden="true"><Logo markOnly height={24} /></span>
      <div>
        <p>
          {/* key: подпись сменилась — мягко проявляется, а не подменяется рывком */}
          <b key={at} role="status">{at >= 0 ? labels[at] : t('ai.working')}</b>
          {found > 0 && <span> · {t('ai.foundLaws', { n: found })}</span>}
          <time aria-hidden="true">{clock(sec)}</time>
        </p>
        {/* та же нить стадий, что у консультаций: пройденное сплошной, вокруг текущего петля, дальше пунктир */}
        <ol className="thread-stages">
          {STAGES.map((k, i) => (
            <li key={k} className={at < 0 ? undefined : i < at ? 'done' : i === at ? 'now' : undefined}>
              {i === at && <i aria-hidden="true" />}
              {/* под ромбом одно слово: полная фраза стоит выше, а длинные узбекские подписи ломали строку */}
              <span>{t('ai.stepsShort')[i]}</span>
            </li>
          ))}
        </ol>
        <small>{sec >= 60 ? t('ai.longer') : t(files ? 'ai.usualFiles' : 'ai.usual')}</small>
      </div>
    </div>
  );
}

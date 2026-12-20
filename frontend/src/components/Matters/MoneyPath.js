import React from 'react';
import { useTranslation } from '../../i18n';

/** Как проходят деньги, по шагам на нити: клиенту — как заплатить, юристу — как получить. Свёрнуто, чтобы не мешало тем, кто уже знает. */
export default function MoneyPath({ lawyer = false }) {
  const { t } = useTranslation();
  const steps = t(lawyer ? 'money.get' : 'money.pay');
  return (
    <details className="console-fold padded money-path no-print">
      <summary>{t(lawyer ? 'money.getTitle' : 'money.payTitle')}</summary>
      <ol>{(Array.isArray(steps) ? steps : []).map(([title, note]) => <li key={title}><b>{title}</b><span>{note}</span></li>)}</ol>
    </details>
  );
}

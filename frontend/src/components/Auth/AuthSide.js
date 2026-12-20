import React from 'react';
import Logo from '../Brand/Logo';
import PathLine from '../Thread/PathLine';
import { useTranslation } from '../../i18n';

/** Что человек получит за дверью: клиенту — путь от вопроса до юриста, юристу — три коротких обещания кабинета. */
export default function AuthSide({ lawyer, className = 'login-side' }) {
  const { t } = useTranslation();
  const points = t('landing.lawyerPoints');
  return (
    <aside className={className}>
      <a href="/" aria-label="eMaslaXat"><Logo height={36} tile={lawyer} /></a>
      <h1>{t(lawyer ? 'landing.forLawyersTitle' : 'landing.heroTitle')}</h1>
      {lawyer
        ? <ul>{(Array.isArray(points) ? points : []).slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
        : <PathLine step={0} />}
    </aside>
  );
}

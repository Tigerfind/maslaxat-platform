import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import './aiconsent.css';

/** Один экран перед первым вопросом elɘx в приложении: что уходит, кому и зачем. Без «Согласен» запрос не уходит. */
export default function AiConsent() {
  const { t } = useTranslation();
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    const ask = (e) => setAnswer(() => e.detail);
    window.addEventListener('ai-consent:ask', ask);
    return () => window.removeEventListener('ai-consent:ask', ask);
  }, []);
  if (!answer) return null;
  const done = (yes) => { setAnswer(null); answer(yes); };
  return (
    <div className="ai-consent" role="dialog" aria-modal="true" aria-labelledby="ai-consent-title">
      <h2 id="ai-consent-title">{t('aiConsent.title')}</h2>
      <dl>
        <dt>{t('aiConsent.whatH')}</dt><dd>{t('aiConsent.what')}</dd>
        <dt>{t('aiConsent.whoH')}</dt><dd>{t('aiConsent.who')}<span>{t('aiConsent.whoMaybe')}</span></dd>
        <dt>{t('aiConsent.whyH')}</dt><dd>{t('aiConsent.why')}</dd>
      </dl>
      <p className="ai-consent-note">{t('aiConsent.note')} <Link to="/privacy" onClick={() => done(false)}>{t('aiConsent.policy')}</Link></p>
      <div className="ai-consent-actions">
        <button type="button" onClick={() => done(true)}>{t('aiConsent.yes')}</button>
        <button type="button" className="ai-consent-no" onClick={() => done(false)}>{t('aiConsent.no')}</button>
      </div>
    </div>
  );
}

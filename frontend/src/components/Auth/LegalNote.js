import React from 'react';
import { useTranslation } from '../../i18n';

/** Согласие одной строкой рядом с кнопкой: нажал — принял; сервер записывает версию и время. */
export default function LegalNote({ line = 'register.acceptLine' }) {
  const { t } = useTranslation();
  return (
    <p className="login-legal">
      {t(line)} <a href="/terms" target="_blank" rel="noopener noreferrer">{t('register.terms')}</a> {t('register.and')} <a href="/privacy" target="_blank" rel="noopener noreferrer">{t('register.privacy')}</a>
    </p>
  );
}

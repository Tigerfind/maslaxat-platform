import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import AuthSide from '../../components/Auth/AuthSide';
import { meetLogo } from '../../components/Brand/Logo';
import useCabinetLook from '../../hooks/useCabinetLook';

/** Первый экран приложения: кто вы и что здесь будет. «Я юрист» переводит экран из светлого в тёмный — таким же станет и кабинет. */
export default function WelcomePage() {
  const { t } = useTranslation();
  const [lawyer, setLawyer] = useState(false);
  useCabinetLook(lawyer);
  const q = lawyer ? '?role=lawyer' : '';
  return (
    <div className="login-page welcome">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>
      <AuthSide key={lawyer} lawyer={lawyer} className="login-side welcome-say" />
      <div className="welcome-do">
        <div role="radiogroup" aria-label={t('register.stepRoleTitle')} className="login-roles">
          {[false, true].map((value) => <button key={String(value)} type="button" role="radio" aria-checked={lawyer === value} onClick={() => { setLawyer(value); meetLogo(); }}>{t(value ? 'register.iAmLawyer' : 'register.iNeedHelp')}</button>)}
        </div>
        <Link className="login-submit" to={`/register${q}`}>{t('register.create')}</Link>
        <Link className="login-ghost" to={`/login${q}`}>{t('register.haveAccount')}</Link>
      </div>
    </div>
  );
}

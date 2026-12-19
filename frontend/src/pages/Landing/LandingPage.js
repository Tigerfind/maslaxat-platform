import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import LawAsk from './LawAsk';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';
import Rule45 from '../../components/UI/Rule45';
import { ghostBtn, goldBtn } from '../../components/Client/caseUi';
import { WhySection, ConsultationRoute, ThemeGloss, LivePath, HeroShot, useExtraFaq } from './LandingExtras';

// Раздел: заголовок слева, содержание справа; на телефоне — друг под другом (.land-sec в glass.css).
const Section = ({ id, title, children }) => (
  <section id={id} className="land-sec">
    <h2>{title}</h2>
    <div>{children}</div>
  </section>
);

/** Публичная главная в дизайне кабинета клиента («Нить»): путь человека одной нитью, без тарифов. */
const LandingPage = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const arr = (key) => { const v = t(`landing.${key}`); return Array.isArray(v) ? v : []; };
  const goRegister = (role) => navigate(`/register?role=${role}`);
  const extraFaq = useExtraFaq();

  const navLinks = [
    { href: '#how', label: t('landing.navHow') },
    { href: '#features', label: t('landing.navFeatures') },
    { href: '#for-lawyers', label: t('landing.navForLawyers') },
    { href: '#faq', label: t('landing.navFaq') },
    { href: '/calculator', label: t('calc.landingLink') },
  ];

  return (
    <div className="land">
      <header className="land-head">
        <div className="land-wrap">
          <Logo height={32} light />
          <nav aria-label={t('landing.navHow')}>{navLinks.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}</nav>
          <div className="land-actions">
            <span className="land-lang"><LanguageSwitcher variant="dropdown" /></span>
            <ThemeGloss />
            <button type="button" onClick={() => navigate('/login')} style={{ ...ghostBtn, border: 'none' }}>{t('landing.login')}</button>
            <button type="button" onClick={() => navigate('/register')} style={goldBtn}>{t('landing.register')}</button>
          </div>
        </div>
      </header>

      <main className="land-wrap">
        <div className="land-hero">
          <h1>{t('landing.heroTitle')}</h1>
          <p>{t('landing.heroSubtitle')}</p>
          <div className="land-path"><LivePath /></div>
          <LawAsk />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <button type="button" style={ghostBtn} onClick={() => goRegister('client')}>{t('landing.ctaClient')}</button>
            <Link to="/calculator" style={{ ...ghostBtn, textDecoration: 'none' }}>{t('calc.landingLink')}</Link>
          </div>
          <HeroShot />
        </div>

        <WhySection />

        <Section id="how" title={t('landing.howTitle')}>
          <div className="on-thread">
            {arr('steps').map((s) => (
              <div key={s.title}>
                <h3>{s.title}</h3>
                <p>{s.desc}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section id="features" title={t('landing.featuresTitle')}>
          <dl className="land-list">
            {arr('features').map((f) => (
              <div key={f.title}>
                <dt>{f.title}</dt>
                <dd>{f.desc}</dd>
              </div>
            ))}
          </dl>
          <p className="land-note">{t('landing.directionsTitle')}: {arr('specializations').join(' · ')}</p>
        </Section>

        {/* Блок юристам — в цветах их кабинета («Пульт»): графит и янтарь */}
        <section id="for-lawyers" className="land-console">
          <h2>{t('landing.forLawyersTitle')}</h2>
          <p>{t('landing.forLawyersText')}</p>
          <ul>{arr('lawyerPoints').map((x) => <li key={x}>{x}</li>)}</ul>
          <ConsultationRoute />
          <button type="button" onClick={() => goRegister('lawyer')}>{t('landing.forLawyersCta')}</button>
        </section>

        <Section id="faq" title={t('landing.faqTitle')}>
          <div className="land-faq">
            {[...arr('faq'), ...extraFaq].map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </Section>
      </main>

      <Rule45 style={{ marginTop: 48, color: 'var(--border-strong)' }} />
      <footer className="land-wrap land-foot">
        <div>
          <strong>eMaslaXat</strong>
          <p>{t('landing.footerAbout')}</p>
        </div>
        <div>
          <span>support@maslaxat.uz · Telegram: @maslaxat_support</span>
          <nav>
            <a href="/calculator">{t('calc.landingLink')}</a>
            <a href="/terms">{t('landing.terms')}</a>
            <a href="/privacy">{t('landing.privacy')}</a>
            <a href="/refund-policy">{t('landing.refunds')}</a>
          </nav>
          <span className="land-lang-foot"><LanguageSwitcher variant="dropdown" /></span>
          <small>© 2026 eMaslaXat — {t('landing.rights')}</small>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;

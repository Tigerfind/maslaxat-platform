import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import clientService from '../../services/clientService';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import ScriptHint from '../../components/ScriptHint';
import Logo from '../../components/Brand/Logo';
import Icon from '../../components/UI/Icon';
import { useTranslation } from '../../i18n';
import { latinize } from '../../utils/uzLatin';
import { pendingGuest, saveGuest } from '../../utils/guestAsk';
import { rememberPath } from '../../utils/returnPath';
import { specLabel } from '../../utils/specLabel';
import TEXT, { FIRST_LAWS } from './homeText';
import './home.css';

const GuestAnswer = lazy(() => import('./GuestAnswer'));
const GUEST_MAX = 600; // столько знаков сервер принимает без входа; длиннее — сразу в кабинет
const fill = (s, values) => s.replace(/\{(\w)\}/g, (_, k) => values[k]);
const sum = (n) => Number(n).toLocaleString('ru-RU');

const STEP_ICONS = ['chat', 'folder', 'video', 'clock'];
const STEP_SHOTS = ['ai', 'case', 'lawyers', 'overview'];
const DESK_ICONS = ['video', 'document', 'eye', 'clock', 'calendar'];

/** Публичная главная: вопрос слева, прошитое нитью дело со статьями справа, ниже путь дела и пульт юриста. */
const HomePage = () => {
  const navigate = useNavigate();
  const { t, language, getCurrentLanguage } = useTranslation();
  const raw = TEXT[language] || TEXT.ru;
  const x = getCurrentLanguage().code === 'uzl' ? latinize(raw) : raw;

  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  useEffect(() => {
    const el = document.documentElement;
    const prev = el.getAttribute('data-theme');
    el.setAttribute('data-theme', dark ? 'dark' : 'light');
    // уходя с главной, возвращаем тему, которую выставил кабинет или страница входа
    return () => (prev ? el.setAttribute('data-theme', prev) : el.removeAttribute('data-theme'));
  }, [dark]);
  const toggleTheme = () => { localStorage.setItem('theme', dark ? 'light' : 'dark'); setDark(!dark); };
  const shot = (name) => `/home/${name}-${dark ? 'dark' : 'light'}.jpg`;
  const phoneShot = (name) => shot(`${name}-phone`); // на телефоне — телефонный экран, иначе текст на снимке не прочесть

  const [text, setText] = useState('');
  const [sheet, setSheet] = useState({ q: null, laws: FIRST_LAWS }); // q: null — первый пример
  const [state, setState] = useState({}); // { loading } | { note, stale }; stale — на листе ещё прошлый вопрос
  const [can, setCan] = useState({});
  useEffect(() => { api.get('/system/capabilities').then(({ data }) => setCan(data)).catch(() => {}); }, []);
  const off = can.laws === false; // на сервере нет базы законов: вопрос сразу едет к ИИ через вход

  const [people, setPeople] = useState({ lawyers: [], priceRange: null }); // настоящие проверенные юристы; никого — блока нет
  useEffect(() => { api.get('/lawyers/featured', { params: { limit: 4 } }).then(({ data }) => { if (Array.isArray(data.lawyers)) setPeople(data); }).catch(() => {}); }, []);
  const range = people.lawyers.length ? people.priceRange : null;
  const years = (n) => (language === 'uz' ? `${n} ${getCurrentLanguage().code === 'uzl' ? 'yil' : 'йил'}` : new Intl.NumberFormat(language, { style: 'unit', unit: 'year', unitDisplay: 'long' }).format(n));

  const input = useRef(null);
  const paper = useRef(null);
  const asked = useRef(0);

  // Текст едет через вход в форму дела: см. маршрут start в App.js и NewCase
  const goOn = (question) => {
    if (question) sessionStorage.setItem('caseDraft', question);
    navigate('/register?role=client');
  };

  // Разбор без входа. Готовый ответ остаётся и после обновления страницы: второй за день сервер не даст
  const [guest, setGuest] = useState(() => { const g = pendingGuest(); return g?.answer ? g : null; }); // { question, stage } | { question, answer } | { question, failed: код }
  const answerBox = useRef(null);
  const working = Boolean(guest && !guest.answer && !guest.failed);
  const stop = useRef(null);
  useEffect(() => () => stop.current?.abort(), []);
  const calm = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const showAnswer = () => answerBox.current?.scrollIntoView?.({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  useEffect(() => { if (working) showAnswer(); }, [working]); // eslint-disable-line react-hooks/exhaustive-deps
  const analyse = async (question) => {
    if (working) return;
    if (question.length > GUEST_MAX) { goOn(question); return; }
    if (guest?.answer && guest.question === question) { showAnswer(); return; }
    stop.current = new AbortController();
    setGuest({ question });
    try {
      const answer = await clientService.aiChat.askGuest(question, (stage) => setGuest({ question, stage }), stop.current.signal);
      setGuest({ question, answer });
      saveGuest({ question, answer, claim: answer.claim });
    } catch (err) {
      if (stop.current.signal.aborted) return;
      setGuest({ question, failed: err.response?.data?.code || 'AI_UNAVAILABLE' });
    }
  };
  const keep = () => {
    if (!guest.answer.claim) { goOn(guest.question); return; }
    sessionStorage.removeItem('caseDraft'); // прежний вопрос не должен встать на место этого
    navigate('/register?role=client');
  };
  const book = () => { rememberPath('/lawyers'); navigate('/login'); };

  const find = async (shown, query) => {
    const id = asked.current += 1;
    setState({ loading: true });
    try {
      const laws = (await clientService.cabinet.searchLaws(query.slice(0, 1500))).slice(0, 2);
      if (id !== asked.current) return; // человек уже спросил другое
      setSheet({ q: shown, laws });
      setState({});
      if (window.innerWidth <= 900) paper.current?.scrollIntoView?.({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
    } catch (err) {
      if (id === asked.current) setState({ note: err.response?.data?.error || t('cases.askError'), stale: true });
    }
  };
  const submit = (e) => {
    e.preventDefault();
    const q = text.trim();
    if (q.length < 10) { setState({ note: x.short, stale: true }); input.current?.focus(); return; }
    if (off) goOn(q); else find(q, q);
  };
  const example = ([, question, ru]) => { setText(question); if (off) input.current?.focus(); else find(question, ru); };

  const [step, setStep] = useState(0);

  return (
    <div className="home">
      <header className="home-wrap home-top">
        <Logo height={32} light={!dark} />
        <nav aria-label={x.nav[0]}>
          {['#path', '#lawyers', '#money'].map((href, i) => <a key={href} href={href}>{x.nav[i]}</a>)}
        </nav>
        <div className="home-actions">
          <LanguageSwitcher short />
          <button type="button" className="home-theme" onClick={toggleTheme} aria-label={x.theme} title={x.theme} aria-pressed={dark}><Icon name={dark ? 'sun' : 'moon'} /></button>
          <Link to="/login">{x.login}</Link>
          <Link to="/register" className="home-go">{x.register}</Link>
        </div>
      </header>

      <main className="home-wrap">
        <div className="home-hero">
          <div>
            <h1>{t('landing.heroTitle')}</h1>
            <p className="home-lead">{x.lead}</p>
            <form className="home-ask" onSubmit={submit}>
              <input ref={input} id="home-q" value={text} onChange={(e) => setText(e.target.value)} placeholder={x.label} aria-label={x.label} aria-describedby="home-note" maxLength={5000} autoComplete="off" />
              <button type="submit" className="home-go" disabled={state.loading}>{state.loading ? t('cases.askLoading') : off ? x.ask : x.find} <Icon name="forward" /></button>
            </form>
            <p className="home-eg">{x.eg}{x.examples.map((ex) => <button key={ex[0]} type="button" onClick={() => example(ex)}>{ex[0]}</button>)}</p>
            <p className="home-note home-ai">{t('aiConsent.guest')} {t('aiConsent.note')} <Link to="/privacy">{t('aiConsent.policy')}</Link></p>
            <p id="home-note" className="home-note" role="status">{state.note}</p>
            <ScriptHint text={text} />
          </div>

          <div className={`home-file${state.stale ? ' home-stale' : ''}`} ref={paper} aria-busy={Boolean(state.loading)}>
            <i /><i />
            <section>
              <small>{sheet.laws.length ? x.found : x.yours}</small>
              <h2>{sheet.q || x.examples[0][1]}</h2>
              {sheet.laws.map((law) => (
                <article key={law.ref}>
                  <span className="home-cite">{law.ref}</span>
                  <h3>{law.title}</h3>
                  <p>{law.text}</p>
                  {law.url && <a href={law.url} target="_blank" rel="noopener noreferrer">{x.full}</a>}
                </article>
              ))}
              {language !== 'ru' && sheet.laws.length > 0 && <small>{t('cases.lawInRussian')}</small>}
              {!sheet.laws.length && <p className="home-none" role="status">{x.none}</p>}
              <button type="button" onClick={() => analyse(sheet.q || x.examples[0][1])} disabled={working}>{x.analyse} <Icon name="forward" /></button>
            </section>
            <svg viewBox="0 0 60 420" aria-hidden="true">
              {[48, 126, 204, 282].map((y) => <circle key={y} cx="24" cy={y} r="4" />)}
              <path d="M24 48V126M24 204V282" /><path className="home-back" d="M24 126V204" />
              <path d="M24 282c-9 3-12 12-5 16s14-3 9-10c-3-5-9-3-8 3" />
              <path key={sheet.q} className="home-tail" pathLength="1" d="M22 292c-14 22-30 40-26 70s24 34 18 58" />
            </svg>
          </div>
        </div>

        {guest && (
          <section className="home-answer" ref={answerBox} aria-busy={working}>
            <h2>{guest.question}</h2>
            {guest.failed ? (
              <div role="alert">
                <p className="home-lead">{x.down}{guest.failed === 'GUEST_LIMIT' && <>. {x.cabinet}</>}</p>
                <button type="button" className="home-go" onClick={book}>{x.book} <Icon name="forward" /></button>
                {guest.failed === 'GUEST_LIMIT' && <button type="button" className="home-text" onClick={() => goOn(guest.question)}>{x.register}</button>}
              </div>
            ) : <Suspense fallback={null}><GuestAnswer stage={guest.stage} answer={guest.answer} onSave={keep} saveLabel={x.save} replyLabel={x.reply} /></Suspense>}
          </section>
        )}

        {people.lawyers.length > 0 && (
          <section className="home-sec">
            <h2>{x.people}</h2>
            <ul className="home-people">
              {people.lawyers.map((l) => (
                <li key={l.id}>
                  <Link to={`/lawyers/${l.id}`} onClick={() => rememberPath(`/lawyers/${l.id}`)}>
                    <img src={l.avatar} alt="" width="240" height="240" loading="lazy" decoding="async" />
                    <b>{l.name}</b>
                    <span>{specLabel(t, l.specialization)}</span>
                    {l.experience > 0 && <span>{fill(x.exp, { n: years(l.experience) })}</span>}
                    <span className="home-cite">{fill(x.from, { n: sum(l.price) })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="path" className="home-sec">
          <h2>{x.pathTitle}</h2>
          <p className="home-lead">{x.pathNote}</p>
          <div className="home-path">
            <figure>
              <div className="home-frames">
                {STEP_SHOTS.map((name, i) => (
                  <picture key={name} aria-hidden={i !== step} className={i === step ? 'on' : undefined}>
                    <source media="(max-width: 600px)" srcSet={phoneShot(name)} />
                    <img src={shot(name)} alt={x.steps[i][3]} loading="lazy" decoding="async" />
                  </picture>
                ))}
              </div>
              <figcaption>{x.demo}</figcaption>
            </figure>
            <ol>
              {x.steps.map(([title, desc, price], i) => (
                <li key={title}>
                  <button type="button" aria-pressed={i === step} onClick={() => setStep(i)} onFocus={() => setStep(i)}>
                    <span className="home-node"><Icon name={STEP_ICONS[i]} /></span>
                    <b>{title}</b>
                    <span>{desc}</span>
                    <span className="home-cite">{price}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Блок юристам — в цветах их кабинета («Пульт»): графит и янтарь */}
        <section id="lawyers" className="home-sec home-desk">
          <h2>{x.deskTitle}</h2>
          <p className="home-lead">{x.deskLead}</p>
          <picture>
            <source media="(max-width: 600px)" srcSet="/home/desk-phone.jpg" width="585" height="660" />
            <img src="/home/desk.jpg" alt={x.deskAlt} width="1074" height="400" loading="lazy" decoding="async" />
          </picture>
          <ul>
            {x.desk.map(([title, note], i) => <li key={title}><Icon name={DESK_ICONS[i]} /><div><b>{title}</b><span>{note}</span></div></li>)}
          </ul>
          <Link to="/register?role=lawyer">{x.deskCta} <Icon name="forward" /></Link>
        </section>

        <section id="money" className="home-sec">
          <h2>{x.moneyTitle}</h2>
          <div className="home-cols">
            <div><h3>{x.free}</h3><ul>{x.freeList.map((s) => <li key={s}>{s}</li>)}<li><Link to="/calculator">{x.calc}</Link></li></ul></div>
            <div><h3>{x.paid}</h3><ul>{x.paidList.map((s, i) => <li key={s}>{s}{i === 0 && range && ` ${fill(range.min === range.max ? x.same : x.range, { a: sum(range.min), b: sum(range.max) })}`}</li>)}</ul></div>
          </div>
        </section>

        <section className="home-sec home-faq">
          <h2>{x.faqTitle}</h2>
          {x.faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </section>

        <section className="home-sec home-end">
          <h2>{x.endTitle}</h2>
          <button type="button" className="home-go" onClick={() => { input.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }}>{x.ask} <Icon name="forward" /></button>
        </section>
      </main>

      <footer className="home-wrap home-foot">
        <p>{t('landing.footerAbout')}</p>
        <nav>
          <a href="/terms">{t('landing.terms')}</a>
          <a href="/privacy">{t('landing.privacy')}</a>
          <a href="/refund-policy">{t('landing.refunds')}</a>
        </nav>
        {can.support?.email && <a href={`mailto:${can.support.email}`}>{can.support.email}</a>}
        <button type="button" className="home-theme-foot" onClick={toggleTheme} aria-pressed={dark}><Icon name={dark ? 'sun' : 'moon'} />{x.theme}</button>
        <small>© 2026 eMaslaXat — {t('landing.rights')}</small>
      </footer>
    </div>
  );
};

export default HomePage;

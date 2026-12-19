import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import clientService from '../../services/clientService';
import LawSources from '../../components/LawSources';
import { useTranslation } from '../../i18n';
import ScriptHint from '../../components/ScriptHint';
import { ghostBtn, goldBtn } from '../../components/Client/caseUi';

/** Первый экран: человек описывает беду и сразу видит свои статьи закона, без регистрации. */
const LawAsk = () => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [state, setState] = useState({}); // { loading } | { laws } | { error }

  const [off, setOff] = useState(false); // на сервере нет базы законов
  const [stats, setStats] = useState(null); // честный размер базы законов; молчит сервер — строки нет
  useEffect(() => { api.get('/laws/stats').then(({ data }) => setStats(data)).catch(() => {}); }, []);
  useEffect(() => { api.get('/system/capabilities').then(({ data }) => setOff(data.laws === false)).catch(() => {}); }, []);

  const find = async (e, query = text) => {
    e?.preventDefault();
    setState({ loading: true });
    try {
      setState({ laws: (await clientService.cabinet.searchLaws(query.trim().slice(0, 1500))).slice(0, 3) });
    } catch (err) {
      setState({ error: err.response?.data?.error || t('cases.askError') });
    }
  };
  // Текст едет через вход в форму дела: см. маршрут dashboard в App.js и NewCase
  const continueWithCase = (path) => {
    sessionStorage.setItem('caseDraft', text.trim());
    navigate(path);
  };
  const ready = text.trim().length >= 10 && !state.loading;
  const examples = t('cabinet.firstExamples');

  const count = stats?.articles || stats?.fragments;
  const size = count ? t(stats.articles ? 'landing.statsArticles' : 'landing.statsFragments', { n: Number(count).toLocaleString(language === 'en' ? 'en-US' : 'ru-RU') }) : '';
  const updated = stats?.updatedAt ? new Date(stats.updatedAt).toLocaleDateString(language, { day: 'numeric', month: 'long' }) : '';

  if (off) return null;
  return (
    <div style={{ maxWidth: 680, margin: '0 auto 28px', textAlign: 'left' }}>
      <form onSubmit={find} style={{ padding: 'clamp(16px, 3vw, 22px)', background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', boxShadow: 'var(--card-shadow)' }}>
        <label>
          <span style={{ display: 'block', marginBottom: 8, fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>{t('cases.askLabel')}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={5000} placeholder={t('cases.textPlaceholder')}
            style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', padding: '12px 14px', fontFamily: 'inherit', fontSize: 16, lineHeight: 1.5, color: 'var(--text)', background: 'var(--canvas)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }} />
        </label>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 12 }}>
          <button type="submit" disabled={!ready} style={{ ...goldBtn, opacity: ready ? 1 : 0.55, cursor: ready ? 'pointer' : 'default' }}>{t(state.loading ? 'cases.askLoading' : 'cases.askSubmit')}</button>
          <span style={{ fontSize: 13, color: 'var(--text2)' }}>{t('cases.askFree')}</span>
          <ScriptHint text={text} />
        </div>
      </form>
      {/* Примеры: нажатие подставляет вопрос и сразу ищет настоящие статьи — видно, что получится */}
      {!state.laws && !state.loading && <p className="ask-examples">{t('cases.askTry')} {(Array.isArray(examples) ? examples : []).slice(0, 3).map((x) => <button key={x} type="button" onClick={() => { setText(x); find(null, x); }}>{x}</button>)}</p>}
      {size && !state.laws && <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--text3)' }}>{size}{updated && ` · ${t('landing.statsUpdated', { date: updated })}`}</p>}
      {state.error && <p role="alert" style={{ margin: '12px 0 0', fontSize: 14, color: 'var(--error)' }}>{state.error}</p>}
      {state.laws && (
        <div style={{ marginTop: 16, animation: 'fadeUp 0.35s ease both' }}>
          <p role="status" style={{ margin: '0 0 10px', fontSize: 14, lineHeight: 1.5, color: 'var(--text2)' }}>{t(state.laws.length ? 'cases.askFound' : 'cases.askEmpty')}</p>
          <LawSources sources={state.laws} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
            <button type="button" onClick={() => continueWithCase('/register?role=client')} style={goldBtn}>{t('cases.askContinue')}</button>
            <button type="button" onClick={() => continueWithCase('/login')} style={ghostBtn}>{t('cases.askLogin')}</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default LawAsk;

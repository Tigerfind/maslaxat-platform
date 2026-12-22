import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { ForumOutlined, PersonSearchOutlined } from '../UI/iconSet';
import { toast } from 'react-toastify';
import AILimitUpsell from '../AILimitUpsell';
import BookingModal from '../BookingModal';
import LawSources from '../LawSources';
import { SkeletonLine } from '../UI/Skeleton';
import Rule45 from '../UI/Rule45';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import AnalysisProgress from './AnalysisProgress';
import CostForecast from '../Matters/CostForecast';
import CaseChain from './CaseChain';
import CaseInput from './CaseInput';
import useWords from './useWords';
import { POSITION_COLOR, RISK_COLOR, card, ghostBtn, goldBtn } from './caseUi';
import { useBookingOpen } from '../../utils/booking';

export const LEVELS = ['high', 'medium', 'low'];
const text2 = { margin: 0, fontSize: 15, lineHeight: 1.65, color: 'var(--text2)', overflowWrap: 'anywhere' };

export const Section = ({ title, note, children }) => (
  <section style={{ ...card, padding: 'clamp(18px, 3vw, 26px)', marginBottom: 16 }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 16 }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500, color: 'var(--text)' }}>{title}</h2>
      {note && <span style={{ fontSize: 13, color: 'var(--text2)' }}>{note}</span>}
    </div>
    {children}
  </section>
);

// Цитата из документа человека подчёркнута цветом риска, как ручкой на полях договора
export const Risk = ({ risk, first }) => {
  const { t } = useTranslation();
  return (
    <article style={{ padding: first ? '0 0 18px' : '18px 0', borderTop: first ? 'none' : '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, fontSize: 13, fontWeight: 600, color: RISK_COLOR[risk.level] }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: RISK_COLOR[risk.level] }} />{t(`cases.risk_${risk.level}`)}
      </div>
      <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 500, lineHeight: 1.4, color: 'var(--text)', overflowWrap: 'anywhere' }}>{risk.title}</h3>
      {risk.quote && (
        <blockquote style={{ margin: '10px 0', fontSize: 15, lineHeight: 1.8, color: 'var(--text)', overflowWrap: 'anywhere' }}>
          «<span style={{ textDecoration: 'underline', textDecorationColor: RISK_COLOR[risk.level], textDecorationThickness: 2, textUnderlineOffset: 5 }}>{risk.quote}</span>»
        </blockquote>
      )}
      {risk.source && <p style={{ ...text2, marginBottom: 8, fontSize: 13 }}>{[risk.source.name, risk.source.page && t('cases.page', { n: risk.source.page })].filter(Boolean).join(', ')}</p>}
      <p style={text2}>{risk.why}</p>
      <p style={{ ...text2, marginTop: 8, color: 'var(--text)' }}><b style={{ fontWeight: 600 }}>{t('cases.whatToDo')}</b> {risk.fix}</p>
      {risk.refs.length > 0 && <p style={{ ...text2, marginTop: 8, fontSize: 13 }}>{risk.refs.join(', ')}</p>}
    </article>
  );
};

/** Разбор дела ИИ: вывод, риски с цитатами, план, статьи. onChanged — в деле появились документы или название. */
const CaseAnalysis = ({ caseId, description = '', documents = [], onChanged }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [extra, setExtra] = useState('');
  const [limit, setLimit] = useState(false);
  const [lawyer, setLawyer] = useState(null);

  const key = ['case-analysis', caseId];
  const { data: item, isError, refetch } = useQuery(key, () => clientService.cabinet.getCaseAnalysis(caseId), {
    staleTime: 0, refetchInterval: (c) => (c?.status === 'analyzing' ? 3000 : false),
  });
  const { words } = useWords({ id: caseId, stamp: item?.startedAt, chain: item?.status === 'analyzing' ? null : item?.analysis?.chain, first: item?.words, load: () => clientService.cabinet.caseWords(caseId) });
  const improve = useRef(null);
  const before = useRef();
  useEffect(() => {
    if (before.current === 'analyzing' && item?.status !== 'analyzing') onChanged();
    before.current = item?.status;
  }, [item?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (err) => {
    if (err.response?.data?.upgradeTo) setLimit(true);
    else toast.error(err.response?.data?.error || t('cases.sendError'));
  };
  const save = (next) => cache.setQueryData(key, next);
  const analyze = useMutation((files) => clientService.cabinet.analyzeCase(caseId, extra, files), { onSuccess: (c) => { setExtra(''); save(c); onChanged(); }, onError: fail });
  const mark = useMutation((done) => clientService.cabinet.setCaseSteps(caseId, done), {
    onMutate: (doneSteps) => { save({ ...item, doneSteps }); return item; },
    onError: (err, _, previous) => { save(previous); fail(err); },
  });
  const chat = useMutation(() => clientService.cabinet.openCaseChat(caseId), { onSuccess: (conversationId) => navigate('/ai-chat', { state: { conversationId } }), onError: fail });
  const booking = useBookingOpen();
  const findLawyer = useMutation(() => clientService.lawyers.bestFor(item.analysis?.category), {
    onSuccess: (found) => (found ? setLawyer(found) : navigate('/lawyers')), onError: () => navigate('/lawyers'),
  });

  if (!item) {
    return (
      <section style={{ ...card, padding: 26, marginBottom: 16 }}>
        {isError
          ? <div role="alert"><p style={{ ...text2, marginBottom: 14 }}>{t('cases.loadError')}</p><button type="button" onClick={() => refetch()} style={ghostBtn}>{t('cases.retry')}</button></div>
          : <><SkeletonLine width="60%" height={18} /><SkeletonLine style={{ marginTop: 16 }} /></>}
      </section>
    );
  }

  const a = item.analysis || {};
  const analyzing = item.status === 'analyzing' || analyze.isLoading;
  const done = item.doneSteps;
  const risks = LEVELS.flatMap((l) => (a.risks || []).filter((r) => r.level === l));
  const forLawyer = [item.title, a.summary || description].join('\n\n').slice(0, 1500);
  const modals = <AILimitUpsell open={limit} onClose={() => setLimit(false)} onUpgraded={() => setLimit(false)} />;

  // Дело завели как папку: разбор предлагаем, но не запускаем сами
  if (!item.status && !analyzing) {
    return (
      // id board: строка «Case chain» в меню ведёт сюда — цепочку чертит разбор
      <div id="board"><Section title={t('cases.analyzeTitle')}>
        <p style={{ ...text2, marginBottom: 16 }}>{t('cases.analyzeHint')} {t('cases.chainAfter')}</p>
        {/* поле разбора живёт на доске Case chain — здесь одна кнопка туда, без второго такого же поля */}
        <button type="button" style={goldBtn} onClick={() => navigate(`/cases/${caseId}/board`)}>{t('cases.boardOpen')}</button>
        {modals}
      </Section></div>
    );
  }

  return (
    <>
      <section style={{ ...card, padding: 'clamp(18px, 3vw, 28px)', marginBottom: 16 }}>
        {analyzing && (
          <AnalysisProgress startedAt={item.startedAt} progress={item.progress} />
        )}
        {!analyzing && item.status === 'failed' && (
          <div role="alert">
            <p style={{ ...text2, color: 'var(--text)', marginBottom: 14 }}>{item.error} {!a.summary && a.sources?.length > 0 && t('cases.failedLaws')}</p>
            <button type="button" onClick={() => analyze.mutate([])} style={goldBtn}>{t('cases.retryAnalysis')}</button>
          </div>
        )}
        {!analyzing && a.summary && (
          <>
            <div style={{ fontSize: 18, fontWeight: 600, color: POSITION_COLOR[a.position] }}>{t(`cases.position_${a.position}`)}</div>
            <p style={{ ...text2, marginTop: 6 }}>{a.positionReason}</p>
            <p style={{ ...text2, marginTop: 14, fontSize: 16, color: 'var(--text)' }}>{a.summary}</p>
          </>
        )}
        {!analyzing && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 22 }}>
            {a.summary && <button type="button" disabled={chat.isLoading} onClick={() => chat.mutate()} style={goldBtn}><ForumOutlined sx={{ fontSize: 18 }} /> {t('cases.askAi')}</button>}
            {booking && <button type="button" disabled={findLawyer.isLoading} onClick={() => findLawyer.mutate()} style={ghostBtn}><PersonSearchOutlined sx={{ fontSize: 18 }} /> {t('cases.toLawyer')}</button>}
          </div>
        )}
      </section>

      {!analyzing && (
        <>
          {/* вывод выше, подробности ниже */}
          <Rule45 style={{ margin: "8px 0 24px" }} />
          {/* доска есть у каждого дела: без разбора на ней можно чертить самому; id — для строки «Доска дела» в меню */}
          {(
            <div id="board"><Section title={t('cases.chain')} note={a.chain?.length ? t('cases.chainProven', { n: a.chain.filter((e) => e.proof === 'document').length, all: a.chain.length }) : ''}>
              <CaseChain chain={a.chain || []} parties={a.parties} title={item.title} onAsk={(q, h) => clientService.cabinet.askCaseBoard(caseId, q, h)} board={item.board} words={words} grown={a.grown} onBoardSave={async (b) => { const board = await clientService.cabinet.saveCaseBoard(caseId, b); cache.setQueryData(key, (old) => ({ ...old, board })); return board; }} loadPdf={(scene) => clientService.cabinet.caseChainPdf(caseId, scene)} onAttach={() => improve.current?.scrollIntoView({ block: 'center' })} />
            </Section></div>
          )}
          {risks.length > 0 && <Section title={t('cases.risks')}>{risks.map((r, i) => <Risk key={r.title + i} risk={r} first={!i} />)}</Section>}

          {a.steps?.length > 0 && (
            <Section title={t('cases.steps')} note={t('cases.stepsDone', { done: done.length, all: a.steps.length })}>
              {a.steps.map((s, i) => (
                <label key={s.what + i} style={{ display: 'flex', gap: 14, padding: '12px 0', borderTop: i ? '1px solid var(--border)' : 'none', cursor: 'pointer' }}>
                  <input type="checkbox" checked={done.includes(i)} onChange={() => mark.mutate(done.includes(i) ? done.filter((n) => n !== i) : [...done, i])}
                    style={{ width: 22, height: 22, flexShrink: 0, margin: '1px 0 0', accentColor: 'var(--accent)' }} />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 15, lineHeight: 1.5, color: done.includes(i) ? 'var(--text2)' : 'var(--text)', textDecoration: done.includes(i) ? 'line-through' : 'none', overflowWrap: 'anywhere' }}>{s.what}</span>
                    {s.where && <span style={{ ...text2, display: 'block', marginTop: 3, fontSize: 13 }}>{t('cases.where')}: {s.where}</span>}
                    {s.deadline && <span style={{ ...text2, display: 'block', marginTop: 2, fontSize: 13, color: 'var(--error)' }}>{t('cases.deadline')}: {s.deadline}</span>}
                  </span>
                </label>
              ))}
            </Section>
          )}

          <CostForecast caseId={caseId} version={item.startedAt} />

          <div ref={improve}><Section title={t('cases.improve')}>
            {a.missing?.length > 0 && (
              <>
                <p style={{ ...text2, color: 'var(--text)' }}>{t('cases.missing')}</p>
                <ul style={{ ...text2, margin: '6px 0 16px', paddingLeft: 20 }}>{a.missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </>
            )}
            {a.questions?.length > 0 && (
              <>
                <p style={{ ...text2, color: 'var(--text)' }}>{t('cases.questions')}</p>
                <ul style={{ ...text2, margin: '6px 0 16px', paddingLeft: 20 }}>{a.questions.map((q) => <li key={q}>{q}</li>)}</ul>
              </>
            )}
            {documents.length > 0 && <p style={{ ...text2, marginBottom: 16, fontSize: 13 }}>{t('cases.inCase')}: {documents.map((d) => d.name).join(', ')}</p>}
            <CaseInput key={item.startedAt} text={extra} onText={setExtra} onSubmit={analyze.mutate} busy={analyze.isLoading} rows={3}
              label={t('cases.extraLabel')} placeholder={t('cases.extraPlaceholder')} submitLabel={t('cases.reanalyze')} />
          </Section></div>

          {a.sources?.length > 0 && <Section title={t(a.summary ? 'cases.laws' : 'cases.lawsNear')}><LawSources sources={a.sources} />{a.methods?.length > 0 && <p style={{ ...text2, marginTop: 14, fontSize: 13 }}>{t('cases.methods')}: {a.methods.join(', ')}</p>}</Section>}
          {a.summary && <p style={{ ...text2, fontSize: 13, padding: '0 4px', marginBottom: 16 }}>{t('ai.cautionText')}</p>}
        </>
      )}

      {modals}
      <BookingModal open={Boolean(lawyer)} onClose={() => setLawyer(null)} lawyer={lawyer || {}} problemText={forLawyer} caseId={caseId} />
    </>
  );
};

export default CaseAnalysis;

import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { useSelector } from 'react-redux';
import { useMediaQuery } from '@mui/material';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import AILimitUpsell from '../../components/AILimitUpsell';
import CaseChain from '../../components/Client/CaseChain';
import BoardElex from '../../components/Client/BoardElex';
import useWords from '../../components/Client/useWords';
import CaseInput from '../../components/Client/CaseInput';
import { SkeletonLine } from '../../components/UI/Skeleton';
import clientService from '../../services/clientService';
import matterService from '../../services/matterService';
import { caseTitleFrom } from '../AI/aiFormat';
import { useTranslation } from '../../i18n';
import AnalysisProgress from '../../components/Client/AnalysisProgress';

// доске нужна ширина: на экране меньше 1440 меню уходит в выдвижную панель, как у развёрнутого чата
const useNarrow = () => !useMediaQuery('(min-width:1440px)');
const note = { margin: '6px 0 0', fontSize: 14, lineHeight: 1.6, color: 'var(--text2)' };

/** Три шага доски — что делать сейчас; текущий отмечен ромбом. */
const Steps = ({ at }) => {
  const { t } = useTranslation();
  return (
    <ol className="board-steps" aria-label={t('menu.board')}>
      {[1, 2, 3].map((n) => <li key={n} aria-current={n === at ? 'step' : undefined} data-done={n < at ? '' : undefined}>{t(`cases.boardStep${n}`)}</li>)}
    </ol>
  );
};

/** Справа от доски: пока дела нет — вопрос уходит в чат elɘx. */
const AskAside = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const ask = (text) => text.trim() && navigate('/ai-chat', { state: { autoSend: text.trim(), fresh: true } });
  return (
    <aside className="chain-ask">
      <div className="chain-ask-h">{t('cases.boardAiTitle')}</div>
      <p style={{ ...note, marginTop: 0 }}>{t('cases.boardAiNote')}</p>
      {['boardAiQ1', 'boardAiQ2', 'boardAiQ3'].map((k) => <button key={k} type="button" className="chain-link" style={{ textAlign: 'left' }} onClick={() => ask(t(`cases.${k}`))}>{t(`cases.${k}`)}</button>)}
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} style={{ display: 'grid', gap: 8 }}>
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} maxLength={2000} placeholder={t('cases.boardAiPlaceholder')} aria-label={t('cases.boardAiTitle')} className="chain-ask-input" />
        <button type="submit" className="console-btn primary" disabled={!q.trim()}>{t('cases.boardAiSend')}</button>
      </form>
    </aside>
  );
};

/** Дела ещё нет: пустая доска, на которую кладут первый документ или рассказ — из него заводится дело и собирается доска. */
const BoardStart = () => {
  const { t } = useTranslation();
  const narrow = useNarrow();
  const navigate = useNavigate();
  const userId = useSelector((s) => s.auth.user?.id);
  const { data, isLoading } = useQuery(['menu', userId], matterService.menu, { enabled: Boolean(userId), staleTime: 30000, retry: false });
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(false);
  const build = useMutation(async (files) => {
    const title = caseTitleFrom(text) || files[0]?.name.replace(/\.[^.]+$/, '') || t('menu.board');
    const made = await clientService.cabinet.createCase({ title, description: text.trim(), status: 'collecting_documents' });
    await clientService.cabinet.analyzeCase(made.id, '', files).catch((err) => { if (err.response?.data?.upgradeTo) setLimit(true); else toast.error(err.response?.data?.error || t('cases.sendError')); });
    return made;
  }, { onSuccess: (made) => navigate(`/cases/${made.id}/board`), onError: (err) => toast.error(err.response?.data?.error || t('common.error')) });

  const latest = data?.cases?.[0];
  if (latest) return <Navigate to={`/cases/${latest.id}/board`} replace />;
  return (
    <GlassShell focus={narrow} active="/case-chain" title={t('menu.board')} subtitle={t('cases.boardSub')}>
      <div className="board-page">
        <div className="chain-desk">
          <div className="chain-desk-main">
            <Steps at={build.isLoading ? 2 : 1} />
            {isLoading ? <SkeletonLine height={220} /> : (
              <div className="board-drop">
                <CaseInput text={text} onText={setText} onSubmit={build.mutate} busy={build.isLoading} rows={4} minLength={19}
                  label={t('cases.boardDrop')} placeholder={t('cases.textPlaceholder')} submitLabel={t('cases.boardBuild')} />
                <p style={note}>{t('cases.boardDropNote')}</p>
              </div>
            )}
          </div>
          <AskAside />
        </div>
      </div>
      <AILimitUpsell open={limit} onClose={() => setLimit(false)} onUpgraded={() => setLimit(false)} />
    </GlassShell>
  );
};

/**
 * Доска дела во всю ширину: доска слева, elɘx справа, «+ Документ» — дополнить.
 * Бумага, попавшая в дело мимо доски (раздел «Документы», чат), раскладывается сама, как только доску открыли.
 */
const CaseBoard = ({ caseId }) => {
  const { t } = useTranslation();
  const narrow = useNarrow();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const key = ['case-analysis', caseId];
  const { data: item, isError, refetch } = useQuery(key, () => clientService.cabinet.getCaseAnalysis(caseId), {
    staleTime: 0, refetchInterval: (c) => (c?.status === 'analyzing' ? 3000 : false),
  });
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(false);
  const analyze = useMutation((files) => clientService.cabinet.analyzeCase(caseId, text, files), {
    onSuccess: (c) => { setText(''); setAdding(false); cache.setQueryData(key, c); },
    onError: (err) => (err.response?.data?.upgradeTo ? setLimit(true) : toast.error(err.response?.data?.error || t('cases.sendError'))),
  });

  const a = item?.analysis || {};
  const chain = a.chain || [];
  const analyzing = item?.status === 'analyzing' || analyze.isLoading;
  const { words, wordsBusy } = useWords({ id: caseId, stamp: item?.startedAt, chain: analyzing ? null : chain, first: item?.words, load: () => clientService.cabinet.caseWords(caseId) });

  // Один раз на каждый набор новых бумаг: не вышло (лимит, сбой) — остаётся строка с кнопкой, сами больше не пробуем
  const waiting = item?.waiting || [];
  const fresh = waiting.join('\n');
  const tried = `board-auto:${caseId}`;
  const layOut = () => clientService.cabinet.analyzeCase(caseId, '', []).then((c) => cache.setQueryData(key, c));
  useEffect(() => {
    if (!fresh || item.status !== 'ready' || !chain.length || sessionStorage.getItem(tried) === fresh) return;
    sessionStorage.setItem(tried, fresh);
    layOut().catch(() => {});
  }, [fresh, item?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const input = (
    <div className="board-drop">
      <CaseInput text={text} onText={setText} onSubmit={analyze.mutate} busy={analyze.isLoading} rows={chain.length ? 2 : 4} minLength={-1}
        label={t(chain.length ? 'cases.boardAddDocLong' : 'cases.boardDrop')} placeholder={t('cases.textPlaceholder')} submitLabel={t(chain.length ? 'cases.boardRebuild' : 'cases.boardBuild')} />
      {!chain.length && <p style={note}>{t('cases.boardDropNote')}</p>}
    </div>
  );

  return (
    <GlassShell focus={narrow} active="/case-chain" title={item?.title || t('menu.board')} subtitle={t('menu.board')}>
      <div className="board-page">
        <div className="board-top">
          <button type="button" className="chain-link" onClick={() => navigate(`/cases/${caseId}`)}>{t('cases.boardToCase')}</button>
          {chain.length > 0 && !analyzing && <button type="button" className="chain-link" aria-expanded={adding} onClick={() => setAdding(!adding)}>{t('cases.boardAddDoc')}</button>}
        </div>
        {item && (analyzing || !chain.length) && <Steps at={analyzing ? 2 : chain.length ? 3 : 1} />}
        {!item && (isError
          ? <div role="alert"><p style={note}>{t('cases.loadError')}</p><button type="button" className="chain-link" onClick={() => refetch()}>{t('cases.retry')}</button></div>
          : <SkeletonLine height={220} />)}
        {item && (
          <CaseChain chain={chain} parties={a.parties} title={item.title} defaultShape="board" board={item.board}
            fill words={words} grown={a.grown}
            aside={(desk) => <BoardElex caseId={caseId} conversationId={item.conversationId} {...desk} onFiles={() => cache.invalidateQueries(key)} onLimit={() => setLimit(true)} />}
            onBoardSave={async (b) => { const board = await clientService.cabinet.saveCaseBoard(caseId, b); cache.setQueryData(key, (old) => ({ ...old, board })); return board; }}
            loadPdf={chain.length ? (scene) => clientService.cabinet.caseChainPdf(caseId, scene) : undefined}
            onAttach={() => setAdding(true)}
            lead={<>
              {analyzing && <div className="board-drop"><AnalysisProgress startedAt={item.startedAt} progress={item.progress} /></div>}
              {!analyzing && waiting.length > 0 && chain.length > 0 && <p style={{ ...note, margin: '0 0 12px' }}>{t('cases.boardWaiting', { docs: waiting.join(', ') })} <button type="button" className="chain-link" onClick={() => layOut().catch((err) => (err.response?.data?.upgradeTo ? setLimit(true) : toast.error(err.response?.data?.error || t('cases.sendError'))))}>{t('cases.boardWaitingAdd')}</button></p>}
              {wordsBusy && !analyzing && <p style={{ ...note, margin: '0 0 12px' }} role="status">{t('cases.boardWords')}</p>}
              {!analyzing && item.status === 'failed' && !chain.length && <p role="alert" style={{ ...note, marginTop: 0, marginBottom: 12, color: 'var(--error)' }}>{item.error}</p>}
              {!analyzing && (!chain.length || adding) && input}
            </>} />
        )}
      </div>
      <AILimitUpsell open={limit} onClose={() => setLimit(false)} onUpgraded={() => setLimit(false)} />
    </GlassShell>
  );
};

const CaseBoardPage = () => {
  const { caseId } = useParams();
  return caseId ? <CaseBoard caseId={caseId} /> : <BoardStart />;
};

export default CaseBoardPage;

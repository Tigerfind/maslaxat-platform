import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from 'react-query';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import CaseChain from '../../components/Client/CaseChain';
import useWords from '../../components/Client/useWords';
import DocNotes from '../../components/Client/DocNotes';
import { LEVELS, Risk, Section } from '../../components/Client/CaseAnalysis';
import LawSources from '../../components/LawSources';
import EmptyState from '../../components/UI/EmptyState';
import { SkeletonLine } from '../../components/UI/Skeleton';
import { POSITION_COLOR, card } from '../../components/Client/caseUi';
import { linkBtn, matterFormat, text2 } from '../../components/Matters/matterUi';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';

const line = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, minHeight: 44, padding: '6px 0', fontSize: 15, color: 'var(--text)' };

/** Материалы дела клиента глазами юриста: только чтение, только с согласия клиента. */
const LawyerCasePage = () => {
  const { id } = useParams();
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const { data: c, isError } = useQuery(['shared-case', id], () => matterService.sharedCase(id), { retry: false, refetchOnWindowFocus: false });

  const download = async (doc) => {
    try {
      const url = URL.createObjectURL(await matterService.sharedDocument(id, doc.id));
      Object.assign(document.createElement('a'), { href: url, download: doc.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error(t('matters.caseDownloadError')); }
  };

  const a = c?.analysis || {};
  const { words } = useWords({ id: `m-${id}`, stamp: a.grown?.at, chain: a.chain, load: () => matterService.caseWords(id) });
  const risks = LEVELS.flatMap((l) => (a.risks || []).filter((r) => r.level === l));
  const open = (c?.deadlines || []).filter((d) => d.status === 'pending');

  return (
    <GlassShell active="/lawyer/matters" title={c?.title || t('matters.caseFile')} subtitle={t('matters.caseSeen')} role="lawyer">
      <p style={{ margin: '0 0 16px' }}><Link to="/lawyer/matters" style={{ fontSize: 14, color: 'var(--accent)', textUnderlineOffset: 3 }}>← {t('matters.caseBack')}</Link></p>
      {isError && <EmptyState title={t('matters.caseGone')} />}
      {!c && !isError && <section style={{ ...card, padding: 26 }}><SkeletonLine width="60%" height={18} /><SkeletonLine style={{ marginTop: 16 }} /></section>}
      {c && (
        <>
          <Section title={t('matters.caseStory')}>
            <p style={{ ...text2, whiteSpace: 'pre-wrap', color: 'var(--text)' }}>{c.description || t('matters.caseNoStory')}</p>
          </Section>

          {open.length > 0 && (
            <Section title={t('matters.caseDeadlines')}>
              {open.map((d, i) => (
                <div key={d.id} style={{ ...line, borderTop: i ? '1px solid var(--border)' : 'none' }}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{d.title}</span>
                  <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: new Date(d.dueAt) < new Date() ? 'var(--error)' : 'var(--text2)' }}>{f.fullDay(d.dueAt)}</span>
                </div>
              ))}
            </Section>
          )}

          <Section title={t('matters.caseDocs')}>
            {c.documents.length === 0 && <p style={text2}>{t('matters.caseNoDocs')}</p>}
            {c.documents.map((d, i) => (
              <div key={d.id} style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}>
                <div style={line}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{d.name}</span>
                  <button type="button" onClick={() => download(d)} style={{ ...linkBtn, flexShrink: 0 }}>{t('caseDocs.download')}</button>
                </div>
                <DocNotes notes={d.notes} />
              </div>
            ))}
          </Section>

          {c.clientDone?.length > 0 && (
            <Section title={t('matters.clientDone')} note={t('matters.clientDoneNote')}>
              {c.clientDone.map((d, i) => (
                <div key={d.id} style={{ ...line, borderTop: i ? '1px solid var(--border)' : 'none' }}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{d.title}</span>
                  <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: 'var(--text2)' }}>{f.fullDay(d.at)}</span>
                </div>
              ))}
            </Section>
          )}

          {!a.summary && <p style={{ ...text2, padding: '0 4px', marginBottom: 16 }}>{t('matters.caseNoAnalysis')}</p>}
          {a.summary && (
            <>
              <section style={{ ...card, padding: 'clamp(18px, 3vw, 28px)', marginBottom: 16 }}>
                <div style={{ fontSize: 18, fontWeight: 600, color: POSITION_COLOR[a.position] }}>{t(`cases.position_${a.position}`)}</div>
                <p style={{ ...text2, marginTop: 6 }}>{a.positionReason}</p>
                <p style={{ ...text2, marginTop: 14, fontSize: 16, color: 'var(--text)' }}>{a.summary}</p>
                <p style={{ ...text2, marginTop: 14, fontSize: 13 }}>{t('matters.caseAi')}</p>
              </section>
              {a.chain?.length > 0 && (
                <Section title={t('cases.chain')} note={t('cases.chainProven', { n: a.chain.filter((e) => e.proof === 'document').length, all: a.chain.length })}>
                  <CaseChain chain={a.chain} parties={a.parties} title={c.title} defaultShape="board" board={c.board} onBoardSave={(b) => matterService.saveBoard(id, b)} onAsk={(q, h) => matterService.askBoard(id, q, h)} words={words} grown={a.grown} loadPdf={(scene) => matterService.sharedChainPdf(id, scene)} />
                </Section>
              )}
              {risks.length > 0 && <Section title={t('cases.risks')}>{risks.map((r, i) => <Risk key={r.title + i} risk={r} first={!i} />)}</Section>}
              {a.steps?.length > 0 && (
                <Section title={t('cases.steps')} note={t('cases.stepsDone', { done: c.doneSteps.length, all: a.steps.length })}>
                  <ol style={{ margin: 0, paddingLeft: 22 }}>
                    {a.steps.map((s, i) => (
                      <li key={s.what + i} style={{ padding: '8px 0', fontSize: 15, lineHeight: 1.5, color: 'var(--text)', overflowWrap: 'anywhere' }}>
                        {s.what}
                        {c.doneSteps.includes(i) && <span style={{ ...text2, display: 'block', fontSize: 13, color: 'var(--success)' }}>{t('matters.caseStepDone')}</span>}
                        {s.deadline && <span style={{ ...text2, display: 'block', fontSize: 13, color: 'var(--error)' }}>{t('cases.deadline')}: {s.deadline}</span>}
                      </li>
                    ))}
                  </ol>
                </Section>
              )}
              {a.missing?.length > 0 && <Section title={t('cases.missing')}><ul style={{ ...text2, margin: 0, paddingLeft: 20 }}>{a.missing.map((m) => <li key={m}>{m}</li>)}</ul></Section>}
              {a.sources?.length > 0 && <Section title={t('cases.laws')}><LawSources sources={a.sources} /></Section>}
            </>
          )}
        </>
      )}
    </GlassShell>
  );
};

export default LawyerCasePage;

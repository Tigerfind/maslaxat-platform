import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import GlassShell from '../../components/GlassKit/GlassShell';
import CaseChain from '../../components/Client/CaseChain';
import EmptyState from '../../components/UI/EmptyState';
import { SkeletonLine } from '../../components/UI/Skeleton';
import { text2 } from '../../components/Matters/matterUi';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';

const NONE = [];

/** Своя доска юриста по любому делу: листы и нити чертит сам, без материалов клиента. Клиент её не видит. */
const LawyerMatterBoardPage = () => {
  const { id } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: m, isError } = useQuery(['matter-board', id], () => matterService.ownBoard(id), { retry: false, refetchOnWindowFocus: false });
  const save = async (b) => {
    const board = await matterService.saveOwnBoard(id, b);
    qc.setQueryData(['matter-board', id], (old) => ({ ...old, board }));
    return board;
  };

  return (
    <GlassShell active="/lawyer/matters" title={m?.title || t('matters.board')} subtitle={m ? `${m.client} · ${t('matters.boardPrivate')}` : undefined} role="lawyer">
      <p style={{ margin: '0 0 16px' }}><Link to="/lawyer/matters" style={{ fontSize: 14, color: 'var(--accent)', textUnderlineOffset: 3 }}>← {t('matters.caseBack')}</Link></p>
      {isError && <EmptyState title={t('matters.caseGone')} />}
      {!m && !isError && <SkeletonLine width="60%" />}
      {m && (
        <>
          {/* у клиента может быть своя доска с разбором elex — она в материалах дела, эта остаётся заметками юриста */}
          {m.caseShared && <p style={{ ...text2, marginBottom: 14 }}>{t('matters.boardShared')} <Link to={`/lawyer/matters/${m.id}/case`} style={{ color: 'var(--accent)' }}>{t('matters.openCase')}</Link></p>}
          <CaseChain key={m.id} chain={NONE} title={m.title} defaultShape="board" board={m.board} onBoardSave={save} />
        </>
      )}
    </GlassShell>
  );
};

export default LawyerMatterBoardPage;

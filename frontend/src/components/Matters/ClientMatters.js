import React, { useEffect } from 'react';
import { useQuery } from 'react-query';
import matterService from '../../services/matterService';
import MatterCard from './MatterCard';

/** Дела клиента по часам: на странице дела только его, в платежах все открытые. */
const ClientMatters = ({ caseId, onList }) => {
  const { data = [] } = useQuery(['matters', caseId], () => matterService.list(caseId), {
    staleTime: 0, refetchInterval: (list) => (list?.some((m) => m.status === 'active') ? 30000 : false),
  });
  useEffect(() => { onList?.(data); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  return data.filter((m) => (caseId ? m.status !== 'declined' : ['offered', 'active'].includes(m.status) || m.invoices.some((i) => ['sent', 'disputed'].includes(i.status))))
    .map((m) => <MatterCard key={m.id} matter={m} role="client" share={Boolean(caseId)} />);
};

export default ClientMatters;

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { updateProfile } from '../../store/slices/authSlice';
import ConfirmDialog from '../UI/ConfirmDialog';
import clientService from '../../services/clientService';
import './memory.css';

const memory = clientService.memory;
const useSay = () => { const { t } = useTranslation(); return (f) => (f.kind === 'lang' ? t(`aiMemory.lang.${f.text}`) : f.text); };
const useFail = () => { const { t } = useTranslation(); return (e) => toast.error(e.response?.data?.error || t('common.error')); };

/** Включить или выключить: ответ сразу и в профиле, и в списке. */
const useSwitch = () => {
  const dispatch = useDispatch();
  const cache = useQueryClient();
  return useMutation(memory.turn, { onError: useFail(), onSuccess: (data) => { dispatch(updateProfile({ aiMemory: data.on })); cache.setQueryData('ai-memory', data); } });
};

/** Строка под ответом: что elɘx запомнил из этого вопроса. «Не надо» стирает на сервере сразу. */
export function Remembered({ items }) {
  const { t } = useTranslation();
  const say = useSay();
  const cache = useQueryClient();
  const [gone, setGone] = useState([]);
  const drop = useMutation(memory.forget, { onError: useFail(), onSuccess: (_, id) => { setGone((was) => [...was, id]); cache.invalidateQueries('ai-memory'); } });
  return (
    <ul className="ai-remembered" role="status">
      {items.map((f) => (gone.includes(f.id)
        ? <li key={f.id}>{t('aiMemory.forgot')}</li>
        : <li key={f.id}><span>{t('aiMemory.saved')} <b>{say(f)}</b></span> <button type="button" disabled={drop.isLoading} aria-label={`${t('aiMemory.no')}: ${say(f)}`} onClick={() => drop.mutate(f.id)}>{t('aiMemory.no')}</button></li>))}
    </ul>
  );
}

/** Предложение после первого ответа: один раз, пока человек не ответил. */
export function MemoryOffer() {
  const { t } = useTranslation();
  const { role, user } = useSelector((s) => s.auth);
  const turn = useSwitch();
  if (role !== 'client' || user?.aiMemory !== null) return null;
  return (
    <div className="ai-memory-offer">
      <p>{t('aiMemory.offer')} {t('aiMemory.never')}</p>
      <button type="button" disabled={turn.isLoading} onClick={() => turn.mutate(true)}>{t('aiMemory.on')}</button>
      <button type="button" disabled={turn.isLoading} onClick={() => turn.mutate(false)}>{t('aiMemory.no')}</button>
    </div>
  );
}

/** «Что elɘx помнит обо мне» в настройках. toggle рисует выключатель страницы. */
export function MemoryList({ toggle }) {
  const { t } = useTranslation();
  const say = useSay();
  const cache = useQueryClient();
  const fail = useFail();
  const turn = useSwitch();
  const { data, isError, refetch } = useQuery('ai-memory', memory.get);
  const [ask, setAsk] = useState(null); // off | all
  const forget = useMutation((id) => (id ? memory.forget(id) : memory.forgetAll()), { onError: fail, onSettled: () => cache.invalidateQueries('ai-memory') });
  if (isError) return <p className="ai-memory-note" role="alert">{t('aiMemory.failed')} <button type="button" onClick={() => refetch()}>{t('aiMemory.retry')}</button></p>;
  if (!data) return <p className="ai-memory-note" aria-busy="true">…</p>;
  const { on, facts } = data;
  return (
    <div className="ai-memory">
      {toggle({ on: Boolean(on), onClick: () => (on && facts.length ? setAsk('off') : turn.mutate(!on)) })}
      {on && !facts.length && <p className="ai-memory-note">{t('aiMemory.empty')}</p>}
      {facts.length > 0 && (
        <>
          <ul>
            {facts.map((f) => (
              <li key={f.id}>
                <span>{say(f)}<small>{t('aiMemory.from')} <Link to="/ai-chat" state={{ conversationId: f.conversation.id }}>«{f.conversation.title}»</Link></small></span>
                <button type="button" disabled={forget.isLoading} aria-label={`${t('aiMemory.forget')}: ${say(f)}`} onClick={() => forget.mutate(f.id)}>{t('aiMemory.forget')}</button>
              </li>
            ))}
          </ul>
          <p className="ai-memory-note">{t('aiMemory.withChat')} <button type="button" onClick={() => setAsk('all')}>{t('aiMemory.forgetAll')}</button></p>
        </>
      )}
      <ConfirmDialog
        open={Boolean(ask)} danger title={t(ask === 'off' ? 'aiMemory.offTitle' : 'aiMemory.allTitle')} message={t('aiMemory.sure', { n: facts.length })}
        confirmLabel={t(ask === 'off' ? 'aiMemory.offGo' : 'aiMemory.forgetAll')} onClose={() => setAsk(null)}
        onConfirm={() => { if (ask === 'off') turn.mutate(false); else forget.mutate(null); setAsk(null); }}
      />
    </div>
  );
}

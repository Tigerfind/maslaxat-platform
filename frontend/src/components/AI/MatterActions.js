import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useTranslation } from '../../i18n';

const TEXT = 1000; // столько держит лист доски (caseBoard LIMIT.text)
const DRAFT = 2000; // черновик клиенту: дальше юрист сокращает сам

/** Разметку убираем, строки и абзацы оставляем: на листе и в черновике читается как написано. */
export const plain = (raw) => String(raw || '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/^#{1,4}\s+/gm, '')
  .replace(/[*_`~]/g, '')
  .replace(/^>\s?/gm, '')
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

/** Один ответ — один лист: id из текста, повторное нажатие не плодит дубли. */
export const sheetOf = (question, answer) => {
  const text = plain(answer);
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const title = (question || '').split('\n\n📎')[0].replace(/\s+/g, ' ').trim() || text.split('\n')[0];
  return {
    id: `ue${h.toString(36)}`,
    kind: 'event',
    title: title.length > 120 ? `${title.slice(0, 119)}…` : title,
    text: text.length > TEXT ? `${text.slice(0, TEXT - 1)}…` : text,
  };
};

/** Доска сохраняется целиком по rev; если её только что изменили (409) — перечитываем и пробуем ещё раз. */
const changeBoard = async (matterId, change) => {
  for (let attempt = 0; ; attempt += 1) {
    const { board = {} } = (await api.get(`/matters/${matterId}/board`)).data;
    const sheets = change(board.sheets || []);
    if (!sheets) return;
    const ids = new Set(sheets.map((s) => s.id));
    try {
      await api.put(`/matters/${matterId}/board`, { rev: board.rev || 0, sheets, links: (board.links || []).filter((l) => ids.has(l.from) && ids.has(l.to)), marks: board.marks || [] });
      return;
    } catch (error) {
      if (error.response?.status !== 409 || attempt) throw error;
    }
  }
};

/**
 * Под ответом elex у юриста, когда беседа о деле: положить ответ листом на доску дела
 * или открыть переписку с клиентом, где ответ уже стоит черновиком (отправляет юрист сам).
 */
const MatterActions = ({ matter, question, answer, chatId }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [state, setState] = useState('idle'); // idle | busy | on
  const sheet = sheetOf(question, answer);

  const run = async (change, next) => {
    setState('busy');
    try { await changeBoard(matter.id, change); setState(next); } catch (error) {
      setState(next === 'on' ? 'idle' : 'on');
      toast.error(error.response?.data?.error || t('common.error'));
    }
  };
  const put = () => run((sheets) => (sheets.some((s) => s.id === sheet.id) ? sheets : [...sheets, sheet]), 'on');
  const undo = () => run((sheets) => sheets.filter((s) => s.id !== sheet.id), 'idle');
  const toClient = () => {
    const text = plain(answer);
    navigate(`/consultations/chat/${chatId}`, { state: { draft: text.length > DRAFT ? `${text.slice(0, DRAFT - 1)}…` : text } });
  };

  return (
    <span className="ai-matter-acts">
      {state === 'on' ? (
        <>
          <span role="status">{t('ai.onBoard')}</span>
          <button type="button" className="ai-act" onClick={() => navigate(`/lawyer/matters/${matter.id}/board`)}>{t('ai.openBoard')}</button>
          <button type="button" className="ai-act" onClick={undo}>{t('ai.offBoard')}</button>
        </>
      ) : (
        <button type="button" className="ai-act" disabled={state === 'busy'} onClick={put}>{t(state === 'busy' ? 'ai.toBoardBusy' : 'ai.toBoard')}</button>
      )}
      {chatId && <button type="button" className="ai-act" onClick={toClient}>{t('ai.toClient')}</button>}
    </span>
  );
};

export default MatterActions;

import React, { useState } from 'react';
import { useTranslation } from '../../i18n';
import './quickReplies.css';

// shortcut: заготовки хранятся в браузере юриста, на другом устройстве их нет; перенести на сервер, если попросят
const keyOf = (userId) => `quick-replies:${userId}`;
export const loadReplies = (userId, defaults) => {
  try { const saved = JSON.parse(localStorage.getItem(keyOf(userId))); return Array.isArray(saved) ? saved : defaults; } catch { return defaults; }
};

/** Быстрые ответы юриста над полем чата: нажатие вставляет текст, «+» запоминает набранное, × убирает заготовку. */
export default function QuickReplies({ userId, draft, onPick }) {
  const { t } = useTranslation();
  const defaults = Array.isArray(t('quickReplies.defaults')) ? t('quickReplies.defaults') : [];
  const [list, setList] = useState(() => loadReplies(userId, defaults));
  const save = (next) => { setList(next); try { localStorage.setItem(keyOf(userId), JSON.stringify(next)); } catch { /* память браузера полна — заготовка живёт до перезагрузки */ } };
  const text = draft.trim();
  return (
    <div className="quick-replies" role="group" aria-label={t('quickReplies.label')}>
      {list.map((reply) => (
        <span key={reply} className="qr-chip">
          <button type="button" onClick={() => onPick(reply)} title={reply}>{reply}</button>
          <button type="button" className="qr-x" aria-label={t('quickReplies.remove')} onClick={() => save(list.filter((r) => r !== reply))}>×</button>
        </span>
      ))}
      {text && !list.includes(text) && list.length < 12 && (
        <button type="button" className="qr-add" onClick={() => save([...list, text])}>{t('quickReplies.save')}</button>
      )}
    </div>
  );
}

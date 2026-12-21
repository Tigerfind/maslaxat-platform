import React, { useState } from 'react';
import { useTranslation } from '../../i18n';

const SHOWN = 4; // больше строк над полем вопроса — это уже список дел, а не выбор

/**
 * Дело, о котором юрист спрашивает elex. Выбрано — строка с названием и ×; нет — дела кнопками
 * (в новой беседе сразу, в начатой — по нажатию «По делу…»).
 */
const MatterPick = ({ matters, pinned, onPin, open: startOpen, disabled }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (pinned) {
    return (
      <div className="ai-matter on">
        <span>{t('ai.matterOn', { title: pinned.title })}{pinned.client ? `, ${pinned.client}` : ''}</span>
        <button type="button" onClick={() => onPin(null)} disabled={disabled} aria-label={t('ai.matterOff')} title={t('ai.matterOff')}>×</button>
      </div>
    );
  }
  if (!matters.length) return null;
  if (!startOpen && !open) return <div className="ai-matter"><button type="button" className="ai-pill" onClick={() => setOpen(true)} disabled={disabled}>{t('ai.matterPick')}</button></div>;
  return (
    <div className="ai-matter" role="group" aria-label={t('ai.matterAsk')}>
      <span>{t('ai.matterAsk')}</span>
      {matters.slice(0, SHOWN).map((m) => (
        <button type="button" key={m.id} className="ai-pill" disabled={disabled} onClick={() => { setOpen(false); onPin({ id: m.id, title: m.title, client: m.client?.name }); }}>
          {m.title}{m.client?.name ? <small> · {m.client.name}</small> : null}
        </button>
      ))}
    </div>
  );
};

export default MatterPick;

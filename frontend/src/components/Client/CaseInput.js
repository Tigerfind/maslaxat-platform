import React, { useRef, useState } from 'react';
import { AttachFileOutlined, CloseOutlined } from '../UI/iconSet';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { ghostBtn, goldBtn } from './caseUi';
import '../UI/glassIn.css';

const ACCEPT = '.pdf,.docx,.txt,.jpg,.jpeg,.png';
const MAX_FILES = 10;
const MAX_SIZE = 10 * 1024 * 1024;

/** Текст + документы одним полем: файлы можно перетащить прямо на него. */
const CaseInput = ({ text, onText, onSubmit, busy, label, placeholder, submitLabel, rows = 6, minLength = 0 }) => {
  const { t } = useTranslation();
  const picker = useRef(null);
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);

  const add = (list) => {
    const good = Array.from(list).filter((f) => {
      const ok = ACCEPT.split(',').some((ext) => f.name.toLowerCase().endsWith(ext)) && f.size <= MAX_SIZE;
      if (!ok) toast.error(t('cases.badFile', { name: f.name }));
      return ok;
    });
    setFiles((prev) => [...prev, ...good].slice(0, MAX_FILES));
  };
  const ready = files.length > 0 || text.trim().length > minLength;

  return (
    <form
      className="aip-case"
      onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onSubmit(files); }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
    >
      <label style={{ display: 'block' }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{label}</span>
        <textarea
          value={text} onChange={(e) => onText(e.target.value)} rows={rows} maxLength={20000} placeholder={placeholder} disabled={busy}
          style={{
            width: '100%', boxSizing: 'border-box', resize: 'vertical', padding: '14px 16px', fontFamily: 'inherit', fontSize: 16, lineHeight: 1.55,
            color: 'var(--text)', background: 'var(--surface)', borderRadius: 'var(--radius)',
            border: over ? '1px dashed var(--accent)' : '1px solid var(--border-strong)',
          }}
        />
      </label>
      {files.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {files.map((f, i) => (
            <li key={`${f.name}${i}`} className="glass-in" style={{ display: 'flex', alignItems: 'center', maxWidth: '100%', paddingLeft: 12, border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)', fontSize: 13, color: 'var(--text)' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
              <button type="button" aria-label={t('cases.removeFile', { name: f.name })} onClick={() => setFiles((prev) => prev.filter((_, n) => n !== i))}
                style={{ width: 40, height: 40, flexShrink: 0, border: 'none', background: 'transparent', color: 'var(--text3)', cursor: 'pointer' }}>
                <CloseOutlined sx={{ fontSize: 16 }} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input ref={picker} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 14 }}>
        <button type="submit" disabled={!ready || busy} style={{ ...goldBtn, opacity: ready && !busy ? 1 : 0.55, cursor: ready && !busy ? 'pointer' : 'default' }}>
          {busy ? t('cases.sending') : submitLabel}
        </button>
        <button type="button" disabled={busy} onClick={() => picker.current.click()} style={ghostBtn}>
          <AttachFileOutlined sx={{ fontSize: 18 }} /> {t('cases.attach')}
        </button>
        <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('cases.fileHint')}</span>
      </div>
      <p style={{ margin: '12px 0 0', fontSize: 12.5, lineHeight: 1.5, color: 'var(--text2)' }}>{t('cases.privacy')}</p>
    </form>
  );
};

export default CaseInput;

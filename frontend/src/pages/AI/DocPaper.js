import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import Icon from '../../components/UI/Icon';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import { blanksOf, fillBlanks } from '../Client/DraftPage';
import { draftKind } from './answerBlocks';
import { docSheet, editLine, forFile, hintOf, shared, sheetBody } from './docSheet';

const BLANK = /\[([^\]\n]{1,80})\]/g;
const ORDER = /^(ПРОШУ|ТРЕБУЮ|ТРЕБУЕМ)\s*:?$/i; // те же правила вида, что у файла Word (services/docx.js)
const looks = (line) => {
  const [, mark, text] = line.match(/^(?:(>|#{1,2}) )?([\s\S]*)$/);
  return [text, mark === '>' ? 'to' : mark === '#' ? 'title' : mark === '##' || ORDER.test(text) ? 'head' : undefined];
};
const nameOf = (doc) => String(doc.filename || '').replace(/\.docx$/i, '') || 'Документ';

// Правки и вписанное живут до закрытия вкладки: там паспорта и адреса, надолго в браузере им не место.
// shortcut: на другом устройстве правок нет; понадобятся — хранить лист на сервере, как листы юриста (services/sheetService.js).
// from — исходный текст: правки подходят только тому документу, для которого сделаны
export const readEdits = (key, from) => { try { const was = JSON.parse(sessionStorage.getItem(key)); return was?.from === from ? was : null; } catch { return null; } };

/** Сколько мест ещё пустые — для строки документа в беседе. */
export const leftIn = (text, key) => {
  const { body } = docSheet(text);
  const saved = readEdits(key, body);
  const names = blanksOf(saved?.body ?? body);
  const values = shared(saved?.values || {}, names);
  return names.filter((name) => !values[name]?.trim()).length;
};

/** Документ из ответа: белый лист, любой текст правится на месте, пустые места — поля. */
export default function DocPaper({ doc, text, storeKey, caseId, onChange }) {
  const { t } = useTranslation();
  const origin = useMemo(() => docSheet(text), [text]);
  const [saved] = useState(() => readEdits(storeKey, origin.body));
  const [body, setBody] = useState(saved?.body ?? origin.body);
  const [values, setValues] = useState(saved?.values || {});
  const [past, setPast] = useState([]);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null); // тот же текст второй раз в «Документы» не кладём
  const blanks = blanksOf(body);
  const all = shared(values, blanks); // вместе с подставленным в повторы
  const left = blanks.filter((name) => !all[name]?.trim()).length;
  const touched = body !== origin.body || blanks.some((name) => all[name]?.trim());

  useEffect(() => {
    if (touched) sessionStorage.setItem(storeKey, JSON.stringify({ from: origin.body, body, values })); else sessionStorage.removeItem(storeKey);
    onChange?.();
  }, [storeKey, body, values]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (next) => { if (next === body) return; setPast((was) => [...was, body]); setBody(next); };
  const undo = () => { setBody(past[past.length - 1]); setPast(past.slice(0, -1)); };

  // Имя на листе стоит в том падеже, в каком встанет в файле: считает сервер тем же кодом (как в «Составить документ»)
  const [forms, setForms] = useState([]);
  const [focused, setFocused] = useState(null);
  useEffect(() => {
    const names = blanksOf(body);
    const filled = shared(values, names);
    if (!names.some((name) => /^[А-ЯЁ][а-яё]+( [А-ЯЁ][а-яё]+){1,2}$/.test(filled[name]?.trim() || ''))) { setForms([]); return undefined; }
    let stale = false;
    const timer = setTimeout(() => clientService.documents.forms({ body, values: filled }).then((r) => { if (!stale) setForms(r.forms || []); }).catch(() => {}), 350);
    return () => { stale = true; clearTimeout(timer); };
  }, [body, values]);

  const download = async () => {
    const link = document.createElement('a');
    link.download = doc.filename;
    // нетронутый документ — исходный файл, с его оформлением
    if (!touched) { link.href = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${doc.docx}`; link.click(); return; }
    setBusy(true);
    try {
      const key = fillBlanks(body, all);
      const made = file?.key === key ? file : { ...await clientService.documents.saveDraft({ kind: draftKind({ title: nameOf(doc) }) || 'other', title: nameOf(doc), body: forFile(body, all), values: all, caseId }), key };
      setFile(made);
      const url = URL.createObjectURL(await clientService.documents.downloadDocument(made.id));
      link.href = url; link.download = made.name; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast.success(t('draft.saved'));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(false); }
  };

  const commit = (row, part, was, el) => {
    const now = el.innerText.replace(/\r/g, '').replace(/\n+$/, '');
    if (now === was) { if (el.textContent !== was) el.textContent = was; return; }
    change(editLine(body, row, part, now));
  };

  let n = -1; // номер пустого места на листе: в том же порядке сервер отдаёт падежи
  return (
    <div className="ai-doc">
      <div className="ai-doc-bar">
        <span role="status">{t(left ? 'draft.left' : 'draft.allFilled', { n: left })}</span>
        {past.length > 0 && <button type="button" className="ai-act" onClick={undo}>{t('ai.sheetUndo')}</button>}
        <button type="button" className="console-btn primary" disabled={busy} aria-busy={busy} onClick={download}><Icon name="download" size={18} />Word</button>
      </div>
      <div className="ai-paper" role="group" aria-label={nameOf(doc)}>
        {body.split('\n').map((line, row) => {
          const [shown, look] = looks(line);
          return (
            <p key={`${row}:${line}`} className={look}>
              {shown.split(BLANK).map((part, i) => {
                if (i % 2 === 0) {
                  return part && (
                    <span key={i} role="textbox" tabIndex={0} aria-label={t('ai.sheetText')} contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false}
                      onKeyDown={(e) => { if (e.key === 'Escape') { e.currentTarget.textContent = part; e.currentTarget.blur(); } }}
                      onBlur={(e) => commit(row, i, part, e.currentTarget)}>{part}</span>
                  );
                }
                n += 1;
                const at = n;
                const value = all[part] || '';
                const same = values[part] === undefined && Boolean(value); // подставлено из такого же места выше
                const view = (focused !== at && value && forms[at]) || value;
                return (
                  <input key={i} aria-label={part} placeholder={hintOf(part)} className={same ? 'same' : undefined} title={same ? t('ai.sheetSame') : value ? undefined : t('ai.sheetGap')} value={view} maxLength={500} size={Math.min(Math.max((view || hintOf(part)).length, 5), 40)}
                    onFocus={() => setFocused(at)} onBlur={() => setFocused(null)}
                    onChange={(e) => { const { value: typed } = e.target; setValues((was) => ({ ...was, [part]: typed })); }}
                    onKeyDown={(e) => { if (e.key === 'Backspace' && !value) { e.preventDefault(); change(editLine(body, row, i, null)); } }} />
                );
              })}
            </p>
          );
        })}
      </div>
      <p className="ai-doc-hint">{t('ai.sheetHint')}</p>
    </div>
  );
}

/**
 * Лист, пока документ пишется: текст встаёт сюда строка за строкой, а не в беседу. До первых слов видна разметка будущего
 * документа. Править нельзя: это текст до проверки, готовый лист заменит его целиком.
 */
export function DocLive({ label, draft }) {
  const { t } = useTranslation();
  const paper = useRef(null);
  // недописанную строку придерживаем: слово и пустое место не должны появляться половиной
  const lines = sheetBody(String(draft || '').slice(0, String(draft || '').lastIndexOf('\n') + 1)).split('\n').filter(Boolean);
  // лист идёт за текстом, пока человек сам не ушёл вверх читать
  useEffect(() => {
    const box = paper.current?.parentElement?.parentElement;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 240) box.scrollTop = box.scrollHeight;
  }, [lines.length]);
  return (
    <div className="ai-doc">
      <div className="ai-doc-bar"><span role="status">{t(lines.length ? 'ai.docWriting' : 'ai.docPreparing', { name: label })}</span></div>
      <div className="ai-paper live" ref={paper} role="group" aria-label={label} aria-busy="true">
        {lines.length === 0 ? <div className="ai-paper-plan" aria-hidden="true"><i /><i /><i /><b /><u /><u /><u /><u /></div> : lines.map((line, row) => {
          const [shown, look] = looks(line);
          return <p key={row} className={[look, row === lines.length - 1 && 'now'].filter(Boolean).join(' ') || undefined}>{shown.split(BLANK).map((part, i) => (i % 2 ? <em key={i}>{hintOf(part)}</em> : part))}</p>;
        })}
      </div>
      <p className="ai-doc-hint">{t('ai.docLiveHint')}</p>
    </div>
  );
}

/** Строка документа в беседе: уголок того же листа, название и сколько осталось заполнить. */
export const DocRow = ({ doc, text, body, left, open, onOpen }) => {
  const { t } = useTranslation();
  return (
    <button type="button" className="ai-doc-row" aria-expanded={open} onClick={onOpen}>
      <span className="ai-doc-mini" aria-hidden="true">{(body ?? docSheet(text).body).slice(0, 420).replace(/[#>[\]]/g, '')}</span>
      <span><b>{nameOf(doc)}</b><small>{t(doc.live ? 'ai.docRowLive' : left ? 'ai.docRow' : 'ai.docRowReady', { n: left })}</small></span>
      <i>{t('ai.openDoc')}</i>
    </button>
  );
};

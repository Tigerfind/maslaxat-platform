import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import MarkdownMessage from '../MarkdownMessage';
import LawSources from '../LawSources';
import Icon from '../UI/Icon';
import ElexMark from '../Brand/ElexMark';
import ChatStyles from '../../pages/AI/ChatStyles';
import AnswerSheet from '../../pages/AI/AnswerSheet';
import LiveText from '../../pages/AI/LiveText';
import Thinking, { growLog } from '../../pages/AI/Thinking';
import { AskDock } from '../../pages/AI/Questions';
import { blocksOf, splitHeard } from '../../pages/AI/answerBlocks';
import { accent, langOf, shapeAnswer } from '../../pages/AI/aiFormat';
import { localAnswers, mentioned } from './chainLinks';

// Верблюжонок выходит отдельной выкладкой: нет файла — панель работает без него
const Camel = Object.values(import.meta.glob('../../pages/AI/Camel.js', { eager: true, import: 'default' }))[0];

const SHOWN = 12; // последних реплик беседы; вся она — в чате
const FILES = /\.(jpe?g|png|pdf|docx|txt)$/i;
// Номера листов ([e3]) — служебные: если elex всё же назвал их, человеку не показываем
const plain = (text) => String(text || '').replace(/\s*[[(](?:[epu]\d+|u[a-z0-9]{6,})(?:\s*,\s*(?:[epu]\d+|u[a-z0-9]{6,}))*[\])]/g, '');

/**
 * elex у доски — тот же, что в чате: та же беседа по делу, живой ход, ответ листом, верблюжонок. Ничего своего о деле не помнит:
 * сервер сам прикладывает к вопросу выжимку. Листы, о которых речь в ответе, — ссылками под ним.
 */
const BoardElex = ({ caseId, conversationId: known, go, nameOf, chain, who, pointed, onFiles, onLimit }) => {
  const { t, uiLang } = useTranslation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [talk, setTalk] = useState(known || null);
  const id = talk || known;
  const past = useQuery(['board-talk', id], () => clientService.aiChat.getChatHistory(id), { enabled: Boolean(id), staleTime: Infinity, retry: false });
  const [log, setLog] = useState([]); // сказанное здесь: { text, isUser } | ответ | { error }
  const [stage, setStage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const stop = useRef(null);
  const box = useRef(null);
  const field = useRef(null);
  const pick = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const old = Array.isArray(past.data) ? past.data.slice(-SHOWN) : [];
  const list = [...old, ...log];
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [list.length, busy, stage?.log?.length]);

  const local = localAnswers({ chain, who, t });
  const send = async (raw, { picked = false, key } = {}) => {
    const q = (raw ?? text).trim();
    if ((!q && !files.length) || busy) return;
    if (local[key]) { const { a, refs } = local[key](); setLog((l) => [...l, { text: q, isUser: true }, { text: a, refs, own: true }]); if (refs[0]) go(refs[0]); return; }
    const sent = files;
    const mine = { text: [q, sent.length > 0 && `📎 ${sent.map((f) => f.name).join(', ')}`].filter(Boolean).join('\n\n'), isUser: true };
    setLog((l) => [...l, mine]);
    setText(''); setFiles([]); setBusy(true); setStage(null);
    stop.current = new AbortController();
    const run = [];
    const onStage = (now) => { const next = growLog(run, now, Date.now()); run.splice(0, run.length, ...next); if (alive.current) setStage((was) => ({ ...was, ...now, log: [...run] })); };
    try {
      const room = id || await clientService.cabinet.openCaseChat(caseId);
      const r = await clientService.aiChat.sendMessage(q, room, sent, onStage, stop.current.signal, undefined, { picked, ui: uiLang });
      cache.invalidateQueries(['menu']);
      if (r.savedFiles) onFiles?.(); // приложенное легло в дело — доска дополнится
      if (!alive.current) return;
      const answer = { text: r.message || r.reply, sources: r.sources || [], blocks: r.blocks, live: true };
      setLog((l) => [...l, answer]);
      const first = mentioned(answer.text, chain, who.all)[0];
      if (first) go(first);
      if (!id) { cache.setQueryData(['board-talk', room], []); setTalk(room); }
    } catch (err) {
      if (!alive.current) return;
      const limited = err?.response?.status === 429;
      if (err?.code === 'ERR_CANCELED' || limited) { setLog((l) => l.filter((m) => m !== mine)); setText(q); setFiles(sent); if (limited) onLimit?.(); }
      else setLog((l) => [...l, { error: err?.response?.data?.error || t('ai.errorMsg'), again: q }]);
    } finally { if (alive.current) { setBusy(false); setStage(null); } }
  };
  const add = (e) => {
    const all = Array.from(e.target.files || []);
    e.target.value = '';
    const ok = all.filter((f) => FILES.test(f.name) && f.size <= 10 * 1024 * 1024);
    if (ok.length < all.length) toast.error(t('ai.fileTypes'));
    setFiles((was) => [...was, ...ok].slice(0, 5));
  };

  const last = list[list.length - 1];
  const asked = !busy && last && !last.isUser && last.blocks?.clarify;
  const draft = stage?.draft && splitHeard(stage.draft).text.replace(/[\p{L}\p{N}]+$/u, '');
  const answerOf = (m, i) => {
    const said = shapeAnswer(plain(m.text), m.sources || []);
    const blocks = blocksOf(said, m.blocks);
    const refs = m.refs || mentioned(m.text, chain, who.all);
    const lang = langOf(m.text);
    if (i === list.length - 1 && asked) return null; // вопрос стоит карточкой у поля
    return (
      <div key={i} className="board-ai-a">
        {m.own ? m.text.split('\n').map((x, n) => <p key={n}>{x}</p>)
          : m.live && !blocks.verdict ? <LiveText text={accent(said)} cites={[]} follow={false} onDone={() => setLog((l) => l.map((x) => (x === m ? { ...x, live: false } : x)))} />
            : blocks.verdict ? <AnswerSheet blocks={blocks} md={{ cites: [] }} lang={lang} onOption={i === list.length - 1 && !busy ? (o) => send(o, { picked: true }) : undefined} onType={() => field.current?.focus()} />
              : <MarkdownMessage text={accent(said)} cites={[]} />}
        {m.sources?.length > 0 && <details className="ai-fold"><summary><span>{t('ai.lawsCount', { n: m.sources.length }, lang)}</span></summary><LawSources sources={m.sources} lang={lang} explain={clientService.aiChat.explainLaw} /></details>}
        {refs.length > 0 && <p className="chain-ask-refs"><span>{t('cases.askOnBoard')}</span>{refs.slice(0, 6).map((x) => <button key={x} type="button" className="chain-link" onClick={() => go(x)}>{nameOf(x)}</button>)}</p>}
        {i === list.length - 1 && !busy && m.blocks?.next && <button type="button" className="ai-next" onClick={() => send(m.blocks.next, { picked: true })}><span>{m.blocks.next}</span></button>}
      </div>
    );
  };

  return (
    <aside className="board-ai" aria-label={t('cases.askTitle')}>
      <ChatStyles />
      <div className="board-ai-top"><ElexMark height={20} /><span>{t('cases.askKnows')}</span>
        {id && list.length > 0 && <button type="button" className="chain-link" onClick={() => navigate('/ai-chat', { state: { conversationId: id } })}>{t('cases.askWhole')}</button>}
      </div>
      <div className="board-ai-log" ref={box} aria-live="polite">
        {!list.length && !busy && (
          <div className="board-ai-empty">
            {Camel && <Camel pose="sit" />}
            <p>{t('cases.askHello')}</p>
          </div>
        )}
        {list.map((m, i) => (m.isUser ? <p key={i} className="chain-ask-q">{m.text}</p>
          : m.error || m.isError ? <p key={i} className="chain-unsure">{m.error || m.text} {m.again && !busy && <button type="button" className="chain-link" onClick={() => { setLog((l) => l.slice(0, -2)); send(m.again); }}>{t('common.retry')}</button>}</p>
            : answerOf(m, i)))}
        {busy && <Thinking camel compact={Boolean(draft)} writing={Boolean(draft)} stage={stage?.stage} found={stage?.found} sources={stage?.sources} log={stage?.log} understood={stage?.understood} lang={stage?.lang} files={files.length > 0} onWrong={() => stop.current?.abort()} />}
        {busy && draft?.trim() && <div className="board-ai-a ai-draft"><MarkdownMessage text={shapeAnswer(plain(draft), [])} cites={[]} /></div>}
      </div>
      {!busy && list.length === 0 && <div className="board-ai-quick">
        {['who', 'missing', 'refute', 'duty'].map((k) => <button key={k} type="button" className="chain-link" onClick={() => send(t(`cases.askQ_${k}`), { picked: true, key: k })}>{t(`cases.askQ_${k}`)}</button>)}
      </div>}
      {asked ? <AskDock clarify={last.blocks.clarify} lang={langOf(last.text)} onSend={(x) => send(x, { picked: true })} /> : (
        <form className="board-ai-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {pointed && !busy && <button type="button" className="board-ai-about" onClick={() => { setText((x) => `${t('cases.askAbout', { title: pointed.name || pointed.title })} ${x}`); field.current?.focus(); }}>{t('cases.askAboutThis', { title: pointed.name || pointed.title })}</button>}
          {files.length > 0 && <p className="board-ai-files">{files.map((f, i) => <span key={f.name + i}>{f.name} <button type="button" aria-label={t('ai.removeFile', { name: f.name })} onClick={() => setFiles((l) => l.filter((_, n) => n !== i))}>×</button></span>)}</p>}
          <textarea ref={field} value={text} rows={2} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder={t('cases.askPlaceholder')} aria-label={t('cases.askPlaceholder')}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <div>
            <input ref={pick} type="file" multiple hidden accept=".jpg,.jpeg,.png,.pdf,.docx,.txt" onChange={add} />
            <button type="button" className="board-ai-btn" aria-label={t('cases.askAttach')} title={t('cases.askAttach')} onClick={() => pick.current.click()}><Icon name="clip" size={19} /></button>
            {busy ? <button type="button" className="board-ai-btn go" aria-label={t('ai.stop')} onClick={() => stop.current?.abort()}><Icon name="stop" size={18} /></button>
              : <button type="submit" className="board-ai-btn go" aria-label={t('cases.askSend')} disabled={!text.trim() && !files.length}><Icon name="up" size={18} /></button>}
          </div>
        </form>
      )}
    </aside>
  );
};

export default BoardElex;

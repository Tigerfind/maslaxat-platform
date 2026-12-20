import React, { useRef } from 'react';
import { Dialog } from '@mui/material';
import Icon from '../UI/Icon';
import CallSign from './CallSign';
import { buzz } from '../../utils/haptics';
import { useTranslation } from '../../i18n';
import './ring.css';

/** Ромб на нити между кнопками: потянуть к «Принять» или к «Отклонить». Кнопки работают и простым нажатием. */
const Pull = ({ onLeft, onRight }) => {
  const line = useRef(null), from = useRef(null), armed = useRef(0);
  const set = (x) => { const s = line.current.parentNode.style; s.setProperty('--pull', x); s.setProperty('--way', line.current.offsetWidth / 2); };
  const move = (e) => {
    if (from.current === null) return;
    const half = line.current.offsetWidth / 2;
    const x = Math.max(-1, Math.min(1, (e.clientX - from.current) / half));
    set(x);
    const now = Math.abs(x) > 0.7 ? Math.sign(x) : 0;
    if (now && now !== armed.current) buzz('medium'); // дотянул: отпустишь — сработает
    armed.current = now;
  };
  const end = (e) => {
    if (from.current === null) return;
    from.current = null;
    line.current.removeAttribute('data-held');
    const way = e.type === 'pointerup' ? armed.current : 0;
    armed.current = 0;
    if (way) (way > 0 ? onRight : onLeft)(); else set(0);
  };
  return (
    <div className="call-line" ref={line} aria-hidden="true">
      <i onPointerDown={(e) => { from.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); line.current.setAttribute('data-held', ''); }} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
    </div>
  );
};

const IncomingCall = ({ call, soundBlocked, onSound, onAccept, onDecline }) => {
  const { t, language } = useTranslation();
  const name = call.callerName || t('call.someone');
  const at = call.startsAt && new Date(call.startsAt).toLocaleTimeString(language === 'en' ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' });
  const who = { lawyer: t('call.yourLawyer'), client: t('call.yourClient') }[call.callerRole] || t('call.incoming');
  return (
    <Dialog open aria-labelledby="incoming-call-title" aria-describedby="incoming-call-description" disableEscapeKeyDown slotProps={{ backdrop: { className: 'aip-dim' } }} PaperProps={{ className: 'ring' }}>
      <CallSign name={name} photo={call.callerAvatar} />
      <h2 id="incoming-call-title">{name}</h2>
      <p id="incoming-call-description">{who}{at && <><br />{t('call.consultationAt').replace('{time}', at)}</>}</p>
      {soundBlocked && <button type="button" className="ring-sound" onClick={onSound}>{t('call.enableSound')}</button>}
      <div className="ring-do">
        <button type="button" className="no" onClick={onDecline}><span><Icon name="phone" size={32} /></span>{t('call.decline')}</button>
        <Pull onLeft={onDecline} onRight={onAccept} />
        <button type="button" className="yes" onClick={onAccept} autoFocus={Boolean(window.matchMedia?.('(hover: hover)').matches)}><span><Icon name={['phone', 'audio'].includes(call.type) ? 'phone' : 'video'} size={32} /></span>{t('call.accept')}</button>
      </div>
    </Dialog>
  );
};

export default IncomingCall;

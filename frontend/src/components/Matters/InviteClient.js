import React, { useState } from 'react';
import { canShareLink, publicOrigin, shareLink } from '../../utils/native';
import { Dialog, useMediaQuery } from '@mui/material';
import { useMutation, useQuery } from 'react-query';
import { toast } from 'react-toastify';
import Icon from '../UI/Icon';
import TermsFields, { Field, TermsTotal } from './TermsFields';
import { errorText, field, linkBtn, matterFormat, text2 } from './matterUi';
import { ghostBtn, goldBtn } from '../Client/caseUi';
import matterService from '../../services/matterService';
import { tellNews } from '../../utils/news';
import { useTranslation } from '../../i18n';

/** Юрист зовёт своего клиента: условия → ссылка, которую он отправляет сам. invite — уже готовое приглашение из меню. */
const InviteClient = ({ invite, onClose }) => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const phone = useMediaQuery('(max-width:600px)');
  const [made, setMade] = useState(invite);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({ clientName: '', title: '', scope: '', rate: 0, hoursFrom: 2, hoursTo: 5 });
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  useQuery('matter-clients', matterService.clients, { enabled: !invite, onSuccess: ({ rate }) => setForm((prev) => (prev.rate ? prev : { ...prev, rate })) });
  const fail = (err) => toast.error(errorText(err, t));
  const make = useMutation(() => matterService.invite({ ...form, hoursFrom: Number(form.hoursFrom), hoursTo: Number(form.hoursTo) }), { onSuccess: (row) => { setMade(row); tellNews(); }, onError: fail });
  const revoke = useMutation(() => matterService.revokeInvite(made.id), { onSuccess: () => { tellNews(); toast.success(t('invite.revoked')); onClose(); }, onError: fail });

  const link = made && `${publicOrigin()}/invite/${made.token}`;
  const words = made && t('invite.message', { title: made.title });
  const copy = () => navigator.clipboard.writeText(`${words}\n${link}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => toast.error(t('common.error')));

  return (
    <Dialog open onClose={onClose} fullWidth fullScreen={phone} maxWidth="sm" aria-labelledby="invite-title" PaperProps={{ sx: { p: 'clamp(20px, 4vw, 32px)', color: 'var(--text)', background: 'var(--canvas)' } }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
        <h2 id="invite-title" style={{ flex: 1, margin: 0, fontSize: 22, fontWeight: 500, lineHeight: 1.3 }}>{made ? t('invite.ready', { name: made.clientName }) : t('invite.title')}</h2>
        <button type="button" onClick={onClose} aria-label={t('common.close')} style={{ width: 44, height: 44, margin: '-8px -10px 0 0', display: 'grid', placeItems: 'center', background: 'none', border: 0, color: 'var(--text2)', cursor: 'pointer' }}><Icon name="close" size={20} /></button>
      </div>
      {made ? <>
        <p style={{ ...text2, margin: '6px 0 18px' }}>{t('invite.readyHint', { date: f.fullDay(made.expiresAt) })}</p>
        <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t('invite.ready', { name: made.clientName })} style={{ ...field, fontSize: 14 }} />
        <p style={{ ...text2, marginTop: 10 }}>{made.title} · {t('invite.rate', { sum: f.money(made.rate) })} · {t('invite.cap', { n: made.hoursTo }).toLowerCase()}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 20 }}>
          <button type="button" onClick={copy} style={goldBtn} aria-live="polite">{t(copied ? 'invite.copied' : 'invite.copy')}</button>
          <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(words)}`} target="_blank" rel="noreferrer" style={{ ...ghostBtn, textDecoration: 'none' }}>{t('invite.telegram')}</a>
          {phone && canShareLink() && <button type="button" onClick={() => shareLink({ text: words, url: link })} style={ghostBtn}>{t('invite.share')}</button>}
        </div>
        <button type="button" disabled={revoke.isLoading} onClick={() => revoke.mutate()} style={{ ...linkBtn, marginTop: 14, textAlign: 'left', color: 'var(--text2)' }}>{t('invite.revoke')}</button>
      </> : <>
        <p style={{ ...text2, margin: '6px 0 12px' }}>{t('invite.hint')}</p>
        {/* что это даёт самому юристу — ради чего звать клиента сюда, а не в мессенджер */}
        <ul className="invite-gains">{(Array.isArray(t('invite.gains')) ? t('invite.gains') : []).map((line) => <li key={line}>{line}</li>)}</ul>
        <form onSubmit={(e) => { e.preventDefault(); make.mutate(); }} style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          <Field label={t('invite.name')}><input style={field} value={form.clientName} onChange={(e) => set({ clientName: e.target.value })} placeholder={t('invite.namePlace')} minLength={2} maxLength={120} autoFocus required /></Field>
          <TermsFields form={form} set={set} />
          <div style={{ flex: '1 1 100%' }}>
            <TermsTotal form={form} />
            <button type="submit" disabled={make.isLoading} style={{ ...goldBtn, marginTop: 16 }}>{t('invite.make')}</button>
          </div>
        </form>
      </>}
    </Dialog>
  );
};

export default InviteClient;

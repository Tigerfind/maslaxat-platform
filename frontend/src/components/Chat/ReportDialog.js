import React, { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, RadioGroup, FormControlLabel, Radio, TextField } from '@mui/material';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useTranslation } from '../../i18n';

const REASONS = ['wrong', 'abuse', 'spam', 'other'];

/**
 * Жалоба на ответ elex или на переписку (App Store 1.2, Google Play UGC). Уходит обращением в поддержку (POST /support):
 * его видит админ в «Поддержке» и получает уведомление — отдельной таблицы и правок сервера не нужно.
 * context — что именно обжалуют (номер беседы или консультации, текст); обрезается под предел обращения в 5000 знаков.
 */
const ReportDialog = ({ open, onClose, subject, context, onSent }) => {
  const { t } = useTranslation();
  const [reason, setReason] = useState('wrong');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    setSending(true);
    const head = `${t(`report.reason_${reason}`)}${note.trim() ? `\n${note.trim()}` : ''}`;
    try {
      await api.post('/support', { subject, message: `${head}\n\n${context}`.slice(0, 5000) });
      toast.success(t('report.sent'));
      setNote('');
      onSent?.();
      onClose();
    } catch (e) {
      toast.error(t('report.error'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('report.title')}</DialogTitle>
      <DialogContent>
        <RadioGroup value={reason} onChange={(e) => setReason(e.target.value)} aria-label={t('report.title')}>
          {REASONS.map((r) => <FormControlLabel key={r} value={r} control={<Radio />} label={t(`report.reason_${r}`)} />)}
        </RadioGroup>
        <TextField fullWidth multiline minRows={2} maxRows={5} value={note} onChange={(e) => setNote(e.target.value.slice(0, 1000))} placeholder={t('report.note')} inputProps={{ 'aria-label': t('report.note') }} sx={{ mt: 1 }} />
        <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--text2)' }}>{t('report.hint')}</p>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('report.cancel')}</Button>
        <Button variant="contained" onClick={send} disabled={sending}>{t('report.send')}</Button>
      </DialogActions>
    </Dialog>
  );
};

export default ReportDialog;

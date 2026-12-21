import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'react-toastify';
import {
  Box, Container, Button, CircularProgress, Table, TableBody, TableCell, TableHead, TableRow, TableContainer, Paper,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, Stack, FormControlLabel, Checkbox,
  ToggleButton, ToggleButtonGroup, Autocomplete, InputAdornment, useMediaQuery,
} from '@mui/material';
import { Add, SearchOutlined } from '../../components/UI/iconSet';
import adminService from '../../services/adminService';
import { axelionColors } from '../../theme/axelionTheme';
import { useTranslation } from '../../i18n';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import ResponsiveDataView, { MobileDataField } from '../../components/UI/ResponsiveDataView';

const FILTERS = ['all', 'active', 'forever', 'expired'];
const STATUS_COLOR = {
  active: axelionColors.textPrimary, forever: axelionColors.gold, expired: axelionColors.error, off: axelionColors.textMuted,
};
const in30days = () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

/** Платные и выданные вручную планы: кто, какой, до когда, откуда; выдать и отключить без платежей. */
const AdminSubscriptionsPage = () => {
  const { t, language } = useTranslation();
  const phone = useMediaQuery('(max-width:599px)');
  const dateLocale = language === 'en' ? 'en-US' : language === 'uz' ? 'uz-UZ' : 'ru-RU';

  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null); // { user, plan, forever, until }
  const [saving, setSaving] = useState(false);
  const [offFor, setOffFor] = useState(null);
  const [people, setPeople] = useState([]);
  const [peopleQ, setPeopleQ] = useState('');
  const searchRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setRows(await adminService.subscriptions.list({ status, q: q.trim() || undefined }));
      setError(null);
    } catch (e) { setError(e); setRows([]); }
  }, [status, q]);
  useEffect(() => { const id = setTimeout(load, q ? 300 : 0); return () => clearTimeout(id); }, [load, q]);

  // «/» ставит курсор в поиск, как в остальных списках с поиском
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !form && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [form]);

  // Поиск человека для выдачи плана
  useEffect(() => {
    if (!form || form.locked || peopleQ.trim().length < 2) { setPeople([]); return undefined; }
    const id = setTimeout(() => {
      adminService.users.getUsers({ search: peopleQ.trim(), limit: 8 })
        .then((r) => setPeople(r.users || [])).catch(() => setPeople([]));
    }, 300);
    return () => clearTimeout(id);
  }, [peopleQ, form]);

  const openGive = (row) => setForm(row ? {
    user: row.user, locked: true, plan: row.plan,
    forever: !row.expiresAt,
    until: row.expiresAt && row.status !== 'expired' ? String(row.expiresAt).slice(0, 10) : in30days(),
  } : { user: null, plan: 'pro', forever: true, until: in30days() });

  const save = async () => {
    setSaving(true);
    try {
      await adminService.subscriptions.set(form.user.id, { plan: form.plan, expiresAt: form.forever ? null : form.until });
      toast.success(t('adminSubs.saved'));
      setForm(null);
      load();
    } catch (e) { toast.error(e.response?.data?.error || t('common.error')); } finally { setSaving(false); }
  };

  const turnOff = async () => {
    setSaving(true);
    try {
      await adminService.subscriptions.set(offFor.userId, { plan: 'free' });
      setRows((prev) => prev.filter((r) => r.userId !== offFor.userId));
      toast.success(t('adminSubs.offDone'));
      setOffFor(null);
    } catch (e) { toast.error(e.response?.data?.error || t('common.error')); } finally { setSaving(false); }
  };

  const until = (r) => (!r.expiresAt ? '—' : new Date(r.expiresAt).toLocaleDateString(dateLocale));
  const source = (r) => (!r.source ? t('adminSubs.src_none')
    : r.source.startsWith('promo:') ? t('adminSubs.src_promo', { code: r.source.slice(6) })
      : t(`adminSubs.src_${r.source}`));
  const who = (u) => (
    <>
      <Box component="b" sx={{ fontWeight: 600 }}>{u?.name || '—'}</Box>
      <Box sx={{ fontSize: 13, color: axelionColors.textSecondary }}>{[u?.email, u?.phone].filter(Boolean).join(' · ')}</Box>
    </>
  );
  const statusText = (r) => <Box component="span" sx={{ color: STATUS_COLOR[r.status], fontWeight: r.status === 'forever' ? 600 : 400 }}>{t(`adminSubs.st_${r.status}`)}</Box>;
  const actions = (r) => (
    <Stack direction="row" spacing={1} justifyContent={phone ? 'flex-start' : 'flex-end'}>
      <Button size="small" onClick={() => openGive(r)} sx={{ textTransform: 'none', color: axelionColors.textSecondary }}>{t('adminSubs.change')}</Button>
      {r.status !== 'expired' && (
        <Button size="small" onClick={() => setOffFor(r)} sx={{ textTransform: 'none', color: axelionColors.error }}>{t('adminSubs.off')}</Button>
      )}
    </Stack>
  );

  return (
    <GlassShell active="/admin/subscriptions" title={t('adminSubs.title')} role="admin">
      <Container maxWidth="lg" disableGutters>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
          <TextField inputRef={searchRef} size="small" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('adminSubs.search')}
            sx={{ flex: 1, maxWidth: { sm: 360 } }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchOutlined sx={{ fontSize: 18 }} /></InputAdornment> }} />
          {/* Фильтр — текстовые вкладки с бронзовой чертой, как вкладки «Клиент / Юрист» на входе */}
          <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 0.5 }} role="tablist" aria-label={t('adminSubs.status')}>
            {FILTERS.map((f) => (
              <Box key={f} component="button" type="button" role="tab" aria-selected={status === f} onClick={() => setStatus(f)}
                sx={{
                  minHeight: 40, px: 0, border: 0, background: 'none', font: 'inherit', fontSize: 14, cursor: 'pointer',
                  color: status === f ? axelionColors.textPrimary : axelionColors.textMuted, fontWeight: status === f ? 600 : 400,
                  boxShadow: status === f ? `inset 0 -2px 0 ${axelionColors.gold}` : 'none',
                }}>
                {f === 'all' ? t('adminSubs.all') : t(`adminSubs.st_${f}`)}
              </Box>
            ))}
          </Stack>
          <Box sx={{ flex: { sm: 1 } }} />
          <Button startIcon={<Add />} onClick={() => openGive(null)} variant="contained"
            sx={{ bgcolor: axelionColors.gold, boxShadow: 'none', textTransform: 'none', '&:hover': { bgcolor: axelionColors.goldDark, boxShadow: 'none' } }}>
            {t('adminSubs.give')}
          </Button>
        </Stack>

        {rows === null ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress sx={{ color: axelionColors.gold }} /></Box>
        ) : error ? (
          <ErrorState error={error} onRetry={load} />
        ) : rows.length === 0 ? (
          <Box sx={{ textAlign: 'center', py: 4, color: axelionColors.textMuted }}>
            {status === 'all' && !q ? t('adminSubs.empty') : t('adminSubs.emptyFilter')}
          </Box>
        ) : (
          <ResponsiveDataView
            items={rows}
            mobileLabel={t('adminSubs.title')}
            renderMobileItem={(r) => (
              <Stack spacing={1.25}>
                <Box>{who(r.user)}</Box>
                <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                  <MobileDataField label={t('adminSubs.plan')}>{t(`aiLimit.plan_${r.plan}`)}</MobileDataField>
                  <MobileDataField label={t('adminSubs.status')}>{statusText(r)}</MobileDataField>
                  <MobileDataField label={t('adminSubs.until')}>{until(r)}</MobileDataField>
                  <MobileDataField label={t('adminSubs.source')}>{source(r)}</MobileDataField>
                </Box>
                {actions(r)}
              </Stack>
            )}
            desktop={(
              <Paper sx={{ border: `1px solid ${axelionColors.borderLight}`, borderRadius: '8px', overflow: 'hidden', boxShadow: 'none' }}>
                <TableContainer>
                  <Table>
                    <TableHead>
                      <TableRow sx={{ bgcolor: axelionColors.bgCream }}>
                        <TableCell>{t('adminSubs.person')}</TableCell>
                        <TableCell>{t('adminSubs.plan')}</TableCell>
                        <TableCell>{t('adminSubs.status')}</TableCell>
                        <TableCell>{t('adminSubs.until')}</TableCell>
                        <TableCell>{t('adminSubs.source')}</TableCell>
                        <TableCell />
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={r.userId}>
                          <TableCell>{who(r.user)}</TableCell>
                          <TableCell>{t(`aiLimit.plan_${r.plan}`)}</TableCell>
                          <TableCell>{statusText(r)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{until(r)}</TableCell>
                          <TableCell sx={{ fontSize: 13, color: axelionColors.textSecondary }}>{source(r)}</TableCell>
                          <TableCell align="right">{actions(r)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Paper>
            )}
          />
        )}
        <Box sx={{ mt: 2, fontSize: 13, color: axelionColors.textMuted }}>{t('adminSubs.note')}</Box>
      </Container>

      <Dialog open={Boolean(form)} onClose={() => setForm(null)} maxWidth="xs" fullWidth fullScreen={phone}
        PaperProps={{ component: 'form', onSubmit: (e) => { e.preventDefault(); if (form?.user && (form.forever || form.until) && !saving) save(); } }}>
        <DialogTitle>{form?.locked ? t('adminSubs.change') : t('adminSubs.give')}</DialogTitle>
        {form && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
            {form.locked ? <Box>{who(form.user)}</Box> : (
              <Autocomplete
                options={people}
                value={form.user}
                onChange={(_, u) => setForm({ ...form, user: u })}
                onInputChange={(_, v) => setPeopleQ(v)}
                getOptionLabel={(u) => [u.name, u.email || u.phone].filter(Boolean).join(' · ')}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                filterOptions={(x) => x}
                noOptionsText={peopleQ.trim().length < 2 ? t('adminSubs.whoHint') : t('adminSubs.notFound')}
                renderInput={(params) => <TextField {...params} autoFocus label={t('adminSubs.who')} />}
              />
            )}
            <ToggleButtonGroup exclusive fullWidth size="small" value={form.plan} onChange={(_, v) => v && setForm({ ...form, plan: v })} aria-label={t('adminSubs.plan')}>
              <ToggleButton value="basic" sx={{ textTransform: 'none' }}>{t('aiLimit.plan_basic')}</ToggleButton>
              <ToggleButton value="pro" sx={{ textTransform: 'none' }}>{t('aiLimit.plan_pro')}</ToggleButton>
            </ToggleButtonGroup>
            <FormControlLabel control={<Checkbox checked={form.forever} onChange={(e) => setForm({ ...form, forever: e.target.checked })} />} label={t('adminSubs.forever')} />
            {!form.forever && (
              <TextField type="date" label={t('adminSubs.untilDate')} value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })}
                InputLabelProps={{ shrink: true }} inputProps={{ min: new Date().toISOString().slice(0, 10) }} />
            )}
            <Box sx={{ fontSize: 13, color: axelionColors.textMuted }}>{t('adminSubs.note')}</Box>
          </DialogContent>
        )}
        <DialogActions sx={{ px: 3, pb: 'max(16px, env(safe-area-inset-bottom))' }}>
          <Button onClick={() => setForm(null)} sx={{ color: axelionColors.textMuted, textTransform: 'none' }}>{t('common.cancel')}</Button>
          <Button type="submit" disabled={saving || !form?.user || (!form?.forever && !form?.until)} variant="contained"
            sx={{ bgcolor: axelionColors.gold, boxShadow: 'none', textTransform: 'none', '&:hover': { bgcolor: axelionColors.goldDark } }}>
            {saving ? t('adminPromo.saving') : t('adminSubs.give')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(offFor)}
        title={t('adminSubs.offConfirm', { name: offFor?.user?.name || offFor?.user?.email || '' })}
        message={t('adminSubs.offNote')}
        confirmLabel={t('adminSubs.off')}
        danger
        busy={saving}
        onConfirm={turnOff}
        onClose={() => setOffFor(null)}
      />
    </GlassShell>
  );
};

export default AdminSubscriptionsPage;

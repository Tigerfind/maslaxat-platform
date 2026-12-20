import React, { useState, useEffect } from 'react';
import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';
import { StarOutlineRounded } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import lawyerService from '../../services/lawyerService';
import MonthBars from '../../components/UI/MonthBars';
import PracticeCharts from '../../components/Lawyer/PracticeCharts';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import { useTranslation } from '../../i18n';

const fmtMoney = (n) => (Number(n) || 0).toLocaleString('ru-RU');

const LawyerAnalyticsPage = () => {
  const { t, language } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await lawyerService.dashboard.getAnalytics();
      setData(res);
      setFailed(null);
    } catch (e) {
      setData(null);
      setFailed(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openWithdraw = () => {
    setWithdrawAmount(String(Math.floor(Number(data?.balance) || 0)));
    setWithdrawOpen(true);
  };

  const submitWithdraw = async () => {
    const amt = Number(withdrawAmount);
    const bal = Number(data?.balance) || 0;
    if (!Number.isFinite(amt) || amt <= 0 || amt > bal) {
      toast.error(t('analytics.withdrawInvalid'));
      return;
    }
    setWithdrawing(true);
    try {
      const res = await lawyerService.payments.withdraw(amt);
      toast.success(res?.message || t('analytics.withdrawOk'));
      setWithdrawOpen(false);
      await load(); // обновить баланс
    } catch (e) {
      toast.error(e.response?.data?.error || t('analytics.withdrawErr'));
    } finally {
      setWithdrawing(false);
    }
  };

  const income = data?.monthlyIncome || [];
  const funnel = data?.funnel || {};
  const rb = data?.ratingBreakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  const maxRb = Math.max(1, ...Object.values(rb));
  const balance = Number(data?.balance) || 0;
  const base = Math.max(1, funnel.requests || 0);
  const steps = [
    { label: t('analytics.requests'), value: funnel.requests || 0 },
    { label: t('analytics.accepted'), value: funnel.accepted || 0, rate: funnel.acceptRate },
    { label: t('analytics.completed'), value: funnel.completed || 0, rate: funnel.completeRate, lead: true },
  ];
  const meter = (pct, lead) => (
    <span className="console-meter"><i style={{ width: `${pct}%`, ...(!lead && { background: 'var(--text3)' }) }} /></span>
  );

  return (
    <GlassShell active="/lawyer/analytics" title={t('analytics.title')} subtitle={t('analytics.subtitle')} role="lawyer">
      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        {failed && !loading ? <ErrorState error={failed} onRetry={load} /> : loading || !data ? (
          <p className="console-empty">{loading ? t('common.loading') : t('analytics.noData')}</p>
        ) : (
          <>
            {/* Лента цифр: сначала то, что можно забрать */}
            <dl className="console-figures">
              <div>
                <dt>{t('analytics.balance')}</dt>
                <dd className="lead">
                  {fmtMoney(balance)}
                  <small>{t('analytics.pending')}: {fmtMoney(data.pendingBalance)}</small>
                </dd>
              </div>
              <div>
                <dt>{t('analytics.totalIncome')}</dt>
                <dd>{fmtMoney(data.totalIncome)}<small>{t('analytics.sum6mo')}</small></dd>
              </div>
              <div>
                <dt>{t('analytics.avgRating')}</dt>
                <dd>{data.avgRating || '—'}<small>{data.totalReviews} {t('analytics.reviews')}</small></dd>
              </div>
            </dl>
            <p className="console-foot" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 16px', margin: '16px 0 28px' }}>
              <button type="button" className="console-btn primary" onClick={openWithdraw} disabled={balance <= 0}>{t('analytics.withdraw')}</button>
              {t('analytics.withdrawHint')}
            </p>

            {/* Доход по месяцам: главный и единственный график страницы */}
            <section className="console-section">
              <h2 className="console-h" style={{ marginBottom: 16 }}>{t('analytics.monthlyIncome')}</h2>
              <MonthBars
                rows={income.map((m) => ({ month: m.month, value: m.income, note: `${m.count} ${t('analytics.consultShort')}` }))}
                format={(v) => `${fmtMoney(v)} ${t('analytics.sumShort')}`}
                emptyText={t('analytics.incomeEmpty')} language={language} label={t('analytics.monthlyIncome')}
              />
            </section>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', columnGap: 40 }}>
              <section className="console-section">
                <h2 className="console-h">{t('analytics.funnel')}</h2>
                {steps.map((s) => (
                  <div key={s.label} className="console-scale">
                    <span>{s.label}{s.rate != null ? ` · ${s.rate}%` : ''}</span>
                    <b>{s.value}</b>
                    {meter(Math.round((s.value / base) * 100), s.lead)}
                  </div>
                ))}
              </section>
              <section className="console-section">
                <h2 className="console-h">{t('analytics.ratings')}</h2>
                {[5, 4, 3, 2, 1].map((star) => (
                  <div key={star} className="console-scale">
                    <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>{star} <StarOutlineRounded sx={{ fontSize: 14, color: 'var(--text3)' }} /></span>
                    <b>{rb[star] || 0}</b>
                    {meter(Math.round(((rb[star] || 0) / maxRb) * 100), star >= 4)}
                  </div>
                ))}
              </section>
            </div>
            <PracticeCharts />
          </>
        )}
      </div>

      <Dialog open={withdrawOpen} onClose={() => !withdrawing && setWithdrawOpen(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { m: { xs: 1, sm: 4 }, maxHeight: { xs: 'calc(100dvh - 16px)', sm: 'calc(100% - 64px)' } } }}>
        <DialogTitle>{t('analytics.withdrawTitle')}</DialogTitle>
        <DialogContent dividers>
          <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 18 }}>
            {t('analytics.withdrawAvailable')}: {fmtMoney(data?.balance)} {t('analytics.sumShort')}
          </div>
          <TextField autoFocus fullWidth type="number" inputProps={{ min: 1, max: Math.floor(Number(data?.balance) || 0) }} value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} />
        </DialogContent>
        <DialogActions sx={{ p: 2, flexWrap: 'wrap', pb: 'max(16px, env(safe-area-inset-bottom))' }}>
          <Button onClick={() => setWithdrawOpen(false)} disabled={withdrawing}>{t('analytics.cancel')}</Button>
          <Button onClick={submitWithdraw} disabled={withdrawing} variant="contained" sx={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            {withdrawing ? <CircularProgress size={16} sx={{ color: 'inherit' }} /> : t('analytics.withdrawSubmit')}
          </Button>
        </DialogActions>
      </Dialog>
    </GlassShell>
  );
};

export default LawyerAnalyticsPage;

import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import { useTranslation } from '../../i18n';
import { lawyerReviewsService } from '../../services/lawyerService';

/*
  ─────────────────────────────────────────────────────────────
  LAWYER REVIEWS  (/lawyer/reviews)
  Ported 1:1 from ClaudeDesign → lawyer/03_REVIEWS.html.
  What it shows / how it works:
   • Left sticky card: average rating + star distribution bars.
       Clicking a distribution row filters the list by that rating.
   • Right column: tabs (Все / Положительные / С комментариями)
       + review cards (avatar, stars, comment, your-reply block, reply / like).
   • Data  ← lawyerReviewsService.getReviews()  { reviews, stats }
   • Reply → lawyerReviewsService.replyToReview(id, text)
   • (отметки «полезно» у юриста нет)
  Chrome (sidebar + topbar + dark toggle + lang + bell) = <GlassShell>.
  ─────────────────────────────────────────────────────────────
*/

const stars = (n) => '★★★★★'.slice(0, Math.max(0, Math.min(5, Math.round(n))));

const fmtDate = (d) => {
  if (!d) return '';
  try {
    return new Date(d).toLocaleDateString(document.documentElement.lang || 'ru', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return String(d);
  }
};

const TABS = [
  { key: 'all', lk: 'tabAll' },
  { key: 'positive', lk: 'tabPositive' },
  { key: 'commented', lk: 'tabCommented' },
];

const LawyerReviewsPage = () => {
  const { t } = useTranslation();
  const [reviews, setReviews] = useState([]);
  const [stats, setStats] = useState({ average: 0, total: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(null);
  const [tab, setTab] = useState('all');
  const [filterRating, setFilterRating] = useState(null);
  const [replyingId, setReplyingId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [savingReply, setSavingReply] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(null);
    try {
      const data = await lawyerReviewsService.getReviews({ limit: 100 });
      setReviews(Array.isArray(data?.reviews) ? data.reviews : []);
      if (data?.stats) setStats(data.stats);
    } catch (err) {
      setFailed(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // «Полезно» юрист не ставит на СВОИ отзывы (бэкенд всегда 403), поэтому в кабинете
  // показываем счётчик только для чтения — кнопка handleLike убрана как всегда-ошибка.

  const openReply = (r) => {
    setReplyingId(r.id);
    setReplyText(r.reply || r.replyText || '');
  };

  const submitReply = async (id) => {
    if (!replyText.trim()) return;
    setSavingReply(true);
    try {
      await lawyerReviewsService.replyToReview(id, replyText.trim());
      setReviews((prev) => prev.map((r) => (r.id === id ? { ...r, reply: replyText.trim() } : r)));
      setReplyingId(null);
      setReplyText('');
      toast.success(t('lawyerPanel.replyAdded'));
    } catch (err) {
      toast.error(err.response?.data?.error || t('lawyerPanel.genericError'));
    } finally {
      setSavingReply(false);
    }
  };

  const filtered = reviews.filter((r) => {
    if (filterRating && r.rating !== filterRating) return false;
    if (tab === 'positive' && r.rating < 4) return false;
    if (tab === 'commented' && !(r.comment && r.comment.trim())) return false;
    return true;
  });

  return (
    <GlassShell active="/lawyer/reviews" title={t('lawyerPanel.reviewsTitle')} role="lawyer">
      <div className="lawyer-reviews-grid" style={{ maxWidth: 1060, minWidth: 0, margin: '0 auto', display: 'grid', gridTemplateColumns: 'minmax(240px, 280px) minmax(0, 1fr)', gap: 40, alignItems: 'start' }}>

        {/* Слева: оценка и шкалы, каждая шкала — фильтр */}
        <div style={{ position: 'sticky', top: 0 }}>{/* без своего фона: под колонкой ничего не проезжает, а фон давал второй слой на телефоне */}
          <dl className="console-figures" style={{ marginBottom: 12, paddingLeft: 10 }}>
            <div>
              <dt>{t('lawyers.reviewsLabel')}: {stats.total || 0}</dt>
              <dd className="lead" style={{ fontSize: 52, lineHeight: 1.1 }}>{stats.total ? Number(stats.average || 0).toFixed(1) : '—'}</dd>
            </div>
          </dl>
          {[5, 4, 3, 2, 1].map((star) => {
            const count = stats.distribution?.[star] || 0;
            const pct = stats.total ? Math.round((count / stats.total) * 100) : 0;
            const active = filterRating === star;
            return (
              <button type="button" key={star} className="console-scale" onClick={() => setFilterRating(active ? null : star)} aria-pressed={active}>
                <span aria-label={`${star} / 5`} style={{ color: 'var(--accent-dark)' }}>{stars(star)}</span>
                <b>{count}</b>
                <span className="console-meter"><i style={{ width: `${pct}%` }} /></span>
              </button>
            );
          })}
          {filterRating && (
            <button type="button" className="thread-action" style={{ marginLeft: 10 }} onClick={() => setFilterRating(null)}>{t('lawyerPanel.resetFilter')}</button>
          )}
        </div>

        {/* Справа: строки отзывов. Раскрыты те, что ждут ответа */}
        <div style={{ minWidth: 0 }}>
          <div className="console-tabs" role="tablist" aria-label={t('lawyerPanel.reviewsTitle')}>
            {TABS.map((tb) => (
              <button type="button" role="tab" aria-selected={tab === tb.key} key={tb.key} className="console-tab" onClick={() => setTab(tb.key)}>
                {t('lawyerPanel.' + tb.lk)}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="console-empty">{t('lawyerPanel.loadingReviews')}</p>
          ) : failed ? (
            <ErrorState error={failed} onRetry={load} title={t('lawyerPanel.loadReviewsError')} />
          ) : filtered.length === 0 ? (
            <p className="console-empty">
              {t('lawyerPanel.noReviews')}. {reviews.length ? (
                <button type="button" className="thread-action" onClick={() => { setTab('all'); setFilterRating(null); }}>{t('lawyerPanel.resetFilter')}</button>
              ) : t('lawyerPanel.reviewsAppear')}
            </p>
          ) : filtered.map((rv) => {
            const reply = rv.reply || rv.replyText;
            const helpful = rv.helpful ?? rv.helpfulCount ?? 0;
            return (
              <details key={rv.id} className="console-fold padded" open={!reply}>
                <summary>
                  <div className="lawyer-review-header" style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 16px' }}>
                    <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--text)' }}>{rv.clientName || t('lawyerPanel.clientFallback')}</span>
                    <span aria-label={`${rv.rating} / 5`} style={{ fontSize: 14, color: 'var(--accent-dark)' }}>{stars(rv.rating)}</span>
                    <span style={{ fontSize: 13, color: 'var(--text3)' }}>{fmtDate(rv.date)}{reply ? ` · ${t('lawyerPanel.yourReply').toLowerCase()}` : ''}</span>
                  </div>
                </summary>

                {rv.comment && <p style={{ fontSize: 15, lineHeight: 1.6, color: 'var(--text2)', margin: '0 0 12px', maxWidth: 680, overflowWrap: 'anywhere' }}>{rv.comment}</p>}

                {reply && (
                  <p style={{ margin: '0 0 12px', paddingLeft: 16, borderLeft: '2px solid var(--accent)', fontSize: 15, lineHeight: 1.55, color: 'var(--text)', maxWidth: 680, overflowWrap: 'anywhere' }}>
                    <span style={{ display: 'block', fontSize: 13, color: 'var(--accent-dark)' }}>{t('lawyerPanel.yourReply')}</span>
                    {reply}
                  </p>
                )}

                {replyingId === rv.id ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 680 }}>
                    <textarea
                      autoFocus
                      rows={3}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submitReply(rv.id); if (e.key === 'Escape') { setReplyingId(null); setReplyText(''); } }}
                      aria-label={t('lawyerPanel.replyPlaceholder')}
                      placeholder={t('lawyerPanel.replyPlaceholder')}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 16, color: 'var(--text)', fontFamily: 'inherit', resize: 'vertical' }}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button type="button" className="console-btn primary" onClick={() => submitReply(rv.id)} disabled={savingReply || !replyText.trim()}>
                        {savingReply ? t('lawyerPanel.sending') : t('lawyerPanel.send')}
                      </button>
                      <button type="button" className="console-btn" onClick={() => { setReplyingId(null); setReplyText(''); }}>{t('lawyerPanel.cancel')}</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    {!reply && <button type="button" className="console-btn" onClick={() => openReply(rv)}>{t('lawyerPanel.reply')}</button>}
                    {helpful > 0 && <span style={{ fontSize: 13, color: 'var(--text3)' }}>♥ {helpful}</span>}
                  </div>
                )}
              </details>
            );
          })}
        </div>
      </div>
      <style>{`
        @media(max-width:760px){
          .lawyer-reviews-grid{grid-template-columns:minmax(0,1fr) !important;gap:24px !important}
          .lawyer-reviews-grid>div:first-child{position:static !important}
        }
      `}</style>
    </GlassShell>
  );
};

export default LawyerReviewsPage;

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { CheckCircleOutline, VideocamOutlined, CallOutlined, ChatBubbleOutline, StarBorderOutlined, PaymentsOutlined, PeopleAltOutlined, SavingsOutlined, StarOutlined, PowerSettingsNewOutlined, HourglassEmptyOutlined, ErrorOutlineOutlined } from '../../components/UI/iconSet';
import lawyerService from '../../services/lawyerService';
import { launchConsultation } from '../../services/meetingLauncher';
import OnboardingWizard from '../../components/Lawyer/OnboardingWizard';
import DashboardExtras from '../../components/Lawyer/DashboardExtras';
import DayConsole from '../../components/Lawyer/DayConsole';
import GlassShell from '../../components/GlassKit/GlassShell';
import NewRequests from '../../components/Lawyer/NewRequests';
import api from '../../services/api';
import { useNews } from '../../utils/news';
import { nearDate } from '../../utils/nearDate';
import { useTranslation } from '../../i18n';

/*
  ─────────────────────────────────────────────────────────────
  LAWYER DASHBOARD  (/lawyer/dashboard)
  Ported 1:1 from ClaudeDesign → design/lawyer/01_DASHBOARD.html.
  Layout:
   • 4 glass stat cards        ← lawyerService.dashboard.getStats()
   • Row: incoming requests    ← lawyerService.consultation.getConsultationRequests('pending')
          (1.4fr) + weekly     accept/reject → accept/rejectConsultationRequest
          activity (1fr)       ← stats.weeklyActivity + responseRate/rating footer
   • Upcoming consultations    ← lawyerService.dashboard.getPendingConsultations()
          "Начать" → video/chat, "Календарь →" → /lawyer/schedule
   • Recent reviews (kept —    ← lawyerService.dashboard.getRecentReviews(3)
          not in mockup, see report)
  Online/offline toggle kept as an in-content pill (no home in mockup).
  Chrome (sidebar + topbar + dark + lang + bell) = <GlassShell role="lawyer">.
  New lawyers (0 cases & 0 reviews) → <OnboardingWizard/>.
  ─────────────────────────────────────────────────────────────
*/

const glassCard = {
  background: 'transparent',
  borderTop: '1px solid var(--border)',
  borderRadius: 0,
};

const AV_BG = [
  'linear-gradient(135deg,#B8956E,#8B7355)',
  'linear-gradient(135deg,#6A8A9A,#4A6A7A)',
  'linear-gradient(135deg,#7A9A6B,#5A7A4B)',
  'linear-gradient(135deg,#C4A35A,#9A7B3A)',
];

const initialsOf = (name = '') =>
  name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'К';

const LawyerDashboardGlass = () => {
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const DAYS = t('lawyerPanel.days');

  const [stats, setStats] = useState(null);
  const [consultations, setConsultations] = useState([]);
  const [consultationRequests, setConsultationRequests] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [acceptingBookings, setAcceptingBookings] = useState(true);
  const [onboardingDone, setOnboardingDone] = useState(false);

  useEffect(() => {
    loadDashboardData();
    // Initial load only; accept/reject actions refresh explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useNews(() => loadDashboardData(true)); // новая запись появляется сама
  const [greeting, setGreeting] = useState('');
  useEffect(() => { api.get('/lawyer/profile').then((r) => setGreeting(r.data?.profile?.greeting || '')).catch(() => {}); }, []);

  const loadDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [statsData, consultationsData, requestsData, reviewsData] = await Promise.all([
        lawyerService.dashboard.getStats(),
        lawyerService.dashboard.getPendingConsultations(),
        lawyerService.consultation.getConsultationRequests('pending'),
        lawyerService.dashboard.getRecentReviews(3),
      ]);

      setStats(statsData);
      if (statsData && typeof statsData.isAvailable === 'boolean') setAcceptingBookings(statsData.isAvailable);
      setConsultations(Array.isArray(consultationsData) ? consultationsData : []);
      setConsultationRequests(Array.isArray(requestsData) ? requestsData : []);
      setReviews(Array.isArray(reviewsData) ? reviewsData : []);
    } catch (error) {
      console.error('Error loading dashboard:', error);
      toast.error(t('lawyerPanel.loadError'));
    } finally {
      setLoading(false);
    }
  };

  const handleStatusToggle = async () => {
    try {
      const newStatus = acceptingBookings ? 'offline' : 'online';
      await lawyerService.dashboard.updateStatus(newStatus);
      setAcceptingBookings(!acceptingBookings);
      toast.success(`${t('lawyerPanel.statusChanged')} ${newStatus === 'online' ? t('lawyerPanel.online') : t('lawyerPanel.offline')}`);
    } catch (error) {
      toast.error(t('lawyerPanel.statusError'));
    }
  };

  const handleStartConsultation = async (consultation) => {
    try {
      await launchConsultation(consultation, navigate);
    } catch (error) {
      toast.error(error.code === 'POPUP_BLOCKED' ? t('consultations.popupBlocked') : error.response?.data?.error || t('lawyerPanel.genericError'));
    }
  };

  const formatCurrency = (amount) =>
    new Intl.NumberFormat('ru-RU', { style: 'decimal', minimumFractionDigits: 0 }).format(amount || 0);

  // Показываем онбординг, пока профиль юриста не заполнен (нет описания). Раньше
  // сверялись поля stats.completedCases/reviewsCount, которых бэкенд НЕ отдаёт
  // (он шлёт completedConsultations/totalReviews) → условие было всегда false и
  // мастер не показывался никому. Теперь ориентируемся на серверный profileComplete.
  const isNewLawyer = !onboardingDone && stats && !stats.profileComplete;
  if (isNewLawyer) {
    return <OnboardingWizard onComplete={() => { setOnboardingDone(true); loadDashboardData(); }} />;
  }

  const statCards = [
    { icon: <PaymentsOutlined />, value: `${formatCurrency(stats?.monthlyEarnings)} ${t('lawyerPanel.sum')}`, label: t('lawyerPanel.statMonthEarned'), bg: 'rgba(122,154,107,0.14)', color: '#7A9A6B' },
    { icon: <PeopleAltOutlined />, value: stats?.activeClients ?? 0, label: t('lawyerPanel.statActiveClients'), bg: 'rgba(184,149,110,0.14)', color: '#B8956E' },
    { icon: <CheckCircleOutline />, value: stats?.completedConsultations ?? 0, label: t('lawyerPanel.statCompleted'), bg: 'rgba(106,138,154,0.14)', color: '#6A8A9A' },
    { icon: <SavingsOutlined />, value: `${formatCurrency(stats?.totalEarnings)} ${t('lawyerPanel.sum')}`, label: t('lawyerPanel.statTotalIncome'), bg: 'rgba(196,163,90,0.14)', color: '#C4A35A' },
  ];

  const weeklyData = Array.isArray(stats?.weeklyActivity) && stats.weeklyActivity.length
    ? stats.weeklyActivity
    : [0, 0, 0, 0, 0, 0, 0];
  const maxWeekly = Math.max(...weeklyData, 1);

  // Подписи столбцов соответствуют РЕАЛЬНЫМ дням: бэкенд шлёт активность за
  // [сегодня-6 … сегодня], а раньше подписи были статичные Пн…Вс (сдвиг). DAYS[0]=Пн…
  // DAYS[6]=Вс; JS getDay(): 0=Вс..6=Сб → индекс (getDay()+6)%7.
  const weekDayLabels = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return DAYS[(d.getDay() + 6) % 7];
  });

  const typeChip = (isVideo) => ({
    color: isVideo ? 'var(--accent)' : 'var(--info)',
    bg: isVideo ? 'rgba(184,149,110,0.14)' : 'rgba(106,138,154,0.14)',
    label: isVideo ? t('lawyerPanel.typeVideo') : t('lawyerPanel.typeChat'),
  });

  // Пока профиль не одобрен, НЕ утверждаем «клиенты видят вас в каталоге» —
  // это противоречит баннеру «на проверке» (юрист ещё не в каталоге).
  const subtitle = stats?.verificationStatus !== 'approved'
    ? t('lawyerPanel.subNotApproved')
    : (acceptingBookings ? t('lawyerPanel.subOnline') : t('lawyerPanel.subOffline'));

  return (
    <GlassShell active="/lawyer/dashboard" title={t('lawyerPanel.title')} subtitle={subtitle} role="lawyer">
      <div className="lawyer-dashboard" style={{ maxWidth: 1180, minWidth: 0, margin: '0 auto' }}>
        {stats?.scheduleComplete === false && (
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18, padding: '16px 18px', borderRadius: 'var(--radius)', background: 'var(--nav-active)', border: '1px solid var(--accent)' }}>
            <div>
              <div style={{ fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>{t('lawyerPanel.scheduleRequiredTitle')}</div>
              <div style={{ fontSize: 13, color: 'var(--text2)' }}>{t('lawyerPanel.scheduleRequiredText', { count: stats.scheduleSlots || 0, required: stats.requiredScheduleSlots || 3 })}</div>
            </div>
            <button type="button" onClick={() => navigate('/lawyer/schedule')} style={{ minHeight: 44, padding: '9px 16px', borderRadius: 10, border: 0, background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, cursor: 'pointer' }}>{t('lawyerPanel.scheduleRequiredCta')}</button>
          </div>
        )}
        {/* Баннер модерации: на проверке / отклонён. Одобрен — баннера нет. */}
        {stats?.verificationStatus === 'pending_review' && (
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 18,
            padding: '14px 18px', borderRadius: 'var(--radius)',
            background: 'rgba(196,163,90,0.12)', border: '1px solid rgba(196,163,90,0.32)',
          }}>
            <HourglassEmptyOutlined sx={{ fontSize: 22, color: '#C4A35A', mt: '1px' }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)', marginBottom: 3 }}>{t('lawyerPanel.verifyPendingTitle')}</div>
              <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.45 }}>{t('lawyerPanel.verifyPendingText')}</div>
              <button onClick={() => navigate('/lawyer/profile/edit')} style={{
                marginTop: 10, background: 'rgba(196,163,90,0.18)', color: '#8A6D2E', border: '1px solid rgba(196,163,90,0.4)',
                borderRadius: 10, padding: '8px 16px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
              }}>{t('lawyerPanel.verifyCta')}</button>
            </div>
          </div>
        )}
        {stats?.verificationStatus === 'rejected' && (
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 18,
            padding: '14px 18px', borderRadius: 'var(--radius)',
            background: 'rgba(192,73,47,0.10)', border: '1px solid rgba(192,73,47,0.30)',
          }}>
            <ErrorOutlineOutlined sx={{ fontSize: 22, color: '#C0492F', mt: '1px' }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)', marginBottom: 3 }}>{t('lawyerPanel.verifyRejectedTitle')}</div>
              <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.45 }}>
                {stats?.rejectionReason
                  ? `${t('lawyerPanel.verifyRejectedText')} ${stats.rejectionReason}`
                  : t('lawyerPanel.verifyRejectedText')}
              </div>
              <button onClick={() => navigate('/lawyer/profile/edit')} style={{
                marginTop: 10, background: 'rgba(192,73,47,0.14)', color: '#B23D28', border: '1px solid rgba(192,73,47,0.4)',
                borderRadius: 10, padding: '8px 16px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
              }}>{t('lawyerPanel.verifyCtaFix')}</button>
            </div>
          </div>
        )}
        {/* Status toggle pill (no home in mockup — kept functional) */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 18 }}>
          <button
            onClick={handleStatusToggle}
            style={{
              display: 'flex', alignItems: 'center', gap: 9,
              background: 'var(--card-glass)', border: '1px solid var(--card-brd)',
              boxShadow: 'var(--card-shadow)', borderRadius: 'var(--radius)',
              padding: '9px 16px', cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 13, fontWeight: 500, color: 'var(--text)',
            }}
          >
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: acceptingBookings ? '#7A9A6B' : 'var(--text3)' }} />
            {acceptingBookings ? t('lawyerPanel.online') : t('lawyerPanel.offline')}
            <PowerSettingsNewOutlined sx={{ fontSize: 17, color: 'var(--text3)' }} />
          </button>
        </div>

        {/* Первый вход: заявок, встреч и клиентов ещё нет — вместо пустого пульта говорим, что будет и что сделать */}
        {!loading && stats && !Number(stats.activeClients) && !Number(stats.completedConsultations) && !consultations.length && !consultationRequests.length && (
          <section className="first-console">
            <h2>{t('lawyerPanel.firstTitle')}</h2>
            <p>{t('lawyerPanel.firstNote')}</p>
            <ol>{(Array.isArray(t('lawyerPanel.firstSteps')) ? t('lawyerPanel.firstSteps') : []).map(([title, note, path]) => (
              <li key={path}><button type="button" onClick={() => navigate(path)}><b>{title}</b><span>{note}</span></button></li>
            ))}</ol>
          </section>
        )}

        <NewRequests items={consultationRequests} greeting={greeting} onDone={() => loadDashboardData(true)} />

        <DayConsole />

        {/* Цифры месяца: строкой без рамок, подробности в аналитике */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 40px', marginBottom: 28, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
          {statCards.map((s) => (
            <button key={s.label} type="button" onClick={() => navigate('/lawyer/analytics')} title={t('lawyerPanel.viewAnalytics')}
              style={{ minHeight: 44, padding: 0, border: 0, background: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
              <span style={{ display: 'block', fontSize: 24, lineHeight: 1.2, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>{loading ? '—' : s.value}</span>
              <span style={{ display: 'block', fontSize: 13, color: 'var(--text2)' }}>{s.label}</span>
            </button>
          ))}
        </div>

        {/* Финансы · Сила профиля · Поделиться профилем */}
        <DashboardExtras />

        <div style={{ marginTop: 20 }}>
          {/* Weekly activity */}
          <div style={{ ...glassCard, padding: 24, display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)', marginBottom: 4 }}>{t('lawyerPanel.weeklyActivity')}</div>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 24 }}>{t('lawyerPanel.consultationsDone')}</div>
            <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, minHeight: 150 }}>
              {weekDayLabels.map((day, i) => {
                const val = weeklyData[i] || 0;
                const isMax = val === maxWeekly && val > 0;
                const heightPct = Math.max((val / maxWeekly) * 100, 4);
                return (
                  <div key={day} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                    <div
                      title={`${val}`}
                      style={{
                        width: '100%', height: `${heightPct}%`,
                        background: isMax ? 'var(--accent)' : 'rgba(184,149,110,0.22)',
                        borderRadius: '6px 6px 0 0', transformOrigin: 'bottom',
                        animation: 'growBar .5s cubic-bezier(.4,0,.2,1)',
                      }}
                    />
                    <div style={{ fontSize: 11, color: 'var(--text3)' }}>{day}</div>
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 22, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 20, fontWeight: 400, color: 'var(--text)' }}>{stats?.responseRate ? `${stats.responseRate}%` : '—'}</div>
                <div style={{ fontSize: 11, color: 'var(--text3)', letterSpacing: 0 }}>{t('lawyerPanel.responseRate')}</div>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 20, fontWeight: 400, color: 'var(--accent)' }}>{stats?.rating ? `★ ${stats.rating}` : '—'}</div>
                <div style={{ fontSize: 11, color: 'var(--text3)', letterSpacing: 0 }}>{t('lawyerPanel.rating')}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Upcoming consultations */}
        <div style={{ ...glassCard, marginTop: 20, overflow: 'hidden' }}>
          <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>{t('lawyerPanel.upcoming')}</div>
            <button onClick={() => navigate('/lawyer/schedule')} style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--accent)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>{t('lawyerPanel.calendar')} →</button>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>{t('common.loading')}</div>
          ) : consultations.length === 0 ? (
            <div style={{ padding: '48px 24px', textAlign: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--text)', marginBottom: 6 }}>{t('lawyerPanel.noUpcoming')}</div>
              <div style={{ fontSize: 13, color: 'var(--text3)' }}>{t('lawyerPanel.whenBooked')}</div>
            </div>
          ) : (
            consultations.map((c, i) => {
              const isVideo = c.type === 'video';
              const chip = typeChip(isVideo);
              return (
                <div key={c.id || i} className="ld-upcoming-row" style={{ padding: '16px 24px', borderBottom: '1px solid var(--canvas)', display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div style={{ width: 42, height: 42, borderRadius: '50%', background: AV_BG[i % AV_BG.length], display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: 14, flexShrink: 0 }}>{initialsOf(c.clientName)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>{c.clientName}</div>
                    <div style={{ fontSize: 13, color: 'var(--text3)' }}>{c.topic}</div>
                  </div>
                  <div className="ld-upcoming-date" style={{ fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{c.date ? nearDate(`${c.date}T${c.time || '00:00'}`, language) : c.time}</div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, letterSpacing: 0, textTransform: 'none', color: chip.color, background: chip.bg, padding: '6px 12px', borderRadius: 'var(--radius)' }}>
                    {isVideo ? <VideocamOutlined sx={{ fontSize: 15 }} /> : <ChatBubbleOutline sx={{ fontSize: 15 }} />}{chip.label}
                  </span>
                  <button className="ld-upcoming-action" onClick={() => handleStartConsultation(c)} style={{ minHeight: 44, background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', fontSize: 12, fontWeight: 500, letterSpacing: 0, textTransform: 'none', padding: '10px 20px', borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    {isVideo && <CallOutlined sx={{ fontSize: 15 }} />}{isVideo ? t('call.callBtn') : t('lawyerPanel.start')}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Recent reviews (kept — not in mockup, see report) */}
        <div style={{ ...glassCard, marginTop: 20, overflow: 'hidden' }}>
          <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>{t('lawyerPanel.recentReviews')}</div>
            <button onClick={() => navigate('/lawyer/reviews')} style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--accent)', background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>{t('lawyerPanel.allReviews')} →</button>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>{t('common.loading')}</div>
          ) : reviews.length === 0 ? (
            <div style={{ padding: '40px 24px', textAlign: 'center' }}>
              <div style={{ fontSize: 14, color: 'var(--text3)' }}>{t('lawyerPanel.noReviews')}</div>
            </div>
          ) : (
            reviews.map((rv, i) => (
              <div key={rv.id || i} style={{ padding: '18px 24px', borderBottom: '1px solid var(--canvas)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>{rv.clientName}</div>
                  <div style={{ display: 'flex', gap: 2, color: 'var(--accent)' }}>
                    {[...Array(5)].map((_, s) => (
                      s < (rv.rating || 0)
                        ? <StarOutlined key={s} sx={{ fontSize: 15 }} />
                        : <StarBorderOutlined key={s} sx={{ fontSize: 15, color: 'var(--text3)' }} />
                    ))}
                  </div>
                </div>
                <p style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.55, margin: '0 0 6px' }}>{rv.comment}</p>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>{rv.date}</div>
              </div>
            ))
          )}
        </div>
      </div>

      <style>{`
        @media (max-width: 900px){ .ld-row { grid-template-columns: minmax(0, 1fr) !important; } }
        @media (max-width: 600px){
          .lawyer-dashboard button { min-height: 44px; }
          .ld-request-actions { padding-left: 0 !important; }
          .ld-request-actions > button { flex: 1 1 120px; }
          .ld-upcoming-row { align-items: stretch !important; flex-wrap: wrap; padding: 16px !important; }
          .ld-upcoming-row > div:nth-child(2) { flex-basis: calc(100% - 58px) !important; }
          .ld-upcoming-date { width: 100%; white-space: normal !important; padding-left: 58px; }
          .ld-upcoming-action { width: 100%; }
        }
      `}</style>
    </GlassShell>
  );
};

export default LawyerDashboardGlass;

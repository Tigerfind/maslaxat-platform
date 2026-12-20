import React, { useState, useEffect, useCallback } from 'react';
import { VideocamOutlined, ChatBubbleOutline, CheckOutlined, CloseOutlined, FolderOpenOutlined } from '../../components/UI/iconSet';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import lawyerService from '../../services/lawyerService';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import CaseDocuments from '../../components/Consultations/CaseDocuments';
import { isConsultationWritable } from '../../utils/chatMessages';
import { useTranslation } from '../../i18n';
import { MIN_WEEKLY_SLOTS, countWeeklySlots } from '../../utils/schedulePolicy';

/*
  ─────────────────────────────────────────────────────────────
  LAWYER SCHEDULE  (/lawyer/schedule)
  Ported 1:1 from ClaudeDesign → LawyerApp "SCHEDULE".
   • Monthly calendar (RU names) with day-dots for events
     ← lawyerService.schedule.getSchedule(year, month)
   • Right panel = selected day's events (time / type / client / topic)
     pending → Принять / Отклонить
       → lawyerService.schedule.confirmConsultation / rejectConsultation
  Chrome (sidebar + topbar + dark toggle + lang + bell) = <GlassShell>.
  ─────────────────────────────────────────────────────────────
*/

const LawyerSchedulePage = () => {
  const { t } = useTranslation();
  const DAYS = t('lawyerPanel.days');
  const MONTHS = t('lawyerPanel.months');
  const MONTHS_GEN = t('lawyerPanel.monthsGen');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  });
  const [events, setEvents] = useState({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(null);
  const [docsFor, setDocsFor] = useState(null); // консультация, чью папку документов открыли
  const { user } = useSelector((state) => state.auth);

  // ── Недельные слоты доступности ──
  const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const [availability, setAvailability] = useState({});
  const [availSaving, setAvailSaving] = useState(false);
  const [availabilityLoadError, setAvailabilityLoadError] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await lawyerService.schedule.getAvailability();
        const s = res.schedule || {};
        const filled = {};
        DAY_KEYS.forEach((d) => {
          filled[d] = {
            enabled: Boolean(s[d]?.enabled),
            from: s[d]?.from || '09:00',
            to: s[d]?.to || '18:00',
          };
        });
        setAvailability(filled);
        setAvailabilityLoadError(false);
      } catch {
        setAvailability({});
        setAvailabilityLoadError(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setDay = (day, patch) => setAvailability((prev) => ({ ...prev, [day]: { ...prev[day], ...patch } }));
  const weeklySlots = countWeeklySlots(availability);

  const handleSaveAvailability = async () => {
    setAvailSaving(true);
    try {
      await lawyerService.schedule.saveAvailability(availability);
      toast.success(t('lawyerPanel.hoursSaved'));
    } catch {
      toast.error(t('lawyerPanel.hoursError'));
    } finally {
      setAvailSaving(false);
    }
  };

  const loadSchedule = useCallback(async () => {
    try {
      setLoading(true);
      setFailed(null);
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth() + 1;
      const data = await lawyerService.schedule.getSchedule(year, month);
      setEvents(data.events || {});
    } catch (error) {
      console.error('Error loading schedule:', error);
      setEvents({});
      setFailed(error);
    } finally {
      setLoading(false);
    }
  }, [currentDate]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule]);

  const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1;
    return { daysInMonth, startingDayOfWeek };
  };

  const { daysInMonth, startingDayOfWeek } = getDaysInMonth(currentDate);

  const handlePrevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1));
  };

  const dateStrOf = (day) =>
    `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const handleDateClick = (day) => setSelectedDate(dateStrOf(day));

  const eventCount = (day) => events[dateStrOf(day)]?.length || 0;

  const handleConfirm = async (eventId) => {
    try {
      await lawyerService.schedule.confirmConsultation(eventId);
      toast.success(t('lawyerPanel.confirmSuccess'));
      loadSchedule();
    } catch {
      toast.error(t('lawyerPanel.confirmError'));
    }
  };

  const handleReject = async (eventId) => {
    try {
      await lawyerService.schedule.rejectConsultation(eventId);
      toast.info(t('lawyerPanel.rejectInfo'));
      loadSchedule();
    } catch {
      toast.error(t('lawyerPanel.schedRejectError'));
    }
  };

  const dayEvents = (selectedDate && events[selectedDate]) || [];
  const selectedLabel = selectedDate
    ? `${Number(selectedDate.split('-')[2])} ${MONTHS_GEN[Number(selectedDate.split('-')[1]) - 1]}`
    : t('lawyerPanel.selectDate');
  const selectedSub = !selectedDate
    ? t('lawyerPanel.clickDate')
    : dayEvents.length
      ? `${dayEvents.length} ${dayEvents.length === 1 ? t('lawyerPanel.consultationOne') : t('lawyerPanel.consultationMany')}`
      : t('lawyerPanel.freeDay');

  const todayStr = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; })();
  const hourOf = (hm) => { const [h, m] = String(hm).split(':').map(Number); return (h || 0) + (m || 0) / 60; };
  const daysFull = t('lawyerPanel.daysFull') || DAYS;

  return (
    <GlassShell active="/lawyer/schedule" title={t('lawyerPanel.scheduleTitle')} subtitle={t('lawyerPanel.scheduleSub')} role="lawyer">
      <div className="sched-grid" style={{ maxWidth: 1120, margin: '0 auto', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: 40, alignItems: 'start' }}>
        {/* Месяц: точка — встреча, кольцо — заявка ждёт ответа */}
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 500, color: 'var(--text)' }}>{MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}</h2>
            <div style={{ display: 'flex', gap: 4 }}>
              <button type="button" className="console-day" style={{ fontSize: 20 }} onClick={handlePrevMonth} aria-label={t('lawyerPanel.prevMonth')}>‹</button>
              <button type="button" className="console-day" style={{ fontSize: 20 }} onClick={handleNextMonth} aria-label={t('lawyerPanel.nextMonth')}>›</button>
            </div>
          </div>

          <div role="region" aria-label={`${t('lawyerPanel.scheduleTitle')}: ${MONTHS[currentDate.getMonth()]} ${currentDate.getFullYear()}`} tabIndex={0} style={{ overflowX: 'auto', maxWidth: '100%' }}>
            <div style={{ minWidth: 320, display: 'grid', gridTemplateColumns: 'repeat(7, minmax(44px, 1fr))', gap: 2, opacity: loading ? 0.5 : 1 }}>
              {DAYS.map((w) => (
                <div key={w} style={{ textAlign: 'center', fontSize: 12, color: 'var(--text3)', padding: '6px 0' }}>{w}</div>
              ))}
              {[...Array(startingDayOfWeek)].map((_, index) => <div key={`empty-${index}`} />)}
              {[...Array(daysInMonth)].map((_, index) => {
                const day = index + 1;
                const dateStr = dateStrOf(day);
                const count = eventCount(day);
                const waits = (events[dateStr] || []).some((e) => e.status === 'pending');
                return (
                  <button
                    type="button"
                    key={day}
                    className={`console-day${dateStr === todayStr ? ' today' : ''}`}
                    onClick={() => handleDateClick(day)}
                    aria-pressed={selectedDate === dateStr}
                    aria-label={`${day} ${MONTHS_GEN[currentDate.getMonth()]} ${currentDate.getFullYear()}, ${count} ${count === 1 ? t('lawyerPanel.consultationOne') : t('lawyerPanel.consultationMany')}`}
                  >
                    {day}
                    {count > 0 && <i className={waits ? 'wait' : undefined} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Выбранный день: строки по времени */}
        <div style={{ minWidth: 0 }} aria-live="polite">
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 500, color: 'var(--text)' }}>{selectedLabel}</h2>
          <p className="console-foot" style={{ margin: '4px 0 12px' }}>{loading ? t('common.loading') : !failed && selectedSub}</p>
          {failed && <ErrorState error={failed} onRetry={loadSchedule} />}

          {!loading && dayEvents.map((e) => {
            const isVideo = e.type === 'video';
            const isPending = e.status === 'pending';
            return (
              <div key={e.id} className={`console-slot${isPending ? ' wait' : ''}`}>
                <time>{e.time}</time>
                <div style={{ minWidth: 0 }}>
                  <p>{e.client}</p>
                  <p>
                    {isVideo ? <VideocamOutlined sx={{ fontSize: 15, verticalAlign: '-3px', mr: 0.5 }} /> : <ChatBubbleOutline sx={{ fontSize: 14, verticalAlign: '-3px', mr: 0.5 }} />}
                    {isVideo ? t('lawyerPanel.typeVideo') : t('lawyerPanel.typeChat')}
                    {e.topic ? ` · ${e.topic}` : ''}
                    {(e.status === 'accepted' || e.status === 'confirmed') && <span style={{ color: 'var(--success)' }}> · {t('lawyerPanel.confirmed')}</span>}
                  </p>
                </div>
                {(isPending || ['accepted', 'confirmed', 'in_progress', 'completed'].includes(e.status)) && (
                  <div className="console-slot-acts">
                    {isPending && (
                      <>
                        <button type="button" className="console-btn primary" onClick={() => handleConfirm(e.id)}><CheckOutlined sx={{ fontSize: 17 }} /> {t('lawyerPanel.accept')}</button>
                        <button type="button" className="console-btn danger" onClick={() => handleReject(e.id)}><CloseOutlined sx={{ fontSize: 17 }} /> {t('lawyerPanel.reject')}</button>
                      </>
                    )}
                    {!isPending && (
                      <button type="button" className="console-btn" onClick={() => setDocsFor(e)}><FolderOpenOutlined sx={{ fontSize: 17 }} /> {t('caseDocs.title')}</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Часы приёма: семь дорожек суток */}
      <section className="console-section" style={{ maxWidth: 1120, margin: '32px auto 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 500, color: 'var(--text)' }}>{t('lawyerPanel.availabilityTitle')}</h2>
            <p className="console-foot" style={{ margin: '4px 0 0', color: !availabilityLoadError && weeklySlots >= MIN_WEEKLY_SLOTS ? undefined : 'var(--warning)' }}>
              {availabilityLoadError
                ? t('lawyerPanel.availabilityLoadError')
                : t('lawyerPanel.availabilityProgress', { count: weeklySlots, required: MIN_WEEKLY_SLOTS })}
            </p>
          </div>
          <button type="button" className="console-btn primary" onClick={handleSaveAvailability} disabled={availSaving || availabilityLoadError}>
            <CheckOutlined sx={{ fontSize: 17 }} /> {availSaving ? t('lawyerPanel.savingProfile') : t('lawyerPanel.saveHours')}
          </button>
        </div>

        {DAY_KEYS.map((d, i) => {
          const day = availability[d] || { enabled: false, from: '09:00', to: '18:00' };
          const a = hourOf(day.from); const b = hourOf(day.to);
          return (
            <div key={d} className="console-hours">
              <button type="button" role="switch" aria-checked={day.enabled} onClick={() => setDay(d, { enabled: !day.enabled })}>
                <i /> {daysFull[i]}
              </button>
              {/* Одним нажатием часы понедельника уходят на вторник–пятницу */}
              {d === 'mon' && day.enabled && (
                <button type="button" className="thread-action" style={{ gridColumn: '1 / -1', gridRow: 4, justifySelf: 'start', marginRight: 0 }}
                  onClick={() => setAvailability((prev) => ({ ...prev, ...Object.fromEntries(['tue', 'wed', 'thu', 'fri'].map((k) => [k, { ...prev.mon }])) }))}>
                  {t('lawyerPanel.likeMonday')}
                </button>
              )}
              <span className="console-track" aria-hidden="true">
                {day.enabled && b > a && <i style={{ left: `${(a / 24) * 100}%`, width: `${((b - a) / 24) * 100}%` }} />}
              </span>
              {day.enabled ? (
                <div className="console-hours-times">
                  <input aria-label={`${daysFull[i]} ${t('onboarding.lblFrom')}`} type="time" value={day.from} onChange={(e) => setDay(d, { from: e.target.value })} />
                  —
                  <input aria-label={`${daysFull[i]} ${t('onboarding.lblTo')}`} type="time" value={day.to} onChange={(e) => setDay(d, { to: e.target.value })} />
                </div>
              ) : (
                <span className="console-hours-times">{t('lawyerPanel.dayOff')}</span>
              )}
            </div>
          );
        })}
      </section>

      <style>{`
        @media (max-width: 900px){ .sched-grid { grid-template-columns: minmax(0, 1fr) !important; gap: 28px !important; } }
      `}</style>

      {/* Документы по делу — общая папка юриста и клиента */}
      <CaseDocuments
        consultationId={docsFor?.id}
        open={Boolean(docsFor)}
        onClose={() => setDocsFor(null)}
        currentUserId={user?.id}
        readOnly={!isConsultationWritable(docsFor, 'documentsWritable')}
      />
    </GlassShell>
  );
};

export default LawyerSchedulePage;

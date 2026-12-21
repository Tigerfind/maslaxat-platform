import React, { useState, useMemo, useEffect, useRef } from 'react';
import { readPromo, dropPromo } from '../utils/pendingPromo';
import { useSelector } from 'react-redux';
import { Dialog } from '@mui/material';
import Icon from './UI/Icon';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import clientService from '../services/clientService';
import api from '../services/api';
import ConflictDetector from '../shared/validators/conflict-detector';
import { useTranslation } from '../i18n';
import { openStage } from '../utils/clientStage';
import { tellNews } from '../utils/news';
import { useMenu } from './GlassKit/MenuTree';
import { buzz } from '../utils/haptics';
import { specLabel } from '../utils/specLabel';
import './booking.css';

/**
 * Запись к юристу: вопрос → время → оплата. Вопрос первым: человек пришёл с ним, а не с выбором формата.
 * Шаги — узлы на нити, время — узлы на нити дня, как в списке юристов и в делах. Вид — booking.css.
 */

const DURATIONS = [30, 60, 90];

const emptyForm = {
  // Мультизапрос: список проблем; у КАЖДОЙ несколько категорий права ({ text, categories: [] }).
  problems: [{ text: '', categories: [] }],
  description: '',
  preferredDate: '',
  preferredTime: '',
  consultationType: 'webrtc',
};

// problemText — готовое описание (например, из разбора дела): человек видит и правит его до отправки
const DRAFT = 'bookingDraft';

const BookingModal = ({ open, onClose, lawyer, initialConsultation = null, problemText = '', caseId = null, initialSlot = null }) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { specializations } = useSelector((state) => state.specializations);
  const activeSpecs = useMemo(() => specializations.filter((s) => s.active), [specializations]);

  // Умный подбор: области права юриста (имена-строки) → id категорий брони.
  // Совпадение по имени (specializations хранит имена, категории брони — по id).
  const lawyerSpecNames = useMemo(() => {
    if (Array.isArray(lawyer?.specializations) && lawyer.specializations.length) return lawyer.specializations;
    const single = lawyer?.profile?.specialization;
    return single ? [single] : [];
  }, [lawyer]);
  const lawyerCatIds = useMemo(() => {
    const names = new Set(lawyerSpecNames);
    return activeSpecs.filter((s) => names.has(s.name)).map((s) => s.id);
  }, [activeSpecs, lawyerSpecNames]);
  const lawyerCatSet = useMemo(() => new Set(lawyerCatIds), [lawyerCatIds]);
  // Юрист «ведёт» эту категорию?
  const covers = (cid) => lawyerCatSet.has(cid);
  const MONTHS = t('booking.months');
  const DOWS = t('booking.dows');
  const [loading, setLoading] = useState(false);
  // Встреча ложится в папку дела; без выбора юрист при согласии заведёт новое
  const role = useSelector((state) => state.auth?.user?.role);
  const cases = useMenu(open ? role : null)?.cases || [];
  const [forCase, setForCase] = useState('');
  useEffect(() => { if (open) setForCase(caseId || ''); }, [open, caseId]);
  const [madeId, setMadeId] = useState(null);
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState(emptyForm);
  const [openCat, setOpenCat] = useState(-1); // индекс проблемы с открытым списком категорий (-1 — закрыто)
  const [duration, setDuration] = useState(60);
  const [promo, setPromo] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoBad, setPromoBad] = useState(false);
  const [promoPercent, setPromoPercent] = useState(0);
  const [promoMsg, setPromoMsg] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  // Скидка из ссылки /promo/КОД ждёт окна записи: подставляем, проверяет человек сам кнопкой «Применить»
  useEffect(() => { const p = open && readPromo(); if (p?.booking) setPromo((v) => v || p.code); }, [open]);
  const [availableDates, setAvailableDates] = useState([]);
  const [slotMeta, setSlotMeta] = useState(null);
  // Пока слоты грузятся, «нет окон» показывать нельзя — это будет мигать
  // сообщением об отсутствии дат на каждом открытии формы.
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [slotsFailed, setSlotsFailed] = useState(false); // сбой сети — это не «у юриста нет времени»
  const [loyalty, setLoyalty] = useState(null);
  const [useFree, setUseFree] = useState(false);
  const [subLeft, setSubLeft] = useState(0);
  const [useSubFree, setUseSubFree] = useState(false);
  const [paymentConsent, setPaymentConsent] = useState(false);
  const slotsRequest = useRef(null);
  const offeredFormats = useMemo(() => {
    const configured = lawyer?.consultationFormats ?? lawyer?.profile?.consultationFormats ?? ['chat', 'webrtc'];
    const zoomAvailable = lawyer?.zoomAvailable === true || lawyer?.profile?.zoomAvailable === true;
    return configured.filter((format) => format !== 'zoom' || zoomAvailable);
  }, [lawyer]);
  const offeredDurations = useMemo(() => {
    const configured = lawyer?.consultationDurations ?? lawyer?.profile?.consultationDurations;
    return configured?.length ? DURATIONS.filter((value) => configured.includes(value)) : DURATIONS;
  }, [lawyer]);

  // При открытии: сначала акция «первая бесплатно» (приоритетнее), затем —
  // бесплатная консультация, включённая в подписку (если лоялти недоступна).
  useEffect(() => {
    if (!open) return;
    setUseFree(false);
    setPaymentConsent(false);
    setUseSubFree(false);
    setSubLeft(0);
    const asked = problemText || sessionStorage.getItem(DRAFT); // вопрос, набранный до случайного закрытия
    if (asked) setFormData((prev) => ({ ...prev, problems: prev.problems.map((p, i) => (i === 0 && !p.text ? { ...p, text: asked } : p)) }));
    // Память брони: подставляем последний выбор клиента (тип/длительность/оплата),
    // чтобы постоянному клиенту не переклиивать одно и то же.
    try {
      const prefs = JSON.parse(localStorage.getItem('booking:prefs') || '{}');
      const previousType = initialConsultation?.consultationType || initialConsultation?.type;
      if (previousType) setFormData((prev) => ({ ...prev, consultationType: previousType === 'video' ? 'webrtc' : previousType }));
      else if (prefs.consultationType) setFormData((prev) => ({ ...prev, consultationType: prefs.consultationType === 'video' ? 'webrtc' : prefs.consultationType }));
      if (DURATIONS.includes(prefs.duration)) setDuration(prefs.duration);
    } catch { /* нет сохранённых предпочтений */ }
    let alive = true;
    (async () => {
      let freeNow = false;
      try {
        const l = await api.get('/client/consultations/loyalty');
        if (!alive) return;
        setLoyalty(l.data);
        freeNow = !!l.data?.freeNow;
      } catch { if (alive) setLoyalty(null); }
      if (freeNow) { if (alive) setUseFree(true); return; }
      try {
        const s = await api.get('/subscriptions/my');
        if (!alive) return;
        const left = s.data?.consultationsLeft || 0;
        setSubLeft(left);
        if (left > 0) setUseSubFree(true);
      } catch { /* нет подписки */ }
    })();
    return () => { alive = false; };
  }, [open, initialConsultation, problemText]);

  useEffect(() => {
    if (!open) return;
    setFormData((current) => offeredFormats.includes(current.consultationType)
      ? current
      : { ...current, consultationType: offeredFormats[0] || 'chat', preferredDate: '', preferredTime: '' });
    setDuration((current) => offeredDurations.includes(current) ? current : (offeredDurations[0] || 60));
    if (initialSlot) setDuration(initialSlot.duration); // время выбрано в списке юристов — под эту длительность оно и свободно
  }, [open, offeredFormats, offeredDurations, initialSlot]);

  const loadSlots = async () => {
    if (!lawyer?.id) return;
    slotsRequest.current?.abort();
    const controller = new AbortController();
    slotsRequest.current = controller;
    setSlotsLoading(true);
    setSlotsFailed(false);
    try {
      const { data: slots } = await api.get(`/lawyers/${lawyer.id}/available-slots`, {
        params: { duration, clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        signal: controller.signal,
      });
      setAvailableDates(slots.dates || []);
      if (initialSlot?.duration === duration && slots.dates?.some((d) => d.date === initialSlot.date && d.slots.some((x) => x.time === initialSlot.time))) {
        setFormData((prev) => (prev.preferredTime ? prev : { ...prev, preferredDate: initialSlot.date, preferredTime: initialSlot.time }));
      } else if (slots.dates?.length) {
        setFormData((prev) => (prev.preferredDate ? prev : { ...prev, preferredDate: slots.dates[0].date })); // ближайший день сразу открыт
      }
      setSlotMeta({ timezone: slots.timezone, clientTimezone: slots.clientTimezone, bookingBufferMinutes: slots.bookingBufferMinutes });
    } catch (error) {
      if (error.code === 'ERR_CANCELED' || error.name === 'CanceledError') return;
      setAvailableDates([]);
      setSlotsFailed(true);
      if (open) toast.error(error.response?.data?.error || t('booking.toastError'));
    } finally {
      setSlotsLoading(false);
    }
  };
  useEffect(() => {
    if (open) loadSlots();
    return () => slotsRequest.current?.abort();
  }, [open, lawyer?.id, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  // Префилл первой проблемы обновляется, когда догрузился справочник категорий.
  useEffect(() => {
    if (!open || !lawyerCatIds.length) return;
    const previousSpecialization = initialConsultation?.specialization;
    const preferredCategory = previousSpecialization
      ? activeSpecs.find((item) => item.id === previousSpecialization || item.name === previousSpecialization)?.id
      : null;
    setFormData((prev) => (prev.problems[0]?.categories?.length ? prev : {
      ...prev,
      problems: prev.problems.map((p, i) => (i === 0 ? { ...p, categories: preferredCategory ? [preferredCategory] : [...lawyerCatIds] } : p)),
    }));
  }, [open, lawyerCatIds, activeSpecs, initialConsultation]);

  const dates = useMemo(() => availableDates.slice(0, 8).map((item) => {
    const dt = new Date(`${item.date}T12:00:00`);
    return { iso: item.date, dow: DOWS[dt.getDay()], d: dt.getDate(), label: `${dt.getDate()} ${MONTHS[dt.getMonth()]}` };
  }), [availableDates, DOWS, MONTHS]);
  const dateLabel = dates.find((d) => d.iso === formData.preferredDate)?.label || '';
  const timeSlots = useMemo(
    () => availableDates.find((item) => item.date === formData.preferredDate)?.slots.map((slot) => slot.time) || [],
    [availableDates, formData.preferredDate],
  );
  const selectedDateSlots = availableDates.find((item) => item.date === formData.preferredDate)?.slots || [];
  const slotLabel = (time) => {
    const slot = selectedDateSlots.find((item) => item.time === time);
    return slot && (slot.clientTime !== slot.time || slot.clientDate !== formData.preferredDate)
      ? `${slot.time} · ${slot.clientDate} ${slot.clientTime}`
      : time;
  };

  // Если выбранное время выпало из доступных слотов (сменился день/юрист) — сбрасываем.
  useEffect(() => {
    if (formData.preferredTime && !timeSlots.includes(formData.preferredTime)) {
      setFormData((p) => ({ ...p, preferredTime: '' }));
    }
  }, [timeSlots]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!lawyer) return null;

  // ---- Расчёт цены (акция/промо; total уходит в оплату) ----
  const basePrice = lawyer.priceFrom || lawyer.price || lawyer.profile?.price || 0;
  const subtotal = Math.round((basePrice * duration) / 60);
  const discount = promoApplied && promoPercent ? Math.round((subtotal * promoPercent) / 100) : 0;
  const freeBooking = useFree || useSubFree; // бесплатно (акция ИЛИ подписка)
  const total = freeBooking ? 0 : Math.max(0, subtotal - discount);
  const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');

  const profName = lawyer.name || '';
  const profInitials = profName
    .split(' ')
    .map((p) => p.charAt(0))
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const profRating = lawyer.rating || lawyer.profile?.rating || 0;
  const durLabel = `${duration} ${t('booking.min')}`;

  const handleChange = (field, value) => setFormData((prev) => ({ ...prev, [field]: value }));

  const resetAll = () => {
    setStep(1);
    setFormData(emptyForm);
    setDuration(60);
    setPromo('');
    setPromoApplied(false);
    setPromoBad(false);
    setPromoPercent(0);
    setPromoMsg('');
    setUseFree(false);
    setLoading(false);
  };

  const handleClose = () => {
    onClose();
    // defer reset so it doesn't flash the first step during close animation
    setTimeout(resetAll, 250);
  };

  const applyPromo = async () => {
    const code = promo.trim();
    if (!code || promoLoading) return;
    setPromoLoading(true);
    try {
      const res = await clientService.promo.validate(code, subtotal);
      if (res.valid) {
        setPromoApplied(true);
        setPromoBad(false);
        setPromoPercent(res.discountPercent || 0);
        setPromoMsg('');
        buzz('success'); // скидка встала — телефон отзывается, строка скидки проявляется
      } else {
        buzz('error');
        setPromoApplied(false);
        setPromoBad(true);
        setPromoPercent(0);
        // Переводим причину по коду reason; fallback — сообщение с сервера
        setPromoMsg(res.reason ? t('booking.promo_' + res.reason) : (res.message || ''));
      }
    } finally {
      setPromoLoading(false);
    }
  };

  // ---- Мультизапрос: у каждой проблемы свой текст и НЕСКОЛЬКО категорий ----
  const setProblemText = (i, val) => { if (i === 0) sessionStorage.setItem(DRAFT, val); setFormData((prev) => ({ ...prev, problems: prev.problems.map((p, idx) => (idx === i ? { ...p, text: val } : p)) })); };
  const toggleProblemCategory = (i, catId) => setFormData((prev) => ({
    ...prev,
    problems: prev.problems.map((p, idx) => {
      if (idx !== i) return p;
      const has = p.categories.includes(catId);
      return { ...p, categories: has ? p.categories.filter((c) => c !== catId) : [...p.categories, catId] };
    }),
  }));
  const addProblem = () => { setOpenCat(-1); setFormData((prev) => (prev.problems.length >= 10 ? prev : { ...prev, problems: [...prev.problems, { text: '', categories: [] }] })); };
  const removeProblem = (i) => { setOpenCat(-1); setFormData((prev) => ({ ...prev, problems: prev.problems.length > 1 ? prev.problems.filter((_, idx) => idx !== i) : prev.problems })); };

  const goNext = () => {
    if (step === 1) {
      const filled = formData.problems.filter((p) => p.text.trim());
      if (filled.length === 0) {
        toast.error(t('booking.toastQuestion'));
        document.querySelector('.bk textarea')?.focus();
        return;
      }
      if (filled.some((p) => !p.categories.length)) {
        toast.error(t('booking.toastCategory'));
        return;
      }
      setStep(initialSlot && formData.preferredTime ? 3 : 2); // время уже выбрано в списке; «Назад» вернёт к нему
    } else if (step === 2) {
      if (!formData.preferredDate || !formData.preferredTime) {
        toast.error(t('booking.toastDateTime'));
        return;
      }
      setStep(3);
    }
  };

  const goBack = () => {
    if (step === 1) {
      handleClose();
    } else {
      setStep((s) => s - 1);
    }
  };

  // ---- Бронирование по кнопке «Оплатить»: dev — имитация, прод — Payme-редирект ----
  const handlePayNow = async () => {
    if (!paymentConsent) {
      toast.error(t('booking.consentRequired'));
      return;
    }
    try {
      setLoading(true);

      const currentUser = JSON.parse(localStorage.getItem('user') || '{}');

      const bookingData = {
        ...formData,
        // Только непустые проблемы, каждая с текстом и списком категорий.
        problems: formData.problems
          .filter((p) => p.text.trim())
          .map((p) => ({ text: p.text.trim(), categories: p.categories })),
        // captured UI choices (cosmetic until backend consumes them)
        duration,
        amount: total,
        paymentMethod: 'click',
        notify: true,
        useFreePromo: useFree,
        useSubscriptionFree: useSubFree,
        promoCode: promoApplied && !freeBooking ? promo.trim().toUpperCase() : undefined,
        clientCaseId: forCase || undefined,
        lawyerId: lawyer.id,
        lawyerName: lawyer.name,
        acceptedTerms: true,
        legalVersion: '2026-08-13',
        client: {
          id: currentUser.id,
          name: currentUser.name,
          avatar: null,
        },
        status: 'pending',
        startsAt: selectedDateSlots.find((slot) => slot.time === formData.preferredTime)?.startsAt,
      };

      // Реальные консультации клиента (раньше читался несуществующий localStorage-ключ →
      // проверка конфликтов была фиктивной). Берём активные/предстоящие с сервера.
      let existingConsultations = [];
      try {
        const all = await clientService.consultations.getConsultations({ bucket: 'all', limit: 100 });
        existingConsultations = (all.consultations || []).filter((c) =>
          ['payment_pending', 'pending', 'accepted', 'in_progress'].includes(c.status)
        );
      } catch (e) {
        existingConsultations = [];
      }

      const validation = ConflictDetector.validateConsultationBooking(bookingData, {
        existingConsultations,
        minHoursAhead: 2,
        maxConsultationsPerDay: 10,
      });

      ConflictDetector.logConflicts(validation);

      // Переводим конфликт по его типу (раньше сообщения были захардкожены по-русски)
      const conflictText = (c) => t('booking.conflict_' + c.type, { hours: c.details?.minimumAdvance ?? 2 });

      if (!validation.isValid) {
        const crit = validation.criticalConflicts[0];
        toast.error(crit ? conflictText(crit) : t('booking.toastConflict'));
        setLoading(false);
        return;
      }

      if (validation.warnings.length > 0) {
        validation.warnings.forEach((warning) => {
          toast.warning(conflictText(warning), { autoClose: 5000 });
        });
      }

      const booking = await clientService.lawyers.bookConsultation(lawyer.id, bookingData);
      openStage('lawyer'); // в меню появляется «С юристом»
      sessionStorage.removeItem(DRAFT);
      setMadeId(booking?.consultation?.id || null);
      if (booking?.consultation?.promoCode) dropPromo();

      // Модель B «оплата через 5 минут звонка»: предоплаты при брони НЕТ
      // (requiresPayment=false). Деньги спишутся на 5-й минуте разговора.
      // Блок ниже оставлен для обратной совместимости, если сервер вернёт requiresPayment.
      const consultationId = booking?.consultation?.id;
      if (booking?.requiresPayment && consultationId) {
        try {
          const payment = await clientService.lawyers.payConsultation(consultationId);
          if (payment.redirectUrl) { window.location.href = payment.redirectUrl; return; }
        } catch (payErr) { throw payErr; }
      }

      // Запоминаем выбор для следующей брони (тип/длительность/оплата).
      try { localStorage.setItem('booking:prefs', JSON.stringify({ consultationType: formData.consultationType, duration })); } catch { /* ignore */ }

      tellNews(); // после оплаты: меню сразу покажет «ждём ответа»
      buzz('success');
      setStep(4);
    } catch (error) {
      // Гейт верификации: нужен подтверждённый контакт — ведём в профиль подтвердить.
      if (error.response?.data?.code === 'CONTACT_UNVERIFIED') {
        toast.info(t('booking.verifyContact'), { autoClose: 6000 });
        onClose?.();
        navigate('/profile');
        return;
      }
      if (error.response?.data?.code === 'SLOT_UNAVAILABLE') {
        setStep(2);
        setFormData((current) => ({ ...current, preferredTime: '' }));
        await loadSlots();
      }
      toast.error(error.response?.data?.error || t('booking.toastError'));
    } finally {
      setLoading(false);
    }
  };

  // Реальный .ics: генерируем событие и скачиваем файл (раньше был фейковый тост).
  const addToCalendar = () => {
    const slot = selectedDateSlots.find((item) => item.time === formData.preferredTime);
    if (!slot?.startsAt || !slot?.endsAt) { toast.info(t('booking.toastCalendar')); return; }
    const start = new Date(slot.startsAt);
    const end = new Date(slot.endsAt);
    const fmt = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const esc = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MaslaXat//RU', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:maslaxat-${start.getTime()}@maslaxat.uz`,
      `DTSTART:${fmt(start)}`,
      `DTEND:${fmt(end)}`,
      `SUMMARY:${esc(`${t('booking.calTitle')} — ${profName}`)}`,
      `DESCRIPTION:${esc(t('booking.calDesc'))}`,
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'maslaxat-consultation.ics';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(t('booking.toastCalendar'));
  };

  const bookDone = () => {
    handleClose();
    navigate(madeId ? `/consultations/${madeId}` : '/consultations');
  };

  const formatName = { webrtc: t('booking.video'), chat: t('booking.chat'), audio: t('booking.audio'), zoom: 'Zoom' };
  const when = formData.preferredTime ? `${dateLabel}, ${formData.preferredTime}` : '';
  const money = (n) => `${fmt(n)} ${t('booking.sum')}`;
  const topic = (cid) => specLabel(t, activeSpecs.find((s) => s.id === cid)?.name || cid);
  const steps = t('booking.steps');
  const list = (rows) => (
    <dl className="bk-rows">{rows.filter(Boolean).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  );
  const choice = (name, items, value, pick) => (
    <div className="bk-seg" role="group" aria-label={name}>
      {items.map(([id, text]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => pick(id)}>{text}</button>)}
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={(_, why) => (why === 'escapeKeyDown' && step > 1 && step < 4 ? goBack() : handleClose())}
      maxWidth={false}
      slotProps={{ backdrop: { className: 'aip-dim' } }}
      PaperProps={{ className: 'bk', 'aria-label': t('booking.title') }}
    >
      <header className="bk-head">
        {step > 1 && step < 4 ? <button type="button" className="bk-round" onClick={goBack} aria-label={t('booking.back')}><Icon name="back" size={22} /></button> : <span className="bk-face" aria-hidden="true">{profInitials}</span>}
        <div>
          <b>{profName}</b>
          <small>{[profRating > 0 && `★ ${profRating}`, lawyerSpecNames.slice(0, 2).map((s) => specLabel(t, s)).join(', ')].filter(Boolean).join(' · ') || t('booking.title')}</small>
        </div>
        <button type="button" className="bk-round" onClick={handleClose} aria-label={t('booking.close')}><Icon name="close" size={20} /></button>
      </header>
      <ol className="bk-path" aria-label={t('booking.progress')}>
        {steps.map((name, i) => (
          <li key={name} data-done={step > i + 1 || undefined} aria-current={step === i + 1 ? 'step' : undefined}>
            <button type="button" disabled={step <= i + 1 || step === 4} onClick={() => setStep(i + 1)}>{name}</button>
          </li>
        ))}
      </ol>

      <div className="bk-body" key={step}>
        {step === 1 && (
          <>
            {formData.problems.map((p, i) => (
              <section key={i} className="bk-ask">
                <label htmlFor={`bk-ask-${i}`}>{i ? `${t('booking.problemN')} ${i + 1}` : t('booking.what')}</label>
                {i > 0 && <button type="button" className="bk-word" onClick={() => removeProblem(i)}>{t('booking.drop')}</button>}
                <textarea id={`bk-ask-${i}`} rows={3} value={p.text} onChange={(e) => setProblemText(i, e.target.value)} placeholder={t('booking.questionPlaceholder')} />
                <button type="button" className="bk-line" aria-expanded={openCat === i} aria-controls={`bk-topics-${i}`} onClick={() => setOpenCat(openCat === i ? -1 : i)}>
                  <span>{t('booking.topic')}</span><b>{p.categories.length ? p.categories.map(topic).join(', ') : t('booking.categoriesSelect')}</b><Icon name="chevron" size={18} />
                </button>
                {openCat === i && (
                  <ul id={`bk-topics-${i}`} className="bk-topics">
                    {[...activeSpecs].sort((a, b) => covers(b.id) - covers(a.id)).map((sp) => (
                      <li key={sp.id}>
                        <button type="button" aria-pressed={p.categories.includes(sp.id)} onClick={() => toggleProblemCategory(i, sp.id)}>{specLabel(t, sp.name)}{covers(sp.id) && <small>{t('booking.handles')}</small>}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
            {lawyerCatIds.length > 0 && formData.problems.some((p) => p.categories.some((cid) => !covers(cid))) && <p className="bk-note">{t('booking.categoryMismatch')}</p>}
            {formData.problems.length < 10 && formData.problems[formData.problems.length - 1].text.trim() && <button type="button" className="bk-word" onClick={addProblem}>{t('booking.addProblem')}</button>}
            {cases.length > 0 && (
              <label className="bk-line">
                <span>{t('booking.folder')}</span>
                <select value={forCase} onChange={(e) => setForCase(e.target.value)}>
                  <option value="">{t('trip.newCase')}</option>
                  {cases.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select><Icon name="chevron" size={18} />
              </label>
            )}
            <h3>{t('booking.how')}</h3>
            {choice(t('booking.typeLabel'), offeredFormats.map((f) => [f, formatName[f] || f]), formData.consultationType, (f) => handleChange('consultationType', f))}
            {choice(t('booking.duration'), offeredDurations.map((d) => [d, `${d} ${t('booking.min')}`]), duration, setDuration)}
          </>
        )}

        {step === 2 && (
          <>
            {/* Пустой календарь без объяснения выглядит как сломанная форма: говорим прямо, почему окон нет */}
            {slotsLoading && dates.length === 0 && <p className="bk-note" role="status">{t('common.loading')}</p>}
            {slotsFailed && <><p className="bk-note bad" role="alert">{t('booking.slotsFailed')}</p><button type="button" className="bk-word" onClick={loadSlots}>{t('common.retry')}</button></>}
            {!slotsLoading && !slotsFailed && dates.length === 0 && <p className="bk-note">{t('booking.noSlotsAtAll')}</p>}
            {dates.length > 0 && (
              <div className="bk-days" role="group" aria-label={t('booking.date')}>
                {dates.map((d) => <button type="button" key={d.iso} aria-pressed={formData.preferredDate === d.iso} aria-label={`${d.dow}, ${d.label}`} onClick={() => handleChange('preferredDate', d.iso)}><small>{d.dow}</small>{d.d}</button>)}
              </div>
            )}
            {dates.length > 0 && <h3>{dateLabel || t('booking.pickDateFirst')}</h3>}
            {slotMeta?.timezone && slotMeta.clientTimezone && slotMeta.timezone !== slotMeta.clientTimezone && <p className="bk-note">
              {t('trip.tzHint', { lawyer: slotMeta.timezone.split('/').pop(), client: slotMeta.clientTimezone.split('/').pop() })}
            </p>}
            {timeSlots.length > 0
              ? <ol className="bk-times" aria-label={t('booking.time')}>{timeSlots.map((slot) => <li key={slot}><button type="button" aria-pressed={formData.preferredTime === slot} onClick={() => handleChange('preferredTime', slot)}>{slotLabel(slot)}</button></li>)}</ol>
              : formData.preferredDate && !slotsLoading && dates.length > 0 && <p className="bk-note">{t('booking.noSlots')}</p>}
          </>
        )}

        {step === 3 && (
          <>
            {list([
              [t('booking.dateTime'), when],
              [t('booking.format'), `${formatName[formData.consultationType] || ''}, ${durLabel}`],
              [t('booking.cost'), freeBooking ? <><s>{money(subtotal)}</s> {t('booking.free')}</> : money(subtotal)],
              promoApplied && !freeBooking && [`${t('booking.promo')} ${promo.trim().toUpperCase()}`, `−${money(discount)}`],
            ])}
            {loyalty?.freeNow && <p className="bk-gift"><b>{t('booking.firstFree')}</b>{t('booking.firstFreeSub')}</p>}
            {useSubFree && <p className="bk-gift"><b>{t('booking.subFree')}</b>{t('booking.subFreeSub').replace('{n}', subLeft)}</p>}
            {!freeBooking && (
              <>
                <form className="bk-line" onSubmit={(e) => { e.preventDefault(); applyPromo(); }}>
                  <input value={promo} onChange={(e) => setPromo(e.target.value)} placeholder={t('booking.promo')} aria-label={t('booking.promo')} autoCapitalize="characters" autoComplete="off" enterKeyHint="done" />
                  {promo.trim() && <button type="submit" className="bk-word" disabled={promoLoading}>{promoLoading ? t('booking.checking') : t('booking.apply')}</button>}
                </form>
                <p role="status" className={promoBad ? 'bk-note bad' : promoApplied ? 'bk-note ok' : 'bk-note'}>{promoApplied ? `${t('booking.promoOk')} −${promoPercent}%` : promoBad && (promoMsg || t('booking.promoBad'))}</p>
                <p className="bk-gift plain"><b>{t('money.viaClick')}</b>{t('money.viaClickNote')}</p>
              </>
            )}
            <label className="bk-agree">
              <input type="checkbox" checked={paymentConsent} onChange={(e) => setPaymentConsent(e.target.checked)} />
              <span>
                {t('booking.consentPrefix')}{' '}
                <a href="/terms" target="_blank" rel="noopener noreferrer">{t('booking.terms')}</a>,{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer">{t('booking.privacy')}</a>{' '}
                {t('booking.and')}{' '}
                <a href="/refund-policy" target="_blank" rel="noopener noreferrer">{t('booking.refundPolicy')}</a>.
              </span>
            </label>
          </>
        )}

        {step === 4 && (
          <div className="bk-done">
            <h2>{t('trip.sent')}</h2>
            <p>{t('trip.sentText', { name: profName })}{total > 0 ? ` ${t('trip.sentPaid')}` : ''}</p>
            {list([
              [t('booking.dateTime'), when],
              [t('booking.format'), `${formatName[formData.consultationType] || ''}, ${durLabel}`],
              [t('booking.cost'), total ? money(total) : t('booking.free')],
            ])}
            <button type="button" className="bk-word" onClick={addToCalendar}>{t('booking.addCalendar')}</button>
          </div>
        )}
      </div>

      <footer className="bk-foot">
        {step < 4 && <p><b>{freeBooking ? t('booking.free') : money(total)}</b><small>{when || durLabel}</small></p>}
        {step < 3 && <button type="button" className="bk-go" onClick={goNext}>{t('booking.next')}</button>}
        {step === 3 && <button type="button" className="bk-go" onClick={handlePayNow} disabled={loading} data-wait={!paymentConsent || undefined}>{loading ? t('booking.paying') : t(freeBooking ? 'booking.bookFree' : 'booking.pay')}</button>}
        {step === 4 && <button type="button" className="bk-go" onClick={bookDone}>{t('trip.openMeeting')}</button>}
      </footer>
    </Dialog>
  );
};

export default BookingModal;

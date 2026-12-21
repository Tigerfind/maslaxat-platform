import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Slider, Chip, TextField, CircularProgress, MenuItem } from '@mui/material';
import { PhotoCameraOutlined, GavelOutlined, CheckRounded, SaveOutlined } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { updateProfile } from '../../store/slices/authSlice';
import AccountPanel, { LogoutRow } from '../../components/Account/AccountPanel';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import VerificationDocuments from '../../components/Lawyer/VerificationDocuments';
import { useTranslation } from '../../i18n';
import { specLabel } from '../../utils/specLabel';
import { SPECIALIZATION_NAMES } from '../../constants/specializations';
import { formatMoneyInput } from '../../utils/consultationLocale';

/*
  ─────────────────────────────────────────────────────────────
  LAWYER PROFILE EDIT  (/lawyer/profile/edit)
  Ported 1:1 from ClaudeDesign → LawyerApp "PROFILE EDIT".
   • Photo upload · main info (description ≥50, experience 0–40,
     city, price ≥50k) · specialization chips · weekly schedule
   • GET / PUT /lawyer/profile (multipart) — unchanged data layer.
  Chrome (sidebar + topbar + dark toggle + lang + bell) = <GlassShell>.
  ─────────────────────────────────────────────────────────────
*/

const glassCard = {
  background: 'transparent',
  borderTop: '1px solid var(--border)',
  borderRadius: 0,
};

const cardHeading = {
  fontSize: 14,
  fontWeight: 600,
  letterSpacing: 0,
  textTransform: 'none',
  color: 'var(--text)',
  marginBottom: 20,
};

const fieldLabel = {
  fontSize: 12,
  letterSpacing: 0,
  textTransform: 'none',
  color: 'var(--text3)',
  marginBottom: 8,
};

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// Единый справочник специализаций (тот же, что в брони и онбординге).
const SPECIALIZATIONS = SPECIALIZATION_NAMES;
const PRICE_OPTIONS = [50000, 100000, 150000, 200000, 250000, 300000, 350000, 400000, 450000, 500000, 750000, 1000000, 1500000, 2000000, 3000000, 5000000, 10000000];

const inputSx = {
  '& .MuiOutlinedInput-root': {
    background: 'var(--canvas)',
    borderRadius: 'var(--radius)',
    color: 'var(--text)',
    fontFamily: 'inherit',
    '& fieldset': { borderColor: 'var(--border)' },
    '&:hover fieldset': { borderColor: 'var(--accent)' },
    '&.Mui-focused fieldset': { borderColor: 'var(--accent)', borderWidth: 1 },
  },
  '& .MuiInputBase-input, & textarea': { color: 'var(--text)', fontSize: 16 },
  '& .MuiFormHelperText-root': { color: 'var(--text3)' },
};

const timeSx = {
  width: 'min(128px, 100%)',
  ...inputSx,
};

const initialsOf = (name = '') =>
  name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'Ю';

const LawyerProfileEditPage = () => {
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const DAYS = t('lawyerPanel.days');
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [verificationStatus, setVerificationStatus] = useState('draft');
  const [meta, setMeta] = useState({ rating: 0, cases: 0 }); // для мини-статистики шапки

  const [form, setForm] = useState({
    description: '',
    greeting: '',
    showOutcomes: false,
    autoReports: true,
    experience: 0,
    price: 200000,
    location: 'Ташкент',
    specialization: '',
    specializations: [],
    schedule: {},
    avatarFile: null,
    avatarPreview: null,
  });

  // Load current profile
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/lawyer/profile');
        const p = res.data.profile || {};
        setForm({
          description: p.description || '',
          greeting: p.greeting || '',
          showOutcomes: p.showOutcomes === true,
          autoReports: p.autoReports !== false,
          experience: p.experience || 0,
          price: p.price || 200000,
          location: p.location || 'Ташкент',
          specialization: p.specialization || '',
          specializations: Array.isArray(p.specializations) && p.specializations.length
            ? p.specializations
            : (p.specialization ? [p.specialization] : []),
          schedule: p.schedule || {},
          avatarFile: null,
          avatarPreview: res.data.user?.avatar || null,
        });
        setVerificationStatus(p.verificationStatus || 'draft');
        setMeta({ rating: p.rating || 0, cases: p.completedCases || 0 });
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [attempt]);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  // Единый формат {enabled, from, to} (совместимо с редактором «Часы приёма»).
  const toggleDay = (key) => {
    const current = form.schedule[key];
    handleChange('schedule', {
      ...form.schedule,
      [key]: current?.enabled
        ? { ...current, enabled: false }
        : { enabled: true, from: current?.from || '09:00', to: current?.to || '18:00' },
    });
  };

  const updateTime = (key, field, value) => {
    handleChange('schedule', {
      ...form.schedule,
      [key]: { ...form.schedule[key], [field]: value },
    });
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      handleChange('avatarFile', file);
      handleChange('avatarPreview', URL.createObjectURL(file));
    }
  };

  const handleSave = async () => {
    if (!form.description || form.description.length < 50) {
      toast.error(t('lawyerPanel.descMin'));
      return;
    }
    if (!form.specializations || form.specializations.length === 0) {
      toast.error(t('lawyerPanel.specRequired'));
      return;
    }
    if (form.price < 50000) {
      toast.error(t('lawyerPanel.priceMin'));
      return;
    }

    setSaving(true);
    try {
      const formData = new FormData();
      formData.append('description', form.description);
      formData.append('greeting', form.greeting || '');
      formData.append('showOutcomes', String(form.showOutcomes));
      formData.append('autoReports', String(form.autoReports));
      formData.append('experience', String(form.experience));
      formData.append('specializations', JSON.stringify(form.specializations));
      formData.append('price', String(form.price));
      formData.append('location', form.location);
      formData.append('schedule', JSON.stringify(form.schedule));
      if (form.avatarFile) formData.append('avatar', form.avatarFile);

      const res = await api.put('/lawyer/profile', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      // Update avatar in Redux store if it changed
      if (res.data.user?.avatar) {
        dispatch(updateProfile({ avatar: res.data.user.avatar }));
      }

      toast.success(t('lawyerPanel.profileSaved'));
      navigate('/lawyer/dashboard');
    } catch (err) {
      toast.error(err.response?.data?.error || t('lawyerPanel.saveError'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <GlassShell active="/lawyer/profile/edit" title={t('lawyerPanel.profileTitle')} subtitle={t('lawyerPanel.profileSub')} role="lawyer">
        <div style={{ display: 'flex', justifyContent: 'center', padding: '80px 0' }}>
          <CircularProgress sx={{ color: 'var(--accent)' }} />
        </div>
      </GlassShell>
    );
  }

  // Без загруженного профиля форму не показываем: «Сохранить» затёрло бы настоящие часы и описание пустыми
  if (error) {
    return (
      <GlassShell active="/lawyer/profile/edit" title={t('lawyerPanel.profileTitle')} subtitle={t('lawyerPanel.profileSub')} role="lawyer">
        <ErrorState error={error} onRetry={() => setAttempt((n) => n + 1)} title={t('lawyerPanel.loadProfileError')} />
      </GlassShell>
    );
  }

  const expLabel = form.experience === 0 ? t('lawyerPanel.noExperience') : `${form.experience} ${t('lawyerPanel.expYears')}`;

  return (
    <GlassShell active="/lawyer/profile/edit" title={t('lawyerPanel.profileTitle')} subtitle={t('lawyerPanel.profileSub')} role="lawyer">
      <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Форма длинная: строка разделов сверху ведёт к нужному месту, «Сохранить» всегда под рукой внизу */}
        <nav className="profile-jump" aria-label={t('lawyerPanel.jumpLabel')}>
          {[['pe-photo', 'jumpPhoto'], ['pe-about', 'jumpAbout'], ['pe-hours', 'jumpHours'], ['pe-docs', 'jumpDocs']].map(([id, key]) => (
            <button key={id} type="button" className="console-tab" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}>{t(`lawyerPanel.${key}`)}</button>
          ))}
        </nav>
        {/* Photo — «Аврора-обложка» (вариант C) */}
        <div id="pe-photo" className="profile-anchor" style={{ ...glassCard, padding: 0, overflow: 'hidden' }}>
          {/* Обложка: меш-градиент (аврора) + стеклянная кнопка «Сменить фото» */}
          <div className="lp-cover" style={{
            height: 120, position: 'relative',
            background: 'radial-gradient(60% 140% at 12% 0%, color-mix(in srgb, var(--accent) 45%, transparent), transparent 62%), repeating-linear-gradient(45deg, color-mix(in srgb, var(--accent) 14%, transparent) 0 1px, transparent 1px 22px), var(--nav-active)',
          }}>
            <label style={{
              position: 'absolute', right: 16, top: 16, display: 'inline-flex', alignItems: 'center', gap: 6,
              background: 'rgba(255,255,255,0.18)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
              border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: 12, padding: '9px 14px',
               fontSize: 12, fontWeight: 600, letterSpacing: 0, cursor: 'pointer', fontFamily: 'inherit',
            }} role="button" tabIndex={0} onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.currentTarget.querySelector('input')?.click();
              }
            }}>
              <PhotoCameraOutlined sx={{ fontSize: 16 }} /> {t('lawyerPanel.changePhoto')}
              <input hidden type="file" accept="image/*" onChange={handleAvatarChange} />
            </label>
          </div>
          {/* Тело: квадратный аватар с наложением + имя + специализации + мини-статы */}
          <div className="lp-id" style={{ padding: '0 26px 24px', marginTop: -46, position: 'relative' }}>
            <div style={{ position: 'relative', width: 96, height: 96 }}>
              <div style={{
                width: 96, height: 96, borderRadius: 26, border: '4px solid var(--surface)',
                background: form.avatarPreview ? `center/cover no-repeat url(${form.avatarPreview})` : 'var(--accent)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-accent)', fontSize: 30, fontWeight: 400,
                boxShadow: '0 12px 26px rgba(0,0,0,0.22)',
              }}>
                {!form.avatarPreview && initialsOf(user?.name)}
              </div>
              {verificationStatus === 'approved' && (
                <div title={t('verification.approvedNote')} style={{ position: 'absolute', right: -6, bottom: -6, width: 30, height: 30, borderRadius: '50%', background: 'var(--success)', border: '3px solid var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 15 }}>
                  <CheckRounded sx={{ fontSize: 16 }} />
                </div>
              )}
            </div>
            <div style={{ fontSize: 21, fontWeight: 650, color: 'var(--text)', marginTop: 14, letterSpacing: 0 }}>{user?.name || t('lawyerPanel.lawyerFallback')}</div>
            <div style={{ fontSize: 13, color: 'var(--text3)', marginTop: 3 }}>
              {(form.specializations || []).map((s) => specLabel(t, s)).join(' · ') || t('lawyerPanel.fillProfile')}
            </div>
            {/* Мини-статистика */}
            <div style={{ display: 'flex', gap: 24, marginTop: 16, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 650, color: 'var(--text)', lineHeight: 1 }}>{Number(meta.rating) > 0 ? `${Number(meta.rating).toFixed(1)}★` : '—'}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text3)', textTransform: 'none', letterSpacing: 0, marginTop: 4 }}>{t('lawyerPanel.rating')}</div>
              </div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 650, color: 'var(--text)', lineHeight: 1 }}>{meta.cases || 0}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text3)', textTransform: 'none', letterSpacing: 0, marginTop: 4 }}>{t('lawyerPanel.consultationsDone')}</div>
              </div>
              <div>
                <div style={{ fontSize: 16, fontWeight: 650, color: 'var(--text)', lineHeight: 1 }}>{form.location || '—'}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text3)', textTransform: 'none', letterSpacing: 0, marginTop: 4 }}>{t('lawyerPanel.city')}</div>
              </div>
            </div>
          </div>
        </div>

        <AccountPanel role="lawyer" id={user?.id} />

        {/* Main info */}
        <div id="pe-about" className="profile-anchor" style={{ ...glassCard, padding: 26 }}>
          <div style={cardHeading}>{t('lawyerPanel.mainInfo')}</div>

          <div style={fieldLabel}>{t('lawyerPanel.about')}</div>
          <TextField
            fullWidth
            multiline
            minRows={3}
            value={form.description}
            onChange={(e) => handleChange('description', e.target.value)}
            placeholder={t('lawyerPanel.aboutPlaceholder')}
            helperText={t('lawyerPanel.charsHelper', { n: form.description.length })}
            inputProps={{ maxLength: 500 }}
            sx={{ mb: 2.5, ...inputSx }}
          />

          {/* Автоприветствие в чате */}
          <div style={fieldLabel}>{t('lawyerPanel.greeting')}</div>
          <TextField
            fullWidth
            multiline
            minRows={2}
            value={form.greeting}
            onChange={(e) => handleChange('greeting', e.target.value)}
            placeholder={t('lawyerPanel.greetingPlaceholder')}
            helperText={t('lawyerPanel.greetingHelper')}
            inputProps={{ maxLength: 1000 }}
            sx={{ mb: 2.5, ...inputSx }}
          />

          <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 22, cursor: 'pointer' }}>
            <input type="checkbox" checked={form.showOutcomes} onChange={(e) => handleChange('showOutcomes', e.target.checked)} style={{ width: 22, height: 22, flexShrink: 0, margin: '1px 0 0', accentColor: 'var(--accent)' }} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 15, color: 'var(--text)' }}>{t('lawyerPanel.showOutcomes')}</span>
              <span style={{ display: 'block', marginTop: 2, fontSize: 13, lineHeight: 1.5, color: 'var(--text2)' }}>{t('lawyerPanel.showOutcomesHelper')}</span>
            </span>
          </label>

          <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 22, cursor: 'pointer' }}>
            <input type="checkbox" checked={form.autoReports} onChange={(e) => handleChange('autoReports', e.target.checked)} style={{ width: 22, height: 22, flexShrink: 0, margin: '1px 0 0', accentColor: 'var(--accent)' }} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 15, color: 'var(--text)' }}>{t('lawyerPanel.autoReports')}</span>
              <span style={{ display: 'block', marginTop: 2, fontSize: 13, lineHeight: 1.5, color: 'var(--text2)' }}>{t('lawyerPanel.autoReportsHelper')}</span>
            </span>
          </label>

          <div className="lawyer-profile-city-price" style={{ display: 'flex', gap: 18, marginBottom: 20 }}>
            <div style={{ flex: 1 }}>
              <div style={fieldLabel}>{t('lawyerPanel.city')}</div>
              <TextField
                fullWidth
                size="small"
                value={form.location}
                onChange={(e) => handleChange('location', e.target.value)}
                sx={inputSx}
              />
            </div>
            <div style={{ flex: 1 }}>
              <div style={fieldLabel}>{t('lawyerPanel.priceSum')}</div>
              <TextField select fullWidth size="small" value={form.price} onChange={(event) => handleChange('price', Number(event.target.value))} inputProps={{ 'aria-label': t('lawyerPanel.priceSum') }} sx={inputSx}>
                {[...new Set([...PRICE_OPTIONS, Number(form.price)])].sort((a, b) => a - b).map((amount) => <MenuItem key={amount} value={amount}>{formatMoneyInput(amount, language)} {t('lawyerPanel.sum')}</MenuItem>)}
              </TextField>
            </div>
          </div>

          <div style={{ ...fieldLabel, marginBottom: 4 }}>{t('lawyerPanel.experienceLabel')}: {expLabel}</div>
          <div style={{ padding: '0 4px', marginBottom: 20 }}>
            <Slider
              value={form.experience}
              onChange={(_, v) => handleChange('experience', v)}
              min={0}
              max={40}
              step={1}
              marks={[{ value: 0, label: '0' }, { value: 10, label: '10' }, { value: 20, label: '20' }, { value: 40, label: '40+' }]}
              sx={{
                color: 'var(--accent)',
                '& .MuiSlider-markLabel': { color: 'var(--text3)', fontSize: 11 },
                '& .MuiSlider-rail': { color: 'var(--border-strong)' },
              }}
            />
          </div>

          <div style={{ ...fieldLabel, marginBottom: 10 }}>{t('lawyerPanel.specialization')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {SPECIALIZATIONS.map((spec) => {
              const selected = (form.specializations || []).includes(spec);
              const toggleSpec = () => {
                const cur = form.specializations || [];
                handleChange('specializations', cur.includes(spec) ? cur.filter((s) => s !== spec) : [...cur, spec]);
              };
              return (
                <Chip
                  key={spec}
                  label={specLabel(t, spec)}
                  icon={<GavelOutlined sx={{ fontSize: 14, color: selected ? 'var(--on-accent) !important' : 'var(--accent) !important' }} />}
                  onClick={toggleSpec}
                  sx={{
                    borderRadius: 'var(--radius)',
                    fontFamily: 'inherit',
                    background: selected ? 'var(--accent)' : 'var(--canvas)',
                    color: selected ? 'var(--on-accent)' : 'var(--text2)',
                    border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                    '&:hover': { background: selected ? 'var(--accent-dark)' : 'var(--border)' },
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Schedule */}
        <div id="pe-hours" className="profile-anchor" style={{ ...glassCard, padding: 26 }}>
          <div style={cardHeading}>{t('lawyerPanel.schedule')}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {DAY_KEYS.map((key, idx) => {
              const active = !!form.schedule[key]?.enabled;
              return (
                <div key={key} className="lawyer-profile-schedule-row" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <Chip
                     label={DAYS[idx]}
                     onClick={() => toggleDay(key)}
                     aria-pressed={active}
                    size="small"
                    sx={{
                      width: 52,
                      cursor: 'pointer',
                      borderRadius: 'var(--radius)',
                      fontFamily: 'inherit',
                      background: active ? 'var(--accent)' : 'var(--canvas)',
                      color: active ? 'var(--on-accent)' : 'var(--text2)',
                      border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                      '&:hover': { background: active ? 'var(--accent-dark)' : 'var(--border)' },
                    }}
                  />
                  {active && (
                    <div className="lawyer-profile-times" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <TextField
                        type="time"
                        size="small"
                         value={form.schedule[key]?.from || '09:00'}
                         inputProps={{ 'aria-label': `${DAYS[idx]} ${t('onboarding.lblFrom')}` }}
                        onChange={(e) => updateTime(key, 'from', e.target.value)}
                        sx={timeSx}
                      />
                      <span style={{ color: 'var(--text3)' }}>—</span>
                      <TextField
                        type="time"
                        size="small"
                         value={form.schedule[key]?.to || '18:00'}
                         inputProps={{ 'aria-label': `${DAYS[idx]} ${t('onboarding.lblTo')}` }}
                        onChange={(e) => updateTime(key, 'to', e.target.value)}
                        sx={timeSx}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Верификационные документы (диплом/лицензия/удостоверение) */}
        <div id="pe-docs" className="profile-anchor"><VerificationDocuments initialStatus={verificationStatus} /></div>

        {/* Save — прилипает к низу экрана, пока форма длиннее окна */}
        <button
          className="profile-save"
          onClick={handleSave}
          disabled={saving}
          style={{
            alignSelf: 'flex-start',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            background: 'linear-gradient(135deg, var(--accent), var(--accent-dark))',
            color: 'var(--on-accent)',
            border: 'none',
            fontSize: 13,
            fontWeight: 500,
            letterSpacing: 0,
            textTransform: 'none',
            padding: '14px 32px',
            borderRadius: 'var(--radius)',
            cursor: saving ? 'default' : 'pointer',
            opacity: saving ? 0.7 : 1,
            fontFamily: 'inherit',
          }}
        >
          {saving ? <CircularProgress size={16} sx={{ color: 'var(--on-accent)' }} /> : <SaveOutlined sx={{ fontSize: 18 }} />}
          {saving ? t('lawyerPanel.savingProfile') : t('lawyerPanel.saveChanges')}
        </button>
        <LogoutRow />
      </div>
      <style>{`
        @media(max-width:600px){
          .lawyer-profile-city-price{flex-direction:column}
          .lawyer-profile-schedule-row{align-items:stretch !important;gap:8px !important}
          .lawyer-profile-schedule-row>.MuiChip-root{width:100% !important;min-height:44px}
          .lawyer-profile-times{display:grid !important;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);width:100%}
          .lawyer-profile-times>.MuiFormControl-root{width:100% !important}
        }
        @media(max-width:360px){.lawyer-profile-times{grid-template-columns:1fr !important}.lawyer-profile-times>span{display:none}}
      `}</style>
    </GlassShell>
  );
};

export default LawyerProfileEditPage;

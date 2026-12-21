import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  TextField,
  InputAdornment,
  IconButton,
  Rating,
  Slider,
  FormControl,
  Select,
  MenuItem,
  Pagination,
  Drawer,
  useMediaQuery,
  Tooltip,
} from '@mui/material';
import { SearchOutlined, Close, StarRounded, FavoriteBorderOutlined, FavoriteRounded, TuneOutlined, CheckRounded, CloseRounded, CardGiftcardOutlined, ArrowUpwardRounded, ArrowDownwardRounded, AccessTimeRounded, VideocamRounded, CallRounded, ForumRounded, WorkspacePremiumOutlined } from '../../components/UI/iconSet';
import clientService from '../../services/clientService';
import { pageLabel } from '../../components/Client/CabinetUI';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { specLabel } from '../../utils/specLabel';
import BookingModal from '../../components/BookingModal';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import LawyerRow from './LawyerRow';
import { PhoneSheet } from '../../components/GlassKit/PhoneChrome';
import Icon from '../../components/UI/Icon';
import { SkeletonCard } from '../../components/UI/Skeleton';
import ErrorState from '../../components/UI/ErrorState';
import { LAWYER_MAX_PRICE } from '../../services/clientService';

/*
  ─────────────────────────────────────────────────────────────
  LAWYERS CATALOG  (/lawyers)
  Ported 1:1 from ClaudeDesign → client/04_LAWYERS_CATALOG.html.
  Sidebar filters (specialization / min-rating / price / experience) +
  search & sort row + glass lawyer cards (avatar, rating, tags, exp,
  "от N сум", favorite heart → toggle, "Записаться" → BookingModal).
  Data layer unchanged: clientService.lawyers.searchLawyers,
  clientService.favorites.{get,add,remove}. Chrome = <GlassShell>.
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
  'linear-gradient(135deg,#9A7BA0,#6A4A7A)',
];

const initialsOf = (name = '') =>
  name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '—';

// Потолок фильтра цены (сум). Разовая консультация у топ-адвоката реально доходит до ~2–4 млн;
// 10 млн даёт запас под премиум-сегмент. Дефолт диапазона = [0, MAX_PRICE] (показывать всех).
const MAX_PRICE = LAWYER_MAX_PRICE;
// Пороги быстрых фильтров. Держим синхронно с backend/src/routes/lawyers.js:
// сервер присылает их в facets, эти значения — фолбэк, если фасеты не пришли.
const HIGH_RATING_FROM = 4.5;
const EXPERIENCED_PRESET = '10+';
// Значение языка должно совпадать с тем, что лежит в профилях юристов.
const ENGLISH = 'Английский';

// Опции сортировки с иконками
const SORT_OPTS = [
  { v: 'recommended', k: 'sortRecommended', icon: <WorkspacePremiumOutlined sx={{ fontSize: 18 }} /> },
  { v: 'rating', k: 'sortRating', icon: <StarRounded sx={{ fontSize: 18 }} /> },
  { v: 'price_low', k: 'sortPriceAsc', icon: <ArrowUpwardRounded sx={{ fontSize: 18 }} /> },
  { v: 'price_high', k: 'sortPriceDesc', icon: <ArrowDownwardRounded sx={{ fontSize: 18 }} /> },
  { v: 'experience', k: 'sortExperience', icon: <AccessTimeRounded sx={{ fontSize: 18 }} /> },
];

const labelStyle = {
  fontSize: 12,
  letterSpacing: 0,
  textTransform: 'none',
  color: 'var(--text3)',
  marginBottom: 10,
};

// Нативный select для фильтров город/язык (в стиле панели)
const selectFilterStyle = {
  width: '100%',
  minHeight: 44,
  padding: '11px 12px',
  marginBottom: 24,
  borderRadius: 'var(--radius)',
  border: '1px solid var(--border)',
  background: 'var(--canvas)',
  color: 'var(--text)',
  fontFamily: 'inherit',
  fontSize: 13.5,
  cursor: 'pointer',
};

// glass Select sx (used for experience + sort)
const glassSelectSx = {
  fontFamily: 'inherit',
  fontSize: 14,
  color: 'var(--text)',
  background: 'var(--card-glass)',
  minHeight: 44,
  borderRadius: 'var(--radius)',
  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--border)' },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--accent)' },
  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--accent)', borderWidth: 1 },
  '& .MuiSvgIcon-root': { color: 'var(--text3)' },
};

const LawyersPageGlass = () => {
  const navigate = useNavigate();
  const location = useLocation(); // state.caseId — дело, для которого ищут юриста
  const { t } = useTranslation();
  const { specializations } = useSelector((state) => state.specializations);
  const authUserId = useSelector((state) => state.auth.user?.id);
  const isMobile = useMediaQuery('(max-width:900px)');
  const isPhone = useMediaQuery('(max-width:600px)');
  const [slot, setSlot] = useState(null); // время, выбранное прямо в списке
  const [pick, setPick] = useState(null); // телефон: какое слово строки выбирают — spec, who, sort

  const [lawyers, setLawyers] = useState([]);
  const [allSpecs, setAllSpecs] = useState(false); // колонка специализаций: сначала шесть и выбранные
  const [pickOpen, setPickOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [selectedLawyer, setSelectedLawyer] = useState(null);
  const [favoriteLawyers, setFavoriteLawyers] = useState(new Set());
  const [favoritePending, setFavoritePending] = useState(new Set());
  const [favoritesReady, setFavoritesReady] = useState(false);
  const [favoritesError, setFavoritesError] = useState(false);
  const [favoritesRetryKey, setFavoritesRetryKey] = useState(0);
  const [failedAvatars, setFailedAvatars] = useState(new Set());
  const [firstFree, setFirstFree] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const requestIdRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const favoriteGenerationRef = useRef(0);
  const presenceUpdatesRef = useRef(new Map());

  // Акция «первая консультация бесплатно» — показываем объявление, если доступна
  useEffect(() => {
    api.get('/client/consultations/loyalty')
      .then((res) => setFirstFree(!!res.data?.freeNow))
      .catch(() => setFirstFree(false));
  }, []);

  const [filters, setFilters] = useState({
    specializations: [],
    minRating: 0,
    priceRange: [0, MAX_PRICE],
    experience: '',
    sortBy: 'recommended',
    onlineOnly: false,
    zoomAvailable: false,
    location: '',
    language: '',
    // Подбор «под себя»: ценовой сегмент и ступень юриста. Сортировка отвечает
    // на «в каком порядке», эти два — на «кто мне вообще подходит».
    budget: '',
    status: '',
    availableNow: false,
  });
  const [draftPriceRange, setDraftPriceRange] = useState([0, MAX_PRICE]);
  const [filterOptions, setFilterOptions] = useState({ locations: [], languages: [] });
  // Фасеты каталога: счётчики для чипов и порог «недорого» из реальных цен.
  const [facets, setFacets] = useState(null);
  const [totalFound, setTotalFound] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setCurrentPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++requestIdRef.current;
    const load = async () => {
      try {
        if (hasLoadedRef.current) setRefreshing(true);
        else setLoading(true);
        setLoadError(null);
        const { specializations: selectedSpecializations, ...restFilters } = filters;
        const response = await clientService.lawyers.searchLawyers({
          ...restFilters,
          specialization: (selectedSpecializations || []).join(','),
          search: debouncedSearch,
          page: currentPage,
          limit: 9,
        }, { signal: controller.signal });
        if (requestId !== requestIdRef.current) return;
        const mergedLawyers = (response.lawyers || []).map((lawyer) => {
          const realtime = presenceUpdatesRef.current.get(lawyer.id);
          const realtimeAt = Date.parse(realtime?.observedAt || 0);
          const responseAt = Date.parse(lawyer.presenceObservedAt || 0);
          if (realtime && realtimeAt > responseAt) {
            return { ...lawyer, online: realtime.online === true, lastSeenAt: realtime.lastSeenAt || null, presenceObservedAt: realtime.observedAt };
          }
          if (lawyer.presenceObservedAt) {
            presenceUpdatesRef.current.set(lawyer.id, {
              userId: lawyer.id,
              role: 'lawyer',
              online: lawyer.online,
              lastSeenAt: lawyer.lastSeenAt,
              observedAt: lawyer.presenceObservedAt,
            });
          }
          return lawyer;
        });
        setLawyers(mergedLawyers);
        setTotalPages(response.totalPages || 1);
        setTotalFound(response.total || 0);
        setFacets(response.facets || null);
        hasLoadedRef.current = true;
      } catch (error) {
        if (controller.signal.aborted || requestId !== requestIdRef.current) return;
        console.error('Error fetching lawyers:', error);
        setLoadError(error);
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    load();
    return () => controller.abort();
  }, [filters, currentPage, debouncedSearch, retryKey]);

  useEffect(() => {
    clientService.lawyers.getFilterOptions().then(setFilterOptions).catch((error) => {
      console.error('Error loading lawyer filter options:', error);
    });
  }, []);

  useEffect(() => {
    let active = true;
    const generation = ++favoriteGenerationRef.current;
    setFavoriteLawyers(new Set());
    setFavoritePending(new Set());
    setFavoritesReady(false);
    setFavoritesError(false);
    if (!authUserId) return () => { active = false; };
    clientService.favorites.getFavorites()
      .then((favorites) => {
        if (active && generation === favoriteGenerationRef.current) {
          setFavoriteLawyers(new Set(favorites.map((f) => f.id)));
          setFavoritesReady(true);
        }
      })
      .catch((error) => {
        if (!active || generation !== favoriteGenerationRef.current) return;
        console.error('Error loading favorites:', error);
        setFavoritesError(true);
        toast.error(t('lawyers.favLoadError'));
      });
    return () => { active = false; };
  }, [authUserId, favoritesRetryKey, t]);

  useEffect(() => {
    const handlePresence = ({ detail }) => {
      if (!detail?.userId || detail.role !== 'lawyer') return;
      const update = { ...detail, observedAt: detail.observedAt || new Date().toISOString() };
      const previous = presenceUpdatesRef.current.get(detail.userId);
      if (previous && Date.parse(previous.observedAt || 0) >= Date.parse(update.observedAt || 0)) return;
      presenceUpdatesRef.current.set(detail.userId, update);
      const wasOnline = previous?.online === true;
      const isOnline = detail.online === true;
      if (wasOnline !== isOnline) {
        setFacets((current) => current && ({
          ...current,
          online: Math.max(0, Number(current.online || 0) + (isOnline ? 1 : -1)),
        }));
      }
      setLawyers((current) => current.map((lawyer) => (
        lawyer.id === detail.userId
          ? { ...lawyer, online: detail.online === true, lastSeenAt: detail.lastSeenAt || null, presenceObservedAt: update.observedAt }
          : lawyer
      )));
    };
    window.addEventListener('maslaxat:presence', handlePresence);
    return () => {
      window.removeEventListener('maslaxat:presence', handlePresence);
    };
  }, []);

  useEffect(() => {
    let timer;
    let stopped = false;
    const poll = () => {
      if (document.visibilityState === 'visible') setRetryKey((value) => value + 1);
      if (!stopped) timer = setTimeout(poll, 25000 + Math.random() * 10000);
    };
    timer = setTimeout(poll, 25000 + Math.random() * 10000);
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  const handleFilterChange = (field, value) => {
    if (field === 'priceRange') setDraftPriceRange(value);
    setFilters((prev) => ({ ...prev, [field]: value }));
    setCurrentPage(1);
  };

  const handleClearFilters = () => {
    setFilters({
      specializations: [],
      minRating: 0,
      priceRange: [0, MAX_PRICE],
      experience: '',
      sortBy: 'recommended',
      onlineOnly: false,
      zoomAvailable: false,
      location: '',
      language: '',
      budget: '',
      status: '',
      availableNow: false,
    });
    setSearchQuery('');
    setDebouncedSearch('');
    setDraftPriceRange([0, MAX_PRICE]);
    setCurrentPage(1);
  };

  const handleBookConsultation = (lawyer, slot = null) => {
    setSlot(slot);
    setSelectedLawyer(lawyer);
    setBookingModalOpen(true);
  };

  const handleCloseBookingModal = () => {
    setBookingModalOpen(false);
    setSelectedLawyer(null);
  };

  const handleViewProfile = (lawyerId) => {
    navigate(`/lawyers/${lawyerId}`, { state: location.state });
  };

  const handleToggleFavorite = async (e, lawyerId) => {
    e.stopPropagation();
    if (favoritePending.has(lawyerId)) return;
    const generation = favoriteGenerationRef.current;
    const wasFavorite = favoriteLawyers.has(lawyerId);
    setFavoriteLawyers((prev) => {
      const next = new Set(prev);
      if (wasFavorite) next.delete(lawyerId); else next.add(lawyerId);
      return next;
    });
    setFavoritePending((prev) => new Set(prev).add(lawyerId));
    try {
      if (wasFavorite) {
        await clientService.favorites.removeFavorite(lawyerId);
        if (generation === favoriteGenerationRef.current) toast.success(t('lawyers.favRemoved'));
      } else {
        await clientService.favorites.addFavorite(lawyerId);
        if (generation === favoriteGenerationRef.current) toast.success(t('lawyers.favAdded'));
      }
    } catch (error) {
      if (generation !== favoriteGenerationRef.current) return;
      setFavoriteLawyers((prev) => {
        const next = new Set(prev);
        if (wasFavorite) next.add(lawyerId); else next.delete(lawyerId);
        return next;
      });
      toast.error(t('lawyers.favError'));
    } finally {
      if (generation === favoriteGenerationRef.current) {
        setFavoritePending((prev) => {
          const next = new Set(prev);
          next.delete(lawyerId);
          return next;
        });
      }
    }
  };

  const activeSpecs = specializations.filter((s) => s.active);
  // Выбранная специализация не должна прятаться за краем ряда: при выборе и при загрузке с уже выбранной — подвигаем ряд к ней.
  const specsRef = useRef(null);
  const pickedSpecs = (filters.specializations || []).join('|');
  useEffect(() => {
    const row = specsRef.current;
    const el = isMobile && pickedSpecs && row?.querySelector('[aria-pressed="true"]');
    if (el) row.scrollTo({ left: el.offsetLeft - row.offsetLeft - 16, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [isMobile, pickedSpecs, activeSpecs.length]);

  const toggleSpec = (name) => {
    const selected = filters.specializations || [];
    handleFilterChange('specializations', !name ? [] : selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name]);
  };
  // Специализации — ряд над списком (макет «Готовые подборы»): главный выбор виден сразу, без панели.
  // На телефоне — одна строка, которую листают (все специализации, без «Ещё N»): первый юрист остаётся на первом экране.
  const specRow = (
      <div ref={specsRef} className="lawyer-specs" role="group" aria-label={t('lawyers.specialization')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 18 }}>
      {[{ id: '', name: t('lawyers.all') }, ...activeSpecs].filter((sp, i) => isMobile || allSpecs || i <= 6 || (filters.specializations || []).includes(sp.name)).map((sp) => {
        // Мультивыбор: храним ИМЕНА (так хранит/фильтрует бэкенд). «Все» = пустой список.
        const selected = filters.specializations || [];
        const checked = sp.id ? selected.includes(sp.name) : selected.length === 0;
        return (
          <button
            key={sp.id || 'all'}
            type="button"
            onClick={() => toggleSpec(sp.id && sp.name)}
            style={{
              display: 'flex', alignItems: 'center', flexShrink: 0, whiteSpace: 'nowrap', padding: '0 16px', borderRadius: 'var(--radius)', cursor: 'pointer',
              fontSize: 14, color: checked ? 'var(--text)' : 'var(--text2)', fontWeight: checked ? 500 : 400,
              background: checked ? 'color-mix(in srgb, var(--accent) 13%, transparent)' : 'color-mix(in srgb, var(--surface) 70%, transparent)',
              border: `1px solid ${checked ? 'var(--accent)' : 'var(--sheet-brd, var(--border))'}`, boxShadow: 'inset 0 1px 2px rgba(0,0,0,.06)',
              transition: 'background 0.15s ease, color 0.15s ease',
              fontFamily: 'inherit', textAlign: 'left', minHeight: 44,
            }}
            aria-pressed={checked}
          >
            {specLabel(t, sp.name)}
          </button>
        );
      })}
      {!isMobile && activeSpecs.length > 6 && (
        <button type="button" className="thread-action" aria-expanded={allSpecs} onClick={() => setAllSpecs((v) => !v)} style={{ margin: 0 }}>
          {allSpecs ? t('lawyers.specsLess') : t('lawyers.specsMore').replace('{n}', activeSpecs.length - 6)}
        </button>
      )}
    </div>
  );

  /* ПОДБОР ПОД СЕБЯ.
              Сортировка отвечает только на «в каком порядке показать» — список
              при этом остаётся тем же. Здесь клиент сужает каталог до тех, кто
              ему подходит: по бюджету и по уровню юриста. Границы цен и критерии
              ступеней приходят с сервера и показаны прямо на кнопках, чтобы выбор
              не был вслепую. */
  // На телефоне блок живёт в панели «Все фильтры»: на первом экране остаются поиск, подборы и юристы.
  const pickBlock = (facets?.priceSegments?.length > 0 || facets?.statusSegments?.length > 0) && (
            <div style={{ marginBottom: 18 }}>
              <button type="button" className="thread-action" disabled={isMobile} aria-expanded={isMobile ? undefined : pickOpen || !!(filters.budget || filters.status)} onClick={() => setPickOpen((v) => !v)} style={{ marginBottom: 8, color: isMobile ? 'var(--text)' : undefined, cursor: isMobile ? 'default' : undefined }}>
                {t('lawyers.pickTitle')}: {t('lawyers.pickWhat')}{!isMobile && `\u00A0${pickOpen || filters.budget || filters.status ? '−' : '+'}`}
              </button>
              {(isMobile || pickOpen || filters.budget || filters.status) && (

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 18 }}>
                {[
                  {
                    field: 'budget',
                    label: t('lawyers.pickBudget'),
                    options: (facets.priceSegments || []).map((seg) => ({
                      v: seg.key,
                      count: seg.count,
                      title: t('lawyers.seg' + seg.key.charAt(0).toUpperCase() + seg.key.slice(1)),
                      hint: seg.key === 'economy'
                        ? t('lawyers.segEconomyHint').replace('{n}', Number(seg.to || 0).toLocaleString())
                        : seg.key === 'premium'
                          ? t('lawyers.segPremiumHint').replace('{n}', Number(seg.from || 0).toLocaleString())
                          : t('lawyers.segStandardHint')
                            .replace('{a}', Number(seg.from || 0).toLocaleString())
                            .replace('{b}', Number(seg.to || 0).toLocaleString()),
                    })),
                  },
                  {
                    field: 'status',
                    label: t('lawyers.pickStatus'),
                    options: (facets.statusSegments || []).map((seg) => {
                      const r = facets.statusRules || {};
                      const titleKey = { top: 'stTop', expert: 'stExpert', practitioner: 'stPractitioner' }[seg.key];
                      const hint = seg.key === 'top'
                        ? t('lawyers.stTopHint').replace('{r}', r.TOP_RATING ?? 4.8).replace('{n}', r.TOP_REVIEWS ?? 30)
                        : seg.key === 'expert'
                          ? t('lawyers.stExpertHint').replace('{y}', r.EXPERT_EXPERIENCE ?? 10).replace('{n}', r.EXPERT_REVIEWS ?? 20)
                          : t('lawyers.stPractitionerHint');
                      return { v: seg.key, count: seg.count, title: t('lawyers.' + titleKey), hint };
                    }),
                  },
                ].filter((group) => group.options.length > 0).map((group) => (
                  <div key={group.field}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 9 }}>{group.label}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                      {group.options.map((o) => {
                        const active = filters[group.field] === o.v;
                        // Пустой сегмент выбирать незачем — он гарантированно
                        // приведёт на экран «никого не найдено».
                        const empty = o.count === 0;
                        return (
                          <button
                            key={o.v}
                            disabled={empty}
                            aria-pressed={active}
                            onClick={() => handleFilterChange(group.field, active ? '' : o.v)}
                            style={{
                              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                              minHeight: 44, textAlign: 'left', width: '100%', padding: '10px 13px', borderRadius: 12,
                              cursor: empty ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                              border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                              background: active ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'transparent',
                              opacity: empty ? 0.45 : 1, transition: 'all .15s',
                            }}
                          >
                            <span style={{ minWidth: 0 }}>
                              <span style={{ display: 'block', fontSize: 13.5, fontWeight: active ? 600 : 500, color: 'var(--text)' }}>{o.title}</span>
                              <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text3)', marginTop: 2 }}>{o.hint}</span>
                            </span>
                            <span style={{
                              flexShrink: 0, fontSize: 11.5, fontWeight: 700, padding: '3px 8px', borderRadius: 999,
                              background: active ? 'var(--accent)' : 'var(--border)',
                              color: active ? 'var(--on-accent)' : 'var(--text3)',
                            }}>{o.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          );

  // ---- Filters panel: выезжает по кнопке «Все фильтры» (сбоку на большом экране, снизу на телефоне) ----
  const filtersPanel = (
    <div className="lawyer-filter-panel">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0, textTransform: 'none', color: 'var(--text)' }}>
          {t('lawyers.filters')}
        </div>
        <IconButton aria-label={t('lawyers.closeFilters')} onClick={() => setFilterDrawerOpen(false)}>
          <Close fontSize="small" sx={{ color: 'var(--text2)' }} />
        </IconButton>
      </div>

      {isMobile && pickBlock}

      {/* Min rating */}
      <div style={labelStyle}>{t('lawyers.minRating')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, marginBottom: 24 }}>
        <Rating
          value={filters.minRating}
          onChange={(e, value) => handleFilterChange('minRating', value || 0)}
          getLabelText={(value) => t('lawyers.ratingFilterAria').replace('{rating}', value)}
          precision={1}
          sx={{
            minHeight: 44,
            '& .MuiRating-label': { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' },
            '& .MuiRating-iconFilled': { color: 'var(--accent)' },
            '& .MuiRating-iconEmpty': { color: 'var(--border-strong)' },
          }}
        />
        <span style={{ fontSize: 13, color: 'var(--text3)' }}>
          {filters.minRating ? `${filters.minRating} ★` : t('lawyers.any')}
        </span>
      </div>

      {/* Price range — денежный стиль с пузырями значений */}
      <div style={labelStyle}>{t('lawyers.priceSum')}</div>
      <div style={{ padding: '42px 8px 0' }}>
        <Slider
          value={draftPriceRange}
          onChange={(e, value) => setDraftPriceRange(value)}
          onChangeCommitted={(e, value) => handleFilterChange('priceRange', value)}
          valueLabelDisplay="auto"
          valueLabelFormat={(v) => `${v.toLocaleString()} ${t('lawyers.sum')}`}
          min={0}
          max={MAX_PRICE}
          step={50000}
          sx={{
            height: 6,
            color: 'var(--accent)',
            '& .MuiSlider-rail': { background: 'var(--border-strong)', opacity: 0.6, height: 6, borderRadius: 6 },
            '& .MuiSlider-track': {
              border: 'none', height: 6, borderRadius: 6,
              background: 'linear-gradient(90deg, var(--accent), var(--accent))',
              transition: 'all 0.25s cubic-bezier(.4,0,.2,1)',
            },
            '& .MuiSlider-thumb': {
              width: 20, height: 20,
              background: 'radial-gradient(circle at 35% 30%, #F3E2CA, var(--accent))',
              border: '3px solid var(--surface)',
              boxShadow: '0 2px 8px rgba(139,115,85,0.28)',
              transition: 'box-shadow 0.25s ease',
              '&:hover, &.Mui-focusVisible': { boxShadow: '0 0 0 9px rgba(184,149,110,0.12), 0 2px 8px rgba(139,115,85,0.28)' },
              '&:active': { boxShadow: '0 0 0 13px rgba(184,149,110,0.14), 0 2px 8px rgba(139,115,85,0.28)' },
              '&:before': { boxShadow: 'none' },
            },
            '& .MuiSlider-valueLabel': {
              background: 'var(--accent)',
              color: 'var(--on-accent)', fontSize: 12, fontWeight: 600,
              borderRadius: '10px', padding: '3px 10px', top: -2,
              boxShadow: '0 4px 12px rgba(184,149,110,0.24)', whiteSpace: 'nowrap',
              transition: 'transform 0.2s cubic-bezier(.4,0,.2,1)',
              '&:before': { backgroundColor: 'var(--accent)' },
            },
          }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text3)', letterSpacing: 0, marginTop: 4, marginBottom: 24 }}>
          <span>0 {t('lawyers.sum')}</span>
          <span>{MAX_PRICE.toLocaleString()} {t('lawyers.sum')}</span>
      </div>

      {/* Experience — пилюли */}
      <div style={labelStyle}>{t('lawyers.experience')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
        {[
          { v: '', label: t('lawyers.any') },
          { v: '0-5', label: `0–5 ${t('lawyers.years')}` },
          { v: '5-10', label: `5–10 ${t('lawyers.years')}` },
          { v: '10-15', label: `10–15 ${t('lawyers.years')}` },
          { v: '15+', label: `15+ ${t('lawyers.years')}` },
        ].map((o) => {
          const active = filters.experience === o.v;
          return (
            <button
              key={o.v || 'any'}
              onClick={() => handleFilterChange('experience', o.v)}
              onMouseEnter={(e) => { if (!active) { e.currentTarget.style.borderColor = 'var(--accent)'; e.currentTarget.style.color = 'var(--text)'; } }}
              onMouseLeave={(e) => { if (!active) { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text2)'; } }}
              style={{
                minHeight: 44, fontSize: 13, padding: '9px 14px', borderRadius: 22, cursor: 'pointer', fontFamily: 'inherit',
                border: `1px solid ${active ? 'transparent' : 'var(--border)'}`,
                background: active ? 'linear-gradient(135deg, var(--accent), var(--accent-dark))' : 'transparent',
                color: active ? 'var(--on-accent)' : 'var(--text2)',
                boxShadow: active ? '0 4px 12px rgba(184,149,110,0.3)' : 'none',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              }}
            >
              {o.label}
            </button>
          );
        })}
      </div>

      {/* Город */}
      {filterOptions.locations.length > 0 && (
        <>
          <label htmlFor="lawyer-location-filter" style={{ ...labelStyle, display: 'block' }}>{t('lawyers.city')}</label>
          <select
            id="lawyer-location-filter"
            value={filters.location}
            onChange={(e) => handleFilterChange('location', e.target.value)}
            style={selectFilterStyle}
          >
            <option value="">{t('lawyers.allCities')}</option>
            {filterOptions.locations.map((loc) => <option key={loc} value={loc}>{loc}</option>)}
          </select>
        </>
      )}

      {/* Язык */}
      {filterOptions.languages.length > 0 && (
        <>
          <label htmlFor="lawyer-language-filter" style={{ ...labelStyle, display: 'block' }}>{t('lawyers.language')}</label>
          <select
            id="lawyer-language-filter"
            value={filters.language}
            onChange={(e) => handleFilterChange('language', e.target.value)}
            style={selectFilterStyle}
          >
            <option value="">{t('lawyers.allLanguages')}</option>
            {filterOptions.languages.map((l) => <option key={l} value={l}>{t('lawyerProfile.langNames')[l] || l}</option>)}
          </select>
        </>
      )}

      {/* Только онлайн */}
      <button
        type="button"
        role="switch"
        aria-checked={filters.onlineOnly}
        onClick={() => handleFilterChange('onlineOnly', !filters.onlineOnly)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          minHeight: 44, padding: '11px 14px', marginBottom: 24, borderRadius: 'var(--radius)', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 13.5, color: 'var(--text)',
          border: `1px solid ${filters.onlineOnly ? 'var(--accent)' : 'var(--border)'}`,
          background: filters.onlineOnly ? 'rgba(90,160,106,0.08)' : 'transparent',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#5AA06A' }} />
          {t('lawyers.onlineOnly')}
        </span>
        <span style={{
          width: 38, height: 21, borderRadius: 12, position: 'relative', flexShrink: 0,
          background: filters.onlineOnly ? 'var(--accent)' : 'var(--border)', transition: 'background .2s',
        }}>
          <span style={{
            position: 'absolute', top: 2, left: filters.onlineOnly ? 19 : 2, width: 17, height: 17,
            borderRadius: '50%', background: '#FFF', transition: 'left .2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
          }} />
        </span>
      </button>

      <button
        type="button"
        aria-pressed={filters.zoomAvailable}
        onClick={() => handleFilterChange('zoomAvailable', !filters.zoomAvailable)}
        style={{ width: '100%', minHeight: 44, padding: '11px 14px', marginBottom: 24, borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13.5, color: 'var(--text)', border: `1px solid ${filters.zoomAvailable ? 'var(--accent)' : 'var(--border)'}`, background: filters.zoomAvailable ? 'rgba(10,102,194,0.08)' : 'transparent' }}
      >
        {t('lawyers.zoomAvailable')}
      </button>

      <button
        type="button"
        onClick={() => { handleClearFilters(); if (isMobile) setFilterDrawerOpen(false); }}
        style={{
          width: '100%', minHeight: 44, marginTop: 6, padding: '11px 16px', background: 'transparent',
          border: '1px solid var(--border)', borderRadius: 'var(--radius)', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 12, fontWeight: 500, letterSpacing: 0,
          textTransform: 'none', color: 'var(--text2)',
        }}
      >
        {t('lawyers.resetFilters')}
      </button>
    </div>
  );

  // ---- Lawyer card ----
  const renderCard = (lawyer, index) => {
    const isFav = favoriteLawyers.has(lawyer.id);
    const reviews = lawyer.reviewsCount ?? 0;
    const tags = lawyer.specializations || [];
    const languages = lawyer.languages || [];
    const verifiedDocumentTypes = Array.isArray(lawyer.verifiedDocumentTypes) ? lawyer.verifiedDocumentTypes : [];
    const verifiedDocumentsText = verifiedDocumentTypes.map((type) => t(`lawyers.doc_${type}`)).join(', ');
    const responseHours = lawyer.medianResponseMinutes ? Math.max(1, Math.ceil(lawyer.medianResponseMinutes / 60)) : null;
    const grad = AV_BG[index % AV_BG.length];
    const rating = Number(lawyer.rating) || 0;

    // Форматы консультации в понятных клиенту словах: 'webrtc' и 'audio' ему
    // ничего не говорят, а «Видео» и «Аудио» — говорят.
    const FORMAT_LABEL = {
      webrtc: { key: 'webrtc', label: t('lawyers.fmtVideo'), icon: <VideocamRounded sx={{ fontSize: 13 }} /> },
      video: { key: 'video', label: t('lawyers.fmtVideo'), icon: <VideocamRounded sx={{ fontSize: 13 }} /> },
      audio: { key: 'audio', label: t('lawyers.fmtAudio'), icon: <CallRounded sx={{ fontSize: 13 }} /> },
      chat: { key: 'chat', label: t('lawyers.fmtChat'), icon: <ForumRounded sx={{ fontSize: 13 }} /> },
    };
    const seenFormats = new Set();
    const formats = (lawyer.consultationFormats || [])
      .map((f) => FORMAT_LABEL[f])
      .filter((f) => f && !seenFormats.has(f.label) && seenFormats.add(f.label));
    if (lawyer.zoomAvailable) {
      formats.push({ key: 'zoom', label: t('lawyers.fmtZoom'), icon: <VideocamRounded sx={{ fontSize: 13 }} /> });
    }

    // Минимальная длительность — то, к чему привязана цена «от».
    const durations = (lawyer.consultationDurations || []).map(Number).filter((n) => n > 0);
    const baseDuration = durations.length ? Math.min(...durations) : null;

    // Часы приёма из расписания. Пустое расписание — не повод молчать: клиенту
    // честнее сказать, что время согласуют при записи, чем не сказать ничего.
    const days = Object.values(lawyer.schedule || {}).filter((d) => d && d.enabled && d.from && d.to);
    const hoursText = days.length
      ? `${t('lawyers.hoursLabel')} ${days[0].from}–${days[0].to}`
      : t('lawyers.hoursNotSet');

    const avatar = (
  <button
        type="button"
        aria-label={t('lawyers.openProfileAria').replace('{name}', lawyer.name)}
        onClick={() => handleViewProfile(lawyer.id)}
        style={{
          width: 60, height: 60, borderRadius: 16, flexShrink: 0, cursor: 'pointer', position: 'relative', border: 0, padding: 0,
          background: grad,
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: 19, fontWeight: 600,
          boxShadow: '0 6px 16px rgba(26,26,26,0.14)',
        }}
      >
        {initialsOf(lawyer.name)}
        {lawyer.avatar && !failedAvatars.has(lawyer.id) && (
          <img
            src={lawyer.avatar}
            alt=""
            loading="lazy"
            decoding="async"
            data-testid={`lawyer-avatar-${lawyer.id}`}
            onError={() => setFailedAvatars((prev) => new Set(prev).add(lawyer.id))}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: 16, objectFit: 'cover' }}
          />
        )}
        {lawyer.verificationStatus === 'approved' && (
          <span style={{
            position: 'absolute', bottom: -2, right: -2, width: 19, height: 19, borderRadius: '50%',
            background: '#5AA06A', border: '3px solid var(--surface)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', color: '#FFFFFF',
          }}>
            <CheckRounded sx={{ fontSize: 10 }} />
          </span>
        )}
      </button>
    );
    if (isPhone) {
      return <LawyerRow key={lawyer.id} lawyer={lawyer} avatar={avatar} formats={formats} minutes={baseDuration} fav={isFav} canFav={favoritesReady && !favoritePending.has(lawyer.id)} onFav={handleToggleFavorite} onOpen={handleViewProfile} onBook={handleBookConsultation} />;
    }

    return (
      <div
        key={lawyer.id}
        className="lawyer-card"
        style={{
          ...glassCard,
          padding: 20,
          position: 'relative',
          display: 'flex',
          gap: 16,
          alignItems: 'flex-start',
          transition: 'all .25s cubic-bezier(.4,0,.2,1)',
          animation: `cardRise 0.4s ease ${index * 0.05}s both`,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-4px)';
          e.currentTarget.style.boxShadow = '0 16px 34px rgba(26,26,26,0.13)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)';
          e.currentTarget.style.boxShadow = 'var(--card-shadow)';
        }}
      >
        {/* favorite */}
        <button
          type="button"
          onClick={(e) => handleToggleFavorite(e, lawyer.id)}
          disabled={!favoritesReady || favoritePending.has(lawyer.id)}
          aria-pressed={isFav}
          aria-label={!favoritesReady ? t('lawyers.favoritesUnavailable') : (isFav ? t('lawyers.removeFavoriteAria').replace('{name}', lawyer.name) : t('lawyers.addFavoriteAria').replace('{name}', lawyer.name))}
          style={{ position: 'absolute', top: 7, right: 7, width: 44, height: 44, background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, color: isFav ? 'var(--accent)' : 'var(--text3)' }}
        >
          {isFav ? <FavoriteRounded sx={{ fontSize: 21 }} /> : <FavoriteBorderOutlined sx={{ fontSize: 21 }} />}
        </button>

        {avatar}

        {/* body */}
        <div className="lawyer-row-body" style={{ flex: 1, minWidth: 0 }}>
          {/* name + online */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 5, paddingRight: 52 }}>
            <button
              type="button"
              onClick={() => handleViewProfile(lawyer.id)}
              style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 16, fontWeight: 600, color: 'var(--text)', cursor: 'pointer', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', border: 0, padding: 0, background: 'transparent', fontFamily: 'inherit', textAlign: 'left' }}
            >
              {lawyer.name}
            </button>
            {lawyer.online === true && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0, fontSize: 11.5, color: '#5AA06A', fontWeight: 500 }}>
                <span className="online-dot" style={{ width: 7, height: 7, borderRadius: '50%', background: '#5AA06A' }} />
                {t('lawyers.onlineNow')}
              </span>
            )}
            {/* Ступень юриста — тем же правилом, что и фильтр «По статусу»:
                выбрал «Топ-юристы» — на карточках должен стоять «Топ». */}
            {lawyer.status && lawyer.status !== 'practitioner' && (
              <span style={{
                flexShrink: 0, fontSize: 10.5, fontWeight: 700, letterSpacing: 0,
                textTransform: 'none', padding: '3px 8px', borderRadius: 999,
                border: `1px solid ${lawyer.status === 'top' ? 'var(--accent)' : 'var(--border-strong)'}`,
                background: lawyer.status === 'top' ? 'linear-gradient(135deg,var(--accent),var(--accent-dark))' : 'transparent',
                color: lawyer.status === 'top' ? '#fff' : 'var(--text3)',
              }}>
                {lawyer.status === 'top' ? t('lawyers.badgeTop') : t('lawyers.badgeExpert')}
              </span>
            )}
          </div>
          {lawyer.professionalTitle && <div style={{ fontSize: 13, color: 'var(--text2)', margin: '-4px 0 9px' }}>{lawyer.professionalTitle}</div>}
          {verifiedDocumentTypes.length > 0 && (
            <Tooltip title={t('lawyers.verifiedDocumentsHint')} arrow>
              <div tabIndex={0} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 9, color: '#4F815B', fontSize: 12, fontWeight: 600 }}>
                <CheckRounded sx={{ fontSize: 16 }} /> {t('lawyers.verifiedDocuments').replace('{documents}', verifiedDocumentsText)}
              </div>
            </Tooltip>
          )}
          {responseHours && <div style={{ marginBottom: 9, color: 'var(--text2)', fontSize: 12 }}>{t('lawyers.responseTime').replace('{hours}', responseHours)}</div>}

          {/* rating + meta */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 12, fontSize: 12.5, color: 'var(--text3)' }}>
            {rating > 0 ? (
              <>
                <Rating
                  value={rating}
                  precision={0.5}
                  readOnly
                  size="small"
                  aria-label={t('lawyers.ratingAria').replace('{rating}', rating.toFixed(1))}
                  sx={{ '& .MuiRating-iconFilled': { color: '#C9A36E' }, '& .MuiRating-iconEmpty': { color: 'var(--border)' } }}
                />
                <strong style={{ color: 'var(--text)', fontWeight: 600 }}>{rating.toFixed(1)}</strong>
              </>
            ) : (
              /* «Нет оценок · Отзывы: 0 · Решено дел: 0» — три нуля подряд у всех
                 карточек одинаково: выбирать не по чему, и платформа выглядит
                 мёртвой. У новой платформы истории и не может быть — говорим об
                 этом прямо, а нули с нулевым значением не печатаем вовсе. */
              <strong style={{ color: 'var(--text3)', fontWeight: 500 }}>{t('lawyers.newOnPlatform')}</strong>
            )}
            <span>
              {reviews > 0 && <>· {t('lawyers.reviewsLabel')}: {reviews} </>}
              · {t('lawyers.experienceYearsLabel')}: {lawyer.experience || 0}
              {lawyer.completedConsultations > 0 && <> · {t('lawyers.solved')}: {lawyer.completedConsultations}</>}
              {lawyer.region && <> · {lawyer.region}</>}
            </span>
          </div>
          {(lawyer.primaryEducation || languages.length > 0) && (
            <div style={{ fontSize: 11.5, color: 'var(--text3)', marginBottom: 10, lineHeight: 1.5 }}>
              {lawyer.primaryEducation && <span>{lawyer.primaryEducation.university || lawyer.primaryEducation.title}{lawyer.primaryEducation.degree ? ` · ${lawyer.primaryEducation.degree}` : ''}</span>}
              {lawyer.primaryEducation && languages.length > 0 && <span> · </span>}
              {languages.length > 0 && <span>{languages.map((code) => t('lawyerProfile.langNames')[code] || code).join(', ')}</span>}
            </div>
          )}

          {/* specializations */}
          {tags.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
              {tags.slice(0, 3).map((tg, ti) => (
                <span
                  key={ti}
                  style={ti === 0
                    ? { background: 'rgba(184,149,110,0.14)', color: 'var(--accent-dark)', fontSize: 11.5, padding: '4px 11px', borderRadius: 20 }
                    : { border: '1px solid var(--border-strong)', color: 'var(--text2)', fontSize: 11.5, padding: '4px 11px', borderRadius: 20 }}
                >
                  {tg}
                </span>
              ))}
              {tags.length > 3 && (
                <span style={{ color: 'var(--text3)', fontSize: 11.5, padding: '4px 6px' }}>+{tags.length - 3}</span>
              )}
            </div>
          )}

          {/* КАК ПРОЙДЁТ КОНСУЛЬТАЦИЯ.
              Форматы и длительности лежат в профиле, но на карточке их не было:
              клиент видел цену и не понимал, что за неё получит — видеозвонок,
              переписку или час в офисе. Это первый вопрос перед оплатой. */}
          {(formats.length > 0 || hoursText) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12, fontSize: 11.5, color: 'var(--text3)' }}>
              {formats.map((f) => (
                <span
                  key={f.key}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    border: '1px solid var(--border)', borderRadius: 8, padding: '4px 9px', color: 'var(--text2)',
                  }}
                >
                  {f.icon}{f.label}
                </span>
              ))}
              {hoursText && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <AccessTimeRounded sx={{ fontSize: 13 }} />{hoursText}
                </span>
              )}
            </div>
          )}

          {/* footer: price + CTA */}
          <div className="lawyer-card-footer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12, color: 'var(--text3)' }}>
              {t('lawyers.from')} <strong style={{ fontSize: 17, color: 'var(--text)', fontWeight: 600 }}>{/* в профиле цена за час, а показываем за самую короткую встречу */ Math.round(((lawyer.priceFrom || 0) * (baseDuration || 60)) / 60).toLocaleString()}</strong> {t('lawyers.sum')}
              {/* Цена без единицы измерения не отвечает на «за что?» —
                  показываем минимальную длительность из профиля. */}
              {baseDuration && (
                <span style={{ display: 'block', fontSize: 11, color: 'var(--text3)' }}>
                  {t('lawyers.perMin').replace('{n}', baseDuration)}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => handleViewProfile(lawyer.id)} style={{ minHeight: 44, padding: '10px 14px', borderRadius: 11, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text)', cursor: 'pointer' }}>{t('lawyers.viewProfile')}</button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleBookConsultation(lawyer); }}
              disabled={!lawyer.isAvailable}
              style={{
                flexShrink: 0,
                background: lawyer.isAvailable ? 'linear-gradient(135deg, var(--accent), var(--accent-dark))' : 'var(--border-strong)',
                color: 'var(--on-accent)', border: 'none', fontSize: 12.5, fontWeight: 600,
                minHeight: 44, padding: '10px 20px', borderRadius: 11, cursor: lawyer.isAvailable ? 'pointer' : 'not-allowed', fontFamily: 'inherit', whiteSpace: 'nowrap',
                boxShadow: '0 4px 12px rgba(184,149,110,0.3)', transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              }}
              onMouseEnter={(e) => { if (lawyer.isAvailable) { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 16px rgba(184,149,110,0.42)'; } }}
              onMouseLeave={(e) => { if (lawyer.isAvailable) { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 4px 12px rgba(184,149,110,0.3)'; } }}
            >
              {lawyer.isAvailable ? t('lawyers.bookConsultation') : t('lawyers.unavailable')}
            </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Список отдаёт сервер уже отфильтрованным (в т.ч. по «только онлайн») —
  // повторная фильтрация на клиенте лишь ломала бы счётчик и пагинацию.
  const visibleLawyers = filters.onlineOnly ? lawyers.filter((lawyer) => lawyer.online) : lawyers;
  const foundNow = totalFound - (lawyers.length - visibleLawyers.length); // ушёл из сети — убираем и из счёта

  // Порог «недорого» — из фасетов сервера; без них чип неактивен.
  const budgetMax = facets?.budget?.maxPrice ?? null;

  // Активные фильтры одним списком: каждый можно снять по отдельности.
  const activeChips = (() => {
    const chips = [];
    const fmt = (k, v) => t('lawyers.' + k).replace('{n}', v);
    (filters.specializations || []).forEach((sp) => chips.push({
      key: `spec:${sp}`,
      label: fmt('fltSpec', sp),
      clear: () => handleFilterChange('specializations', filters.specializations.filter((x) => x !== sp)),
    }));
    if (debouncedSearch) chips.push({
      key: 'search', label: fmt('fltSearch', debouncedSearch), clear: () => { setSearchQuery(''); setDebouncedSearch(''); },
    });
    if (filters.onlineOnly) chips.push({
      key: 'online', label: t('lawyers.fltOnline'), clear: () => handleFilterChange('onlineOnly', false),
    });
    if (filters.availableNow) chips.push({
      key: 'availableNow', label: t('lawyers.presetOnline'), clear: () => handleFilterChange('availableNow', false),
    });
    if (filters.zoomAvailable) chips.push({
      key: 'zoom', label: t('lawyers.zoomAvailable'), clear: () => handleFilterChange('zoomAvailable', false),
    });
    if (filters.minRating > 0) chips.push({
      key: 'rating', label: fmt('fltRating', filters.minRating), clear: () => handleFilterChange('minRating', 0),
    });
    if (filters.experience) chips.push({
      key: 'exp', label: fmt('fltExperience', filters.experience), clear: () => handleFilterChange('experience', ''),
    });
    if (filters.budget) chips.push({
      key: 'budget',
      label: t('lawyers.seg' + filters.budget.charAt(0).toUpperCase() + filters.budget.slice(1)),
      clear: () => handleFilterChange('budget', ''),
    });
    if (filters.status) chips.push({
      key: 'status',
      label: t('lawyers.' + { top: 'stTop', expert: 'stExpert', practitioner: 'stPractitioner' }[filters.status]),
      clear: () => handleFilterChange('status', ''),
    });
    if (filters.priceRange[0] > 0) chips.push({
      key: 'priceFrom',
      label: fmt('fltPriceFrom', filters.priceRange[0].toLocaleString()),
      clear: () => handleFilterChange('priceRange', [0, filters.priceRange[1]]),
    });
    if (filters.priceRange[1] < MAX_PRICE) chips.push({
      key: 'priceTo',
      label: fmt('fltPrice', filters.priceRange[1].toLocaleString()),
      clear: () => handleFilterChange('priceRange', [filters.priceRange[0], MAX_PRICE]),
    });
    if (filters.location) chips.push({
      key: 'loc', label: fmt('fltLocation', filters.location), clear: () => handleFilterChange('location', ''),
    });
    if (filters.language) chips.push({
      key: 'lang', label: fmt('fltLanguage', filters.language), clear: () => handleFilterChange('language', ''),
    });
    return chips;
  })();

  /* Быстрые фильтры.
  Раньше три из четырёх были ярлыками СОРТИРОВКИ: перезаписывали друг
  друга, не выключались и дублировали выпадающий список, а «Высокий
  рейтинг» горел всегда. Теперь сортировка по умолчанию — рекомендуемая,
  а это
  настоящие независимые фильтры: комбинируются, снимаются повторным
  нажатием, показывают, сколько юристов под них попадает, и гаснут,
  если таких нет. Пороги приходят с сервера (фасеты) — «недорого»
  считается от реальных цен каталога, а не от константы. */
  const presets = [
    {
      // «Доступен сейчас» = принимает записи И идёт его рабочее время
      // (или он реально в сети). Раньше чип смотрел только на живое
      // socket-соединение и был вечным нулём: юрист, не держащий
      // вкладку открытой, всё равно принимает записи.
      k: 'presetOnline', chip: 'availableNow',
      active: filters.availableNow,
      count: facets?.availableNow,
      hint: t('lawyers.presetOnlineHint'),
      emptyHint: t('lawyers.presetNoneNow'),
      apply: () => handleFilterChange('availableNow', !filters.availableNow),
    },
    // Пока оценок нет ни у кого, фильтр по рейтингу не может выбрать
    // никого — вместо мёртвого чипа показываем рабочий: язык
    // консультации. Как только появятся первые оценки, чип
    // «Высокий рейтинг» вернётся сам.
    facets?.hasRatings === false
      ? {
        k: 'presetEnglish', chip: 'lang',
        active: filters.language === ENGLISH,
        count: facets?.english?.count,
        hint: t('lawyers.presetEnglishHint'),
        apply: () => handleFilterChange('language', filters.language === ENGLISH ? '' : ENGLISH),
      }
      : {
        k: 'presetTop', chip: 'rating',
        active: filters.minRating === HIGH_RATING_FROM,
        count: facets?.highRating?.count,
        hint: t('lawyers.presetTopHint').replace('{n}', facets?.highRating?.from ?? HIGH_RATING_FROM),
        emptyHint: t('lawyers.presetNoRatings'),
        apply: () => handleFilterChange('minRating', filters.minRating === HIGH_RATING_FROM ? 0 : HIGH_RATING_FROM),
      },
    {
      k: 'presetCheap', chip: 'priceTo',
      active: budgetMax != null && filters.priceRange[1] === budgetMax,
      count: facets?.budget?.count,
      disabled: budgetMax == null,
      hint: budgetMax != null ? t('lawyers.presetCheapHint').replace('{n}', budgetMax.toLocaleString()) : '',
      apply: () => handleFilterChange(
        'priceRange',
        filters.priceRange[1] === budgetMax ? [filters.priceRange[0], MAX_PRICE] : [filters.priceRange[0], budgetMax],
      ),
    },
    {
      k: 'presetExperienced', chip: 'exp',
      active: filters.experience === EXPERIENCED_PRESET,
      count: facets?.experienced?.count,
      hint: t('lawyers.presetExperiencedHint').replace('{n}', facets?.experienced?.from ?? 10),
      apply: () => handleFilterChange('experience', filters.experience === EXPERIENCED_PRESET ? '' : EXPERIENCED_PRESET),
    },
  ];
  // «Рекомендуем» — каталог без подборов: одно нажатие возвращает полный список
  const none = !presets.some((p) => p.active);
  const showAll = () => presets.filter((p) => p.active).forEach((p) => p.apply());

  // Телефон: вместо четырёх рядов кнопок — одна строка слов «тема · кто · порядок». Слово нажимают и выбирают в листе снизу; поиск и фильтры — в нижнем поле.
  const brief = (names, all) => (names.length ? names[0] + (names.length > 1 ? ` +${names.length - 1}` : '') : all);
  const words = [
    ['spec', t('lawyers.specialization'), brief((filters.specializations || []).map((n) => specLabel(t, n)), t('lawyers.anyTopic'))],
    ['who', t('lawyers.whoToShow'), brief(presets.filter((p) => p.active).map((p) => t('lawyers.' + p.k)), t('lawyers.all'))],
    ['sort', t('lawyers.sortLabel'), t('lawyers.' + (SORT_OPTS.find((o) => o.v === filters.sortBy) || SORT_OPTS[0]).k)],
  ];
  const choices = {
    spec: [{ label: t('lawyers.anyTopic'), on: !pickedSpecs, onClick: () => toggleSpec() }, ...activeSpecs.map((sp) => ({ label: specLabel(t, sp.name), on: (filters.specializations || []).includes(sp.name), onClick: () => toggleSpec(sp.name) }))],
    who: [{ label: t('lawyers.presetAll'), on: none, onClick: showAll }, ...presets.filter((p) => !p.disabled && p.count !== 0).map((p) => ({ label: t('lawyers.' + p.k), count: p.count, on: p.active, onClick: p.apply }))],
    sort: SORT_OPTS.map((o) => ({ label: t('lawyers.' + o.k), on: filters.sortBy === o.v, onClick: () => handleFilterChange('sortBy', o.v) })),
  };
  // то, что уже сказано словами строки и нижним полем, ярлыками не повторяем
  const said = (key) => key.startsWith('spec:') || key === 'search' || presets.some((p) => p.active && p.chip === key);
  const chips = isPhone ? activeChips.filter((c) => !said(c.key)) : activeChips;

  const filtersButton = (
    <button type="button" className="console-btn" aria-label={t('lawyers.openFilters')} onClick={() => setFilterDrawerOpen(true)} style={{ flexShrink: 0, marginBottom: isMobile ? 0 : 6 }}>
      <TuneOutlined sx={{ fontSize: 18 }} /> {t('lawyers.allFilters')}{activeChips.length > 0 && ` · ${activeChips.length}`}
    </button>
  );

  return (
    <GlassShell active="/lawyers" title={t('lawyers.title')} subtitle={t('lawyers.subtitle')}
      dock={{ value: searchQuery, onChange: setSearchQuery, icon: 'settings', addLabel: t('lawyers.openFilters'), onAdd: () => setFilterDrawerOpen(true) }}>
      <PhoneSheet open={Boolean(pick)} onClose={() => setPick(null)} label={words.find(([key]) => key === pick)?.[1]} rows={choices[pick]} />
      {/* Mobile filter drawer */}
      <Drawer
        anchor={isMobile ? 'bottom' : 'right'}
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        PaperProps={{
          sx: {
            borderRadius: isMobile ? '16px 16px 0 0' : '24px 0 0 24px',
            maxHeight: isMobile ? 'min(88dvh, 760px)' : 'none',
            width: isMobile ? '100%' : 400,
            boxSizing: 'border-box',
            overflow: 'hidden',
            background: 'var(--surface)',
            padding: 0,
          },
        }}
      >
        <div style={{ overflowY: 'auto', padding: 20, minHeight: 0 }}>{filtersPanel}</div>
        <div style={{ position: 'sticky', bottom: 0, display: 'flex', gap: 10, padding: '12px max(16px,env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))', borderTop: '1px solid var(--border)', background: 'var(--surface)' }}>
          <button type="button" onClick={() => setFilterDrawerOpen(false)} style={{ flex: 1, minHeight: 44, border: '1px solid var(--border)', borderRadius: 10, background: 'transparent', color: 'var(--text)' }}>{t('lawyers.closeFilters')}</button>
          <button type="button" onClick={() => setFilterDrawerOpen(false)} style={{ flex: 2, minHeight: 44, border: 0, borderRadius: 10, background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600 }}>{t('lawyers.showResults')}</button>
        </div>
      </Drawer>

      {/* ─── Объявление: первая консультация бесплатно ─── */}
      {firstFree && (
        <div
          style={{
            maxWidth: 1280,
            margin: '0 auto 20px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '16px 20px',
            borderRadius: 'var(--radius)',
            background: 'linear-gradient(135deg, rgba(184,149,110,0.16), rgba(184,149,110,0.05))',
            border: '1px solid var(--accent)',
          }}
        >
          <div
            style={{
              width: 44, height: 44, flexShrink: 0, borderRadius: '50%',
              background: 'color-mix(in srgb, var(--accent) 16%, transparent)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <CardGiftcardOutlined sx={{ fontSize: 24, color: 'var(--accent-dark)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--accent-dark)', marginBottom: 2 }}>
              {t('lawyers.promoTitle')}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text2)' }}>
              {t('lawyers.promoSub')}
            </div>
          </div>
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)', // 0 — иначе лента вкладок распирает страницу на телефоне
          gap: 24,
          maxWidth: 1280,
          margin: '0 auto',
        }}
      >
        {/* Content column */}
        <div>
          {isPhone && (
            <div className="law-words">
              {words.map(([key, label, value]) => <button key={key} type="button" aria-haspopup="dialog" aria-label={`${label}: ${value}`} onClick={() => setPick(key)}><span>{value}</span><Icon name="chevron" size={15} /></button>)}
            </div>
          )}
          {/* search + sort row */}
          {!isPhone && <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22, flexWrap: 'wrap' }}>
            <TextField
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('lawyers.searchPlaceholder')}
              size="small"
              sx={{
                flex: 1,
                minWidth: 220,
                '& .MuiOutlinedInput-root': {
                  minHeight: 44,
                  background: 'var(--card-glass)',
                  backdropFilter: 'blur(24px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(24px) saturate(180%)',
                  borderRadius: 'var(--radius)',
                  fontFamily: 'inherit',
                  color: 'var(--text)',
                  '& fieldset': { borderColor: 'var(--card-brd)' },
                  '&:hover fieldset': { borderColor: 'var(--accent)' },
                  '&.Mui-focused fieldset': { borderColor: 'var(--accent)', borderWidth: 1 },
                },
                '& input::placeholder': { color: 'var(--text3)', opacity: 1 },
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlined sx={{ color: 'var(--text3)', fontSize: 20 }} />
                  </InputAdornment>
                ),
                endAdornment: searchQuery && (
                  <InputAdornment position="end">
                    <IconButton aria-label={t('lawyers.clearSearch')} onClick={() => { setSearchQuery(''); setDebouncedSearch(''); setCurrentPage(1); }}>
                      <Close sx={{ color: 'var(--text3)', fontSize: 18 }} />
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />


            {isMobile && filtersButton}
            <FormControl size="small" sx={{ minWidth: isMobile ? 0 : 200, flex: isMobile ? 1 : undefined }}>
              <Select
                inputProps={{ 'aria-label': t('lawyers.sortLabel') }}
                value={filters.sortBy}
                onChange={(e) => handleFilterChange('sortBy', e.target.value)}
                sx={glassSelectSx}
                renderValue={(val) => {
                  const o = SORT_OPTS.find((x) => x.v === val) || SORT_OPTS[0];
                  return (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span style={{ color: 'var(--accent)', display: 'flex' }}>{o.icon}</span>
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{!isMobile && <span style={{ color: 'var(--text3)' }}>{t('lawyers.sortShort')}: </span>}{t('lawyers.' + o.k)}</span>
                    </span>
                  );
                }}
                MenuProps={{
                  PaperProps: {
                    sx: {
                      mt: 1, borderRadius: '14px', border: '1px solid var(--card-brd)', background: 'var(--surface)',
                      boxShadow: '0 12px 34px rgba(60,45,30,0.16)', p: 0.75,
                      '& .MuiList-root': { p: 0 },
                    },
                  },
                }}
              >
                {SORT_OPTS.map((o) => {
                  const active = filters.sortBy === o.v;
                  return (
                    <MenuItem
                      key={o.v}
                      value={o.v}
                      disableRipple
                      sx={{
                        borderRadius: '10px', px: 1.25, py: 1.1, gap: 1.25, fontSize: 14,
                        color: active ? 'var(--text)' : 'var(--text2)', fontWeight: active ? 500 : 400,
                        '&:hover': { background: 'color-mix(in srgb, var(--accent) 8%, transparent)' },
                        '&.Mui-selected': { background: 'color-mix(in srgb, var(--accent) 12%, transparent)' },
                        '&.Mui-selected:hover': { background: 'color-mix(in srgb, var(--accent) 16%, transparent)' },
                      }}
                    >
                      <span style={{ display: 'flex', color: active ? 'var(--accent-dark)' : 'var(--text3)' }}>{o.icon}</span>
                      <span style={{ flex: 1 }}>{t('lawyers.' + o.k)}</span>
                      {active && <CheckRounded sx={{ fontSize: 18, color: 'var(--accent)' }} />}
                    </MenuItem>
                  );
                })}
              </Select>
            </FormControl>
          </div>}

          {!isPhone && (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, marginBottom: 16, borderBottom: '1px solid var(--border)' }}>
            <div className="console-tabs lawyer-presets" style={{ flex: 1, minWidth: 0, margin: 0 }}>
              <button type="button" className="console-tab" aria-pressed={none} onClick={showAll}>{t('lawyers.presetAll')}</button>
              {presets.map((p) => {
                // Подбор без единого подходящего юриста бесполезен: гасим, чтобы клиент не получал пустой экран.
                const empty = p.disabled || p.count === 0;
                return (
                  <button key={p.k} type="button" className="console-tab" onClick={empty ? undefined : p.apply} disabled={empty}
                    title={empty ? (p.emptyHint || t('lawyers.presetNone')) : p.hint} aria-pressed={p.active}
                    style={{ opacity: empty ? 0.45 : 1, cursor: empty ? 'not-allowed' : 'pointer' }}>
                    {t('lawyers.' + p.k)}{p.count != null && <i>{p.count}</i>}
                  </button>
                );
              })}
            </div>
            {!isMobile && filtersButton}
          </div>
          )}

          {!isPhone && specRow}

          {!isMobile && pickBlock}

          {/* Активные фильтры: видно, что именно сужает выдачу, и каждый снимается
              по отдельности — раньше был только «сбросить всё». */}
          {chips.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <span style={{ fontSize: 12, color: 'var(--text3)', letterSpacing: 0, textTransform: 'none' }}>
                {t('lawyers.activeFilters')}
              </span>
              {chips.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={c.clear}
                  title={t('lawyers.clearOne')}
                  aria-label={`${t('lawyers.clearOne')}: ${c.label}`}
                  style={{
                    minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer',
                    padding: '6px 10px 6px 12px', borderRadius: 999, fontSize: 12.5, fontFamily: 'inherit',
                    border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text2)',
                  }}
                >
                  {c.label}
                  <CloseRounded sx={{ fontSize: 14, color: 'var(--text3)' }} />
                </button>
              ))}
              <button
                onClick={handleClearFilters}
                style={{
                  minHeight: 44, cursor: 'pointer', padding: '6px 12px', borderRadius: 999, fontSize: 12.5, fontFamily: 'inherit',
                  border: 'none', background: 'transparent', color: 'var(--accent-dark)', fontWeight: 600,
                }}
              >
                {t('lawyers.clearAll')}
              </button>
            </div>
          )}

          {favoritesError && (
            <div role="alert" style={{ ...glassCard, padding: 14, marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text2)', fontSize: 13 }}>{t('lawyers.favLoadError')}</span>
              <button type="button" onClick={() => setFavoritesRetryKey((value) => value + 1)} style={{ minHeight: 44, border: '1px solid var(--accent)', borderRadius: 10, background: 'transparent', color: 'var(--accent-dark)', padding: '8px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>{t('common.retry')}</button>
            </div>
          )}

          {/* Сколько всего нашлось — раньше количество нигде не показывалось */}
          {/* при пустой выдаче об этом говорит блок ниже — второй раз не повторяем */}
          {!loading && !loadError && foundNow > 0 && (
            <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 14 }}>
              {`${t('lawyers.found')}: ${foundNow}`}
            </div>
          )}

          {/* results */}
          {loadError && visibleLawyers.length > 0 && (
            <div role="alert" style={{ ...glassCard, padding: 14, marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ color: 'var(--text2)', fontSize: 13 }}>{t('lawyers.refreshFailed')}</span>
              <button type="button" onClick={() => setRetryKey((value) => value + 1)} style={{ minHeight: 44, border: '1px solid var(--accent)', borderRadius: 10, background: 'transparent', color: 'var(--accent-dark)', padding: '8px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>{t('common.retry')}</button>
            </div>
          )}
          {loading ? (
            <div aria-busy="true" aria-label={t('lawyers.loading')} className="lawyers-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 20 }}>
              {Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} lines={2} />)}
            </div>
          ) : loadError && visibleLawyers.length === 0 ? (
            <div style={glassCard}>
              <ErrorState error={loadError} onRetry={() => setRetryKey((value) => value + 1)} title={t('lawyers.loadFailed')} subtitle={t('lawyers.loadFailedHint')} />
            </div>
          ) : visibleLawyers.length > 0 ? (
            <>
              <div aria-busy={refreshing} className="lawyers-grid lawyers-rows" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 0, opacity: refreshing ? 0.72 : 1, transition: 'opacity .15s' }}>
                {visibleLawyers.map((lawyer, index) => renderCard(lawyer, index))}
              </div>

              {totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 32 }}>
                  <Pagination
                    count={totalPages}
                    page={currentPage}
                    siblingCount={isMobile ? 0 : 1}
                    getItemAriaLabel={pageLabel(t)}
                    onChange={(e, page) => setCurrentPage(page)}
                    sx={{
                      '& .MuiPaginationItem-root': {
                        minWidth: 44, height: 44, color: 'var(--text2)', fontFamily: 'inherit', border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)', background: 'var(--card-glass)',
                        '&:hover': { borderColor: 'var(--accent)' },
                      },
                      '& .Mui-selected': {
                        background: 'var(--accent) !important', color: 'var(--on-accent)', borderColor: 'var(--accent)',
                      },
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <div style={{ ...glassCard, padding: '64px 24px', textAlign: 'center' }}>
              <div style={{ fontSize: 18, fontWeight: 400, letterSpacing: 0, color: 'var(--text)', marginBottom: 10 }}>
                {t('lawyers.emptyTitle')}
              </div>
              <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 22 }}>
                {t('lawyers.emptySub')}
              </div>

              {/* Вместо одной кнопки «сбросить всё» предлагаем снять конкретное
                  условие: чаще всего мешает один фильтр, а не все сразу. */}
              {activeChips.length > 0 && (
                <div style={{ marginBottom: 22 }}>
                  <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 10 }}>{t('lawyers.emptyHint')}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                    {activeChips.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        onClick={c.clear}
                        aria-label={`${t('lawyers.clearOne')}: ${c.label}`}
                        style={{
                          minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer',
                          padding: '7px 12px', borderRadius: 999, fontSize: 12.5, fontFamily: 'inherit',
                          border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text2)',
                        }}
                      >
                        {c.label}
                        <CloseRounded sx={{ fontSize: 14, color: 'var(--text3)' }} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                onClick={handleClearFilters}
                style={{
                  background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', fontSize: 12, fontWeight: 500,
                  minHeight: 44, letterSpacing: 0, textTransform: 'none', padding: '12px 26px',
                  borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                {t('lawyers.resetFilters')}
              </button>
            </div>
          )}
        </div>
      </div>

      <BookingModal open={bookingModalOpen} onClose={handleCloseBookingModal} lawyer={selectedLawyer} caseId={location.state?.caseId} initialSlot={slot} />

      <style>{`
        /* ряд подборов шире телефона: правый край затухает — видно, что его можно листать */
        @media (max-width: 900px){ .lawyer-specs { flex-wrap: nowrap !important; overflow-x: auto; margin-bottom: 12px !important; } .lawyer-specs::-webkit-scrollbar, .lawyer-presets::-webkit-scrollbar { display: none; } }
        @media (max-width: 900px){ .lawyer-presets, .lawyer-specs { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 36px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 36px), transparent); padding-right: 28px; scrollbar-width: none; } }
        /* макет «Готовые подборы»: юристы строками — цену и рейтинг сравнивают глазами сверху вниз */
        .lawyers-rows .lawyer-card { background: none !important; border: 0 !important; border-top: 1px solid var(--border) !important; border-radius: 0 !important; box-shadow: none !important; transform: none !important; backdrop-filter: none !important; padding: 20px 4px !important; }
        @media (min-width: 901px){
          .lawyers-rows .lawyer-row-body { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 28px; }
          .lawyers-rows .lawyer-row-body > * { grid-column: 1; }
          .lawyers-rows .lawyer-card-footer { grid-column: 2; grid-row: 1 / span 12; align-self: center; flex-direction: column; align-items: flex-end !important; border-top: 0 !important; padding: 0 56px 0 0 !important; text-align: right; }
        }
        @media (max-width: 640px){
          .lawyers-grid { grid-template-columns: 1fr !important; }
          .lawyer-card { padding: 16px !important; gap: 12px !important; }
          .lawyer-card-footer { align-items: flex-start !important; flex-direction: column !important; }
          .lawyer-card-footer > button { width: 100%; }
        }
        .law-words { display: flex; gap: 18px; margin: -6px 0 6px; }
        .law-words button { flex: 0 1 auto; min-width: 0; min-height: 44px; display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font: inherit; font-size: 16px; font-weight: 600; color: var(--text); cursor: pointer; }
        .law-words button + button { flex-shrink: .25; font-weight: 500; color: var(--text2); }
        .law-words span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .law-words svg { flex: none; color: var(--accent-dark); }
        .online-dot { animation: onlinePulse 2s ease-in-out infinite; }
        @keyframes onlinePulse { 0%,100%{ box-shadow: 0 0 0 0 rgba(90,160,106,0.5) } 50%{ box-shadow: 0 0 0 4px rgba(90,160,106,0) } }
        @media (prefers-reduced-motion: reduce){ .online-dot { animation: none } }
      `}</style>
    </GlassShell>
  );
};

export default LawyersPageGlass;

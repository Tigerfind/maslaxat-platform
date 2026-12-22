import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery } from 'react-query';
import { Pagination, Drawer, Popover, useMediaQuery } from '@mui/material';
import clientService, { LAWYER_MAX_PRICE } from '../../services/clientService';
import matterService from '../../services/matterService';
import { pageLabel } from '../../components/Client/CabinetUI';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { specLabel } from '../../utils/specLabel';
import BookingModal from '../../components/BookingModal';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import LawyerRow from './LawyerRow';
import Icon from '../../components/UI/Icon';
import { SkeletonCard } from '../../components/UI/Skeleton';
import ErrorState from '../../components/UI/ErrorState';
import { useBookingOpen } from '../../utils/booking';

/*
  Каталог юристов (/lawyers), макет владельца 21.12: одна строка «поиск · Фильтры · Сначала»,
  под ней только выбранное пилюлями, карточки как в LinkedIn (LawyerRow).
  Данные и фильтры прежние: clientService.lawyers.searchLawyers, favorites.
*/

// Потолок фильтра цены (сум): полный диапазон = без ограничения.
const MAX_PRICE = LAWYER_MAX_PRICE;
const SORTS = ['recommended', 'rating', 'price_low', 'price_high', 'experience'];
const EXPERIENCE = ['0-5', '5-10', '10-15', '15+'];
// В профиле цена за час, в фильтре — за 30 минут
const half = (n) => Math.round(Number(n || 0) / 2).toLocaleString('ru-RU');

const LawyersPageGlass = () => {
  const navigate = useNavigate();
  const location = useLocation(); // state.caseId — дело, для которого ищут юриста
  const { t } = useTranslation();
  const { specializations } = useSelector((state) => state.specializations);
  const authUserId = useSelector((state) => state.auth.user?.id);
  const isPhone = useMediaQuery('(max-width:600px)');
  const wide = useMediaQuery('(min-width:1100px)'); // фильтры колонкой слева, всегда открыты
  const [slot, setSlot] = useState(null); // время, выбранное прямо в списке
  const [openRow, setOpenRow] = useState(null); // какая строка панели «Фильтры» раскрыта
  const filtersButtonRef = useRef(null);

  const [lawyers, setLawyers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const booking = useBookingOpen();
  const [selectedLawyer, setSelectedLawyer] = useState(null);
  const [favoriteLawyers, setFavoriteLawyers] = useState(new Set());
  const [favoritePending, setFavoritePending] = useState(new Set());
  const [favoritesReady, setFavoritesReady] = useState(false);
  const [favoritesError, setFavoritesError] = useState(false);
  const [favoritesRetryKey, setFavoritesRetryKey] = useState(0);
  const [firstFree, setFirstFree] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const requestIdRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const favoriteGenerationRef = useRef(0);
  const presenceUpdatesRef = useRef(new Map());

  // Пришли из дела: название берём из меню, которое уже загружено слева, — без нового запроса
  const { data: menu } = useQuery(['menu', authUserId], matterService.menu, { enabled: false });
  const caseTitle = location.state?.caseId && menu?.cases?.find((c) => c.id === location.state.caseId)?.title;

  // Акция «первая консультация бесплатно» — показываем строкой под заголовком, если доступна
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
  const pickedSpecs = filters.specializations || [];
  const toggleSpec = (name) => handleFilterChange('specializations', !name ? [] : pickedSpecs.includes(name) ? pickedSpecs.filter((n) => n !== name) : [...pickedSpecs, name]);

  // Сервер уже отфильтровал; «только онлайн» перепроверяем по живым событиям — ушёл из сети, убираем и из счёта
  const visibleLawyers = filters.onlineOnly ? lawyers.filter((lawyer) => lawyer.online) : lawyers;
  const foundNow = totalFound - (lawyers.length - visibleLawyers.length);

  const c = (key, params) => t(`lawyerCatalog.${key}`, params);
  const langName = (l) => t('lawyerProfile.langNames')[l] || l;
  const segments = facets?.priceSegments || [];
  const priceLabel = (seg) => (seg.key === 'economy' ? c('priceTo', { n: half(seg.to) })
    : seg.key === 'premium' ? c('priceFrom', { n: half(seg.from) })
      : c('priceBetween', { a: half(seg.from), b: half(seg.to) }));
  const expLabel = (v) => (v.endsWith('+') ? c('expFrom', { n: parseInt(v, 10) }) : c('expRange', { a: v.split('-')[0], b: v.split('-')[1] }));

  // Выбранные фильтры пилюлями: каждую снимают по отдельности. Поиск виден в поле — пилюлей не повторяем.
  const activeChips = (() => {
    const chips = [];
    const fmt = (k, v) => t('lawyers.' + k).replace('{n}', v);
    pickedSpecs.forEach((sp) => chips.push({ key: `spec:${sp}`, label: specLabel(t, sp), clear: () => toggleSpec(sp) }));
    const seg = segments.find((x) => x.key === filters.budget);
    if (filters.budget) chips.push({ key: 'budget', label: seg ? priceLabel(seg) : t('lawyers.seg' + filters.budget.charAt(0).toUpperCase() + filters.budget.slice(1)), clear: () => handleFilterChange('budget', '') });
    if (filters.priceRange[0] > 0) chips.push({ key: 'priceFrom', label: fmt('fltPriceFrom', filters.priceRange[0].toLocaleString()), clear: () => handleFilterChange('priceRange', [0, filters.priceRange[1]]) });
    if (filters.priceRange[1] < MAX_PRICE) chips.push({ key: 'priceTo', label: fmt('fltPrice', filters.priceRange[1].toLocaleString()), clear: () => handleFilterChange('priceRange', [filters.priceRange[0], MAX_PRICE]) });
    if (filters.availableNow) chips.push({ key: 'availableNow', label: c('whenNow'), clear: () => handleFilterChange('availableNow', false) });
    if (filters.onlineOnly) chips.push({ key: 'online', label: c('whenOnline'), clear: () => handleFilterChange('onlineOnly', false) });
    if (filters.language) chips.push({ key: 'lang', label: langName(filters.language), clear: () => handleFilterChange('language', '') });
    if (filters.experience) chips.push({ key: 'exp', label: expLabel(filters.experience), clear: () => handleFilterChange('experience', '') });
    if (filters.zoomAvailable) chips.push({ key: 'zoom', label: c('fmtZoom'), clear: () => handleFilterChange('zoomAvailable', false) });
    if (filters.minRating > 0) chips.push({ key: 'rating', label: fmt('fltRating', filters.minRating), clear: () => handleFilterChange('minRating', 0) });
    if (filters.status) chips.push({ key: 'status', label: t('lawyers.' + { top: 'stTop', expert: 'stExpert', practitioner: 'stPractitioner' }[filters.status]), clear: () => handleFilterChange('status', '') });
    if (filters.location) chips.push({ key: 'loc', label: fmt('fltLocation', filters.location), clear: () => handleFilterChange('location', '') });
    return chips;
  })();
  // ни фильтров, ни поиска, а выдача пуста — в каталоге ещё нет ни одного проверенного юриста
  const noneYet = !loading && !loadError && totalFound === 0 && activeChips.length === 0 && !debouncedSearch.trim() && !filters.onlineOnly;

  // Строки панели «Фильтры». count === 0 — вариант гасим: он гарантированно даст пустой список.
  const one = (field, value, on) => () => handleFilterChange(field, on ? '' : value);
  const filterRows = [
    { key: 'spec', label: c('rowSpec'), value: pickedSpecs.length ? specLabel(t, pickedSpecs[0]) + (pickedSpecs.length > 1 ? ` +${pickedSpecs.length - 1}` : '') : c('anySpec'),
      options: [{ label: c('anySpec'), on: !pickedSpecs.length, pick: () => toggleSpec() }, ...activeSpecs.map((sp) => ({ label: specLabel(t, sp.name), on: pickedSpecs.includes(sp.name), pick: () => toggleSpec(sp.name) }))] },
    segments.length > 0 && { key: 'price', label: c('rowPrice'), value: activeChips.find((x) => x.key === 'budget')?.label || c('anyPrice'),
      options: [{ label: c('anyPrice'), on: !filters.budget, pick: () => handleFilterChange('budget', '') }, ...segments.map((seg) => ({ label: priceLabel(seg), count: seg.count, on: filters.budget === seg.key, pick: one('budget', seg.key, filters.budget === seg.key) }))] },
    { key: 'when', label: c('rowWhen'), value: [filters.availableNow && c('whenNow'), filters.onlineOnly && c('whenOnline')].filter(Boolean).join(', ') || c('anyDay'),
      options: [
        { label: c('anyDay'), on: !filters.availableNow && !filters.onlineOnly, pick: () => setFilters((prev) => ({ ...prev, availableNow: false, onlineOnly: false })) },
        { label: c('whenNow'), count: facets?.availableNow, on: filters.availableNow, pick: () => handleFilterChange('availableNow', !filters.availableNow) },
        { label: c('whenOnline'), count: facets?.online, on: filters.onlineOnly, pick: () => handleFilterChange('onlineOnly', !filters.onlineOnly) },
      ] },
    filterOptions.languages.length > 0 && { key: 'lang', label: c('rowLang'), value: filters.language ? langName(filters.language) : c('any'),
      options: [{ label: c('any'), on: !filters.language, pick: () => handleFilterChange('language', '') }, ...filterOptions.languages.map((l) => ({ label: langName(l), on: filters.language === l, pick: one('language', l, filters.language === l) }))] },
    { key: 'exp', label: c('rowExp'), value: filters.experience ? expLabel(filters.experience) : c('any'),
      options: [{ label: c('any'), on: !filters.experience, pick: () => handleFilterChange('experience', '') }, ...EXPERIENCE.map((v) => ({ label: expLabel(v), on: filters.experience === v, pick: one('experience', v, filters.experience === v) }))] },
    { key: 'format', label: c('rowFormat'), value: filters.zoomAvailable ? c('fmtZoom') : c('any'),
      options: [{ label: c('any'), on: !filters.zoomAvailable, pick: () => handleFilterChange('zoomAvailable', false) }, { label: c('fmtZoom'), on: filters.zoomAvailable, pick: () => handleFilterChange('zoomAvailable', !filters.zoomAvailable) }] },
    isPhone && { key: 'sort', label: c('sortBy'), value: c(`sort_${filters.sortBy}`),
      options: SORTS.map((v) => ({ label: c(`sort_${v}`), on: filters.sortBy === v, pick: () => handleFilterChange('sortBy', v) })) },
  ].filter(Boolean);

  const closeFilters = () => { setFilterDrawerOpen(false); setOpenRow(null); };
  // Фильтры применяются сразу, поэтому в кнопке — уже настоящее число найденных
  const filtersPanel = (
    <div className="lf-panel" role="dialog" aria-label={c('filters')}>
      <div className="lf-panel-head"><b>{c('filters')}</b><button type="button" className="lf-x" aria-label={c('close')} onClick={closeFilters}><Icon name="close" size={18} /></button></div>
      {filterRows.map((row) => (
        <section key={row.key} className="lf-line">
          <button type="button" className="lf-line-head" aria-expanded={openRow === row.key} onClick={() => setOpenRow(openRow === row.key ? null : row.key)}>
            <span>{row.label}</span><i>{row.value}</i><Icon name="chevron" size={14} />
          </button>
          {openRow === row.key && (
            <div className="lf-opts">{row.options.map((o) => {
              const empty = o.count === 0 && !o.on;
              return <button key={o.label} type="button" aria-pressed={o.on} disabled={empty} title={empty ? c('noneNow') : undefined} onClick={o.pick}>{o.label}</button>;
            })}</div>
          )}
        </section>
      ))}
      <div className="lf-panel-foot">
        {activeChips.length > 0 && <button type="button" className="lf-reset" onClick={handleClearFilters}>{c('reset')}</button>}
        <button type="button" className="lf-show" onClick={closeFilters}>{loading || refreshing ? '…' : foundNow > 0 ? c('show', { n: foundNow }) : c('showNone')}</button>
      </div>
    </div>
  );

  // Широкий экран: те же строки фильтров, но все варианты видны сразу — как боковое меню
  const filtersAside = (
    <aside className="lf-aside" aria-label={c('filters')}>
      {filterRows.map((row) => (
        <section key={row.key}>
          <h3>{row.label}</h3>
          {row.options.map((o) => {
            const empty = o.count === 0 && !o.on;
            return <button key={o.label} type="button" aria-pressed={o.on} disabled={empty} title={empty ? c('noneNow') : undefined} onClick={o.pick}>{o.label}{o.count > 0 && <i>{o.count}</i>}</button>;
          })}
        </section>
      ))}
      {activeChips.length > 0 && <button type="button" className="lf-reset" onClick={handleClearFilters}>{c('reset')}</button>}
    </aside>
  );

  const chipButton = (x) => (
    <button key={x.key} type="button" className="lf-chip" onClick={x.clear} aria-label={c('remove', { label: x.label })}>{x.label}<Icon name="close" size={13} /></button>
  );

  return (
    <GlassShell active="/lawyers" title={c('title')} dock={null}>
      <div className={`lf-page${wide ? ' lf-wide' : ''}`}>
        {wide && !noneYet && filtersAside}
        <div className="lf-body">
        {firstFree && !noneYet && <p className="lf-free">{c('firstFree')}</p>}

        {!noneYet && <div className="lf-bar">
          <label className="lf-search">
            <Icon name="search" size={18} />
            <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={c('search')} aria-label={c('search')} enterKeyHint="search" />
            {searchQuery && <button type="button" aria-label={c('clearSearch')} onClick={() => { setSearchQuery(''); setDebouncedSearch(''); setCurrentPage(1); }}><Icon name="close" size={16} /></button>}
          </label>
          {!wide && <button ref={filtersButtonRef} type="button" className="lf-btn" aria-haspopup="dialog" aria-expanded={filterDrawerOpen} aria-label={c('filtersAria', { n: activeChips.length })} onClick={() => setFilterDrawerOpen(true)}>
            {c('filters')}{activeChips.length > 0 && <em>{activeChips.length}</em>}
          </button>}
          {!isPhone && (
            <label className="lf-btn lf-sort">
              <span>{c('sortBy')}:</span>
              <select value={filters.sortBy} onChange={(e) => handleFilterChange('sortBy', e.target.value)} aria-label={c('sortBy')}>
                {SORTS.map((v) => <option key={v} value={v}>{c(`sort_${v}`)}</option>)}
              </select>
              <Icon name="down" size={14} />
            </label>
          )}
        </div>}

        {activeChips.length > 0 && (
          <div className="lf-chips">
            {activeChips.map(chipButton)}
            <button type="button" className="lf-reset" onClick={handleClearFilters}>{c('reset')}</button>
          </div>
        )}

        {isPhone ? (
          <Drawer anchor="bottom" open={filterDrawerOpen} onClose={closeFilters} PaperProps={{ className: 'lf-sheet' }}>{filtersPanel}</Drawer>
        ) : (
          <Popover open={filterDrawerOpen} anchorEl={filtersButtonRef.current} onClose={closeFilters} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }} PaperProps={{ className: 'lf-pop' }}>{filtersPanel}</Popover>
        )}

        {favoritesError && (
          <div role="alert" className="lf-note">
            <span>{t('lawyers.favLoadError')}</span>
            <button type="button" onClick={() => setFavoritesRetryKey((value) => value + 1)}>{t('common.retry')}</button>
          </div>
        )}

        {/* при пустой выдаче об этом говорит блок ниже — второй раз не повторяем */}
        {!loading && !loadError && foundNow > 0 && (
          <p className="lf-found">{c('found', { n: foundNow })}{caseTitle && ` · ${c('forCase', { title: caseTitle })}`}</p>
        )}

        {loadError && visibleLawyers.length > 0 && (
          <div role="alert" className="lf-note">
            <span>{t('lawyers.refreshFailed')}</span>
            <button type="button" onClick={() => setRetryKey((value) => value + 1)}>{t('common.retry')}</button>
          </div>
        )}
        {loading ? (
          <div aria-busy="true" aria-label={t('lawyers.loading')} className="lf-list">
            {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} lines={2} />)}
          </div>
        ) : loadError && visibleLawyers.length === 0 ? (
          <ErrorState error={loadError} onRetry={() => setRetryKey((value) => value + 1)} title={t('lawyers.loadFailed')} subtitle={t('lawyers.loadFailedHint')} />
        ) : visibleLawyers.length > 0 ? (
          <>
            <div aria-busy={refreshing} className="lf-list" style={{ opacity: refreshing ? 0.72 : 1 }}>
              {visibleLawyers.map((lawyer) => (
                <LawyerRow key={lawyer.id} lawyer={lawyer} favReady={favoritesReady} fav={favoriteLawyers.has(lawyer.id)} favPending={favoritePending.has(lawyer.id)} onFav={handleToggleFavorite} onOpen={handleViewProfile} onBook={booking ? handleBookConsultation : undefined} />
              ))}
            </div>
            {totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
                <Pagination count={totalPages} page={currentPage} siblingCount={isPhone ? 0 : 1} getItemAriaLabel={pageLabel(t)} onChange={(e, page) => setCurrentPage(page)}
                  sx={{ '& .MuiPaginationItem-root': { minWidth: 44, height: 44, color: 'var(--text2)', fontFamily: 'inherit', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }, '& .Mui-selected': { background: 'var(--accent) !important', color: 'var(--on-accent)', borderColor: 'var(--accent)' } }} />
              </div>
            )}
          </>
        ) : noneYet ? (
          // каталог ещё пуст совсем: фильтры тут ни при чём, честно говорим и ведём к elɘx
          <div className="lf-empty lf-soon">
            <h2>{t('lawyers.soonTitle')}</h2>
            <p>{t('lawyers.soonSub')}</p>
            <button type="button" className="lf-show" onClick={() => navigate('/ai-chat')}>{t('lawyers.soonAsk')}</button>
          </div>
        ) : (
          <div className="lf-empty">
            <h2>{t('lawyers.emptyTitle')}</h2>
            <p>{t('lawyers.emptySub')}</p>
            {/* чаще мешает один фильтр, а не все сразу — предлагаем снять конкретный */}
            {activeChips.length > 0 && <div className="lf-chips">{activeChips.map(chipButton)}</div>}
            <button type="button" className="lf-show" onClick={handleClearFilters}>{t('lawyers.resetFilters')}</button>
          </div>
        )}
        </div>
      </div>

      <BookingModal open={bookingModalOpen} onClose={handleCloseBookingModal} lawyer={selectedLawyer} caseId={location.state?.caseId} initialSlot={slot} />
    </GlassShell>
  );
};

export default LawyersPageGlass;

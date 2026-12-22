import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Box, Button, IconButton, Typography } from '@mui/material';
import { Favorite, Gavel } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import BookingModal from '../../components/BookingModal';
import { cabinetCardSx, formatDateTime, OfflineAlert, PagePagination, PageState } from '../../components/Client/CabinetUI';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import { specLabel } from '../../utils/specLabel';
import useOnlineStatus from '../../hooks/useOnlineStatus';
import { useBookingOpen } from '../../utils/booking';

const lawyerOf = (entry) => entry.lawyer || entry.Lawyer || entry;

const LawyerCard = ({ entry, favorite, onRemove, onProfile, onBook, t, language }) => {
  const lawyer = lawyerOf(entry);
  const profile = lawyer.profile || {};
  const price = Number(profile.price || lawyer.price || lawyer.priceFrom) || 0;
  const langs = profile.languages || lawyer.languages || [];
  const langNames = t('lawyerProfile.langNames') || {};
  // Длительность приходит не во всех ответах сервера: без неё цена остаётся без «за N мин».
  const minutes = Math.min(...[].concat(profile.consultationDurations || lawyer.consultationDurations || []).map(Number).filter((n) => n > 0));
  return <Box sx={{ ...cabinetCardSx, display: 'flex', flexDirection: 'column', gap: 1.5, position: 'relative' }}>
    {favorite && <IconButton aria-label={t('cabinet.removeFavorite')} onClick={() => onRemove(lawyer.id)} sx={{ position: 'absolute', right: 10, top: 10 }}><Favorite color="error" /></IconButton>}
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', pr: favorite ? 5 : 0 }}><Avatar src={lawyer.avatar} sx={{ width: 56, height: 56 }}>{lawyer.name?.[0]}</Avatar><Box sx={{ minWidth: 0 }}><Typography variant="h6" noWrap>{lawyer.name}</Typography><Typography variant="body2" color="var(--text2)" noWrap>{profile.professionalTitle || lawyer.professionalTitle || specLabel(t, profile.specialization || lawyer.specialization || entry.specialization)}</Typography></Box></Box>
    <Typography variant="body2" sx={{ color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>{[
      `★ ${profile.rating ?? lawyer.rating ?? 0} (${profile.reviewsCount ?? lawyer.reviewsCount ?? 0})`,
      Number(profile.experience ?? lawyer.experience) > 0 && `${profile.experience ?? lawyer.experience} ${t('lawyerProfile.years')}`,
      price > 0 && `${Math.round(Number.isFinite(minutes) ? (price * minutes) / 60 : price).toLocaleString(language)} ${t('lawyerPanel.sum')}${Number.isFinite(minutes) ? ` ${t('lawyers.perMin').replace('{n}', minutes)}` : ''}`,
      langs.map((code) => langNames[code] || code).join(', '),
    ].filter(Boolean).join(' · ')}</Typography>
    {(entry.latestConsultation || entry.lastConsultationAt) && <Typography variant="caption" color="var(--text2)">{t('cabinet.latestConsultation')}: {formatDateTime(entry.latestConsultation?.scheduledStartAt || entry.latestConsultation?.createdAt || entry.lastConsultationAt, language)}</Typography>}
    <Box sx={{ display: 'flex', gap: 1, mt: 'auto' }}><Button variant="outlined" onClick={() => onProfile(lawyer.id)}>{t('cabinet.profile')}</Button>{onBook && <Button variant="contained" disabled={profile.isAvailable === false || lawyer.isAvailable === false} onClick={() => onBook(lawyer.id, entry.latestConsultation)}>{t('cabinet.bookAgain')}</Button>}</Box>
  </Box>;
};

const MyLawyersPage = () => {
  const { t, language } = useTranslation(); const navigate = useNavigate(); const online = useOnlineStatus();
  const [page, setPage] = useState(1); const [data, setData] = useState({ favorites: [], lawyers: [], totalPages: 1 });
  const [loading, setLoading] = useState(true); const [error, setError] = useState(null); const [booking, setBooking] = useState(null); const [bookingBusy, setBookingBusy] = useState(false); const bookingOpen = useBookingOpen();
  const load = async () => { setLoading(true); setError(null); try { const [favoritesRaw, history] = await Promise.all([clientService.favorites.getFavorites(), clientService.cabinet.getLawyerHistory({ page, limit: 12 })]); setData({ favorites: Array.isArray(favoritesRaw) ? favoritesRaw : favoritesRaw.favorites || [], lawyers: history.lawyers, totalPages: history.totalPages || 1 }); } catch (e) { setError(e); } finally { setLoading(false); } };
  useEffect(() => { load(); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (id) => { const old = data.favorites; setData((s) => ({ ...s, favorites: s.favorites.filter((x) => lawyerOf(x).id !== id) })); try { await clientService.favorites.removeFavorite(id); } catch { setData((s) => ({ ...s, favorites: old })); toast.error(t('favorites.removeError')); } };
  const book = async (id, initialConsultation = null) => { setBookingBusy(true); try { const current = await clientService.lawyers.getBookableLawyerDetails(id); if (!current) throw new Error('not-bookable'); setBooking({ lawyer: current, initialConsultation }); } catch { toast.error(t('cabinet.bookingUnavailable')); } finally { setBookingBusy(false); } };
  const renderGrid = (items, favorite) => <Box className="on-thread">{items.map((x) => <LawyerCard key={lawyerOf(x).id} entry={x} favorite={favorite} onRemove={remove} onProfile={(id) => navigate(`/lawyers/${id}`)} onBook={bookingOpen ? book : undefined} t={t} language={language} />)}</Box>;
  return <GlassShell active="/my-lawyers" title={t('cabinet.myLawyers')} subtitle={t('cabinet.myLawyersSubtitle')}><Box sx={{ maxWidth: 1180, mx: 'auto' }}><OfflineAlert online={online} text={t('cabinet.offline')} /><PageState loading={loading} error={error} onRetry={load} empty={!data.favorites.length && !data.lawyers.length} emptyIcon={<Gavel />} emptyTitle={t('cabinet.noLawyers')} emptySubtitle={t('cabinet.noLawyersHint')}>
    {!!data.favorites.length && <Box component="section" sx={{ mb: 4 }}><Typography variant="h5" sx={{ mb: 2 }}>{t('cabinet.favorites')}</Typography>{renderGrid(data.favorites, true)}</Box>}
    {!!data.lawyers.length && <Box component="section"><Typography variant="h5" sx={{ mb: 2 }}>{t('cabinet.consultedLawyers')}</Typography>{renderGrid(data.lawyers, false)}<PagePagination page={page} totalPages={data.totalPages} onChange={setPage} label={t('cabinet.pagination')} /></Box>}
  </PageState></Box><BookingModal open={!!booking} lawyer={booking?.lawyer || {}} initialConsultation={booking?.initialConsultation || null} onClose={() => setBooking(null)} />{bookingBusy && <Box role="status" sx={{ position: 'fixed', inset: 0, zIndex: 1500, bgcolor: 'rgba(0,0,0,.15)' }} />}</GlassShell>;
};
export default MyLawyersPage;

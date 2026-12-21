import React, { useState, useEffect } from 'react';
import { specLabel } from '../../utils/specLabel';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import {
  Container,
  Box,
  Typography,
  Grid,
  Avatar,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  keyframes,
  CircularProgress,
  Card,
  Button,
  Alert,
} from '@mui/material';
import {
  Dashboard,
  People,
  Gavel,
  AttachMoney,
  TrendingUp,
  CheckCircle,
  PersonAdd,
  Close,
  Category,
  LocalOffer,
  SupportAgent,
  RateReview,
  Refresh,
} from '../../components/UI/iconSet';
import adminService from '../../services/adminService';
import { useTranslation } from '../../i18n';
import MonthBars from '../../components/UI/MonthBars';
import OwnerPulse from '../../components/Admin/OwnerPulse';
import GlassShell from '../../components/GlassKit/GlassShell';
import { axelionColors } from '../../theme/axelionTheme';
import ResponsiveDataView, { MobileDataField } from '../../components/UI/ResponsiveDataView';

const fadeInUp = keyframes`
  from {
    opacity: 0;
    transform: translateY(30px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

const AdminDashboardGlass = () => {
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const { t, language } = useTranslation();

  const [stats, setStats] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);
  const [reports, setReports] = useState(null);
  const [loading, setLoading] = useState(true);
  // Ошибки по каждому блоку отдельно: раньше Promise.all был «всё или ничего» —
  // отказ одного запроса рисовал дашборд из нулей как достоверный.
  const [errors, setErrors] = useState({ stats: null, activity: null, reports: null });

  useEffect(() => {
    loadDashboardData();
    // Initial load only; actions call the same loader explicitly when needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDashboardData = async () => {
    setLoading(true);
    const [statsRes, activityRes, reportsRes] = await Promise.allSettled([
      adminService.dashboard.getStats(),
      adminService.dashboard.getRecentActivity(10),
      adminService.dashboard.getReports(),
    ]);

    setStats(statsRes.status === 'fulfilled' ? statsRes.value : null);
    // Array.isArray — на случай, если эндпоинт вернёт объект: .map по нему
    // уронил бы рендер целиком.
    setRecentActivity(
      activityRes.status === 'fulfilled' && Array.isArray(activityRes.value) ? activityRes.value : []
    );
    setReports(reportsRes.status === 'fulfilled' ? reportsRes.value : null);

    const next = {
      stats: statsRes.status === 'rejected' ? statsRes.reason : null,
      activity: activityRes.status === 'rejected' ? activityRes.reason : null,
      reports: reportsRes.status === 'rejected' ? reportsRes.reason : null,
    };
    setErrors(next);
    if (next.stats || next.activity || next.reports) toast.error(t('admin.loadError'));
    setLoading(false);
  };

  const hasError = Boolean(errors.stats || errors.activity || errors.reports);

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat(language === 'en' ? 'en-US' : 'ru-RU', {
      style: 'decimal',
      minimumFractionDigits: 0,
    }).format(amount) + ' ' + t('admin.sum');
  };

  // Лента активности: бэкенд отдаёт данные, текст и дата собираются здесь —
  // иначе UZ/EN-админ видел русские строки и дату 'ru-RU'.
  const activityText = (a) => {
    switch (a.type) {
      case 'user_registration':
        return `${a.role === 'lawyer' ? t('admin.actNewLawyer') : a.role === 'admin' ? t('admin.actNewAdmin') : t('admin.actNewClient')}: ${a.userName || t('admin.userUnknown')}`;
      case 'consultation_pending':
        return `${t('admin.actRequest')} ${a.clientName || t('admin.userUnknown')}`;
      case 'consultation_accepted':
        return `${t('admin.actAccepted')} ${a.lawyerName || ''}`.trim();
      case 'consultation_completed':
        return `${t('admin.actCompleted')}: ${a.clientName || '—'} — ${a.lawyerName || '—'}`;
      case 'consultation_cancelled':
        return t('admin.actCancelled');
      default:
        return `${t('admin.actOther')}: ${a.clientName || '—'} — ${a.lawyerName || '—'}`;
    }
  };

  const fmtActivityDate = (iso) => {
    if (!iso) return t('admin.dateRecently');
    const locale = language === 'en' ? 'en-US' : language === 'uz' ? 'uz-UZ' : 'ru-RU';
    return new Date(iso).toLocaleDateString(locale, {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  };

  // Типы соответствуют тому, что реально отдаёт /admin/activity/recent.
  // Прежние ветки lawyer_approved/payment были недостижимы, а приходящие
  // consultation_pending/accepted/cancelled падали в серый default.
  const getActivityIcon = (type) => {
    switch (type) {
      case 'user_registration':
        return <PersonAdd />;
      case 'consultation_completed':
        return <CheckCircle />;
      case 'consultation_pending':
        return <Gavel />;
      case 'consultation_accepted':
        return <CheckCircle />;
      case 'consultation_cancelled':
        return <Close />;
      default:
        return <Dashboard />;
    }
  };

  const getActivityColor = (type) => {
    switch (type) {
      case 'user_registration':
        return 'var(--accent)';
      case 'consultation_completed':
        return axelionColors.success;
      case 'consultation_pending':
        return axelionColors.warning;
      case 'consultation_accepted':
        return axelionColors.bronze;
      case 'consultation_cancelled':
        return axelionColors.error;
      default:
        return axelionColors.bronze;
    }
  };

  // Шапка (заголовок, язык, тема, РАБОЧИЙ колокольчик уведомлений, профиль, выход)
  // и сайдбар теперь приходят из GlassShell — своя шапка страницы удалена.
  if (loading) {
    return (
      <GlassShell active="/admin/dashboard" title={t('admin.title')} subtitle={`${user?.name || t('admin.adminFallback')} ${t('admin.fullAccess')}`} role="admin">
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
          <CircularProgress sx={{ color: 'var(--accent)' }} size={60} />
        </Box>
      </GlassShell>
    );
  }

  return (
    <GlassShell active="/admin/dashboard" title={t('admin.title')} subtitle={`${user?.name || t('admin.adminFallback')} ${t('admin.fullAccess')}`} role="admin">
      <Container maxWidth="xl" disableGutters>

        {/* Постоянный баннер вместо исчезающего тоста: иначе админ видит дашборд
            нулей и не знает, что часть данных не пришла. */}
        {hasError && (
          <Alert
            severity="error"
            sx={{ mb: 3 }}
            action={
              <Button color="inherit" size="small" startIcon={<Refresh />} onClick={loadDashboardData}>
                {t('common.retry')}
              </Button>
            }
          >
            {t('common.loadFailed')}
          </Alert>
        )}

        <OwnerPulse />

        {/* Stats Cards. При ошибке — «—», а не 0: ноль читался бы как факт. */}
        <Grid container spacing={3} sx={{ mb: 4 }}>
          {[
            {
              icon: <People sx={{ fontSize: 22 }} />,
              label: t('admin.totalUsers'),
              value: stats ? (stats.totalUsers ?? 0).toLocaleString() : '—',
              color: 'var(--accent)',
            },
            {
              icon: <Gavel sx={{ fontSize: 22 }} />,
              label: t('admin.lawyers'),
              value: stats ? (stats.totalLawyers ?? 0).toLocaleString() : '—',
              color: axelionColors.warning,
            },
            {
              icon: <People sx={{ fontSize: 22 }} />,
              label: t('admin.clients'),
              value: stats ? (stats.totalClients ?? 0).toLocaleString() : '—',
              color: axelionColors.bronze,
            },
            {
              icon: <CheckCircle sx={{ fontSize: 22 }} />,
              label: t('admin.activeConsultations'),
              value: stats ? (stats.activeConsultations ?? 0).toLocaleString() : '—',
              color: axelionColors.success,
            },
          ].map((stat, index) => (
            <Grid
              item
              xs={12}
              sm={6}
              lg={3}
              key={index}
              sx={{
                animation: `${fadeInUp} 0.6s ease-out`,
                animationDelay: `${index * 0.1}s`,
                animationFillMode: 'both',
              }}
            >
              <Card
                sx={{
                  background: 'var(--card-glass)',
                  border: `1px solid ${'var(--border)'}`,
                  borderRadius: '8px',
                  boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                  p: 3,
                  transition: 'box-shadow 0.15s',
                  '&:hover': {
                    boxShadow: '0 4px 12px rgba(26, 26, 26, 0.1)',
                    },
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '8px',
                      background: 'var(--nav-active)',
                      color: 'var(--accent-dark)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {stat.icon}
                  </Box>
                  <Box>
                    <Typography variant="body2" sx={{ color: 'var(--text3)' }} gutterBottom>
                      {stat.label}
                    </Typography>
                    <Typography variant="h5" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                      {stat.value}
                    </Typography>
                  </Box>
                </Box>
              </Card>
            </Grid>
          ))}
        </Grid>

        {/* Revenue Stats */}
        <Grid container spacing={3} sx={{ mb: 4 }}>
          <Grid item xs={12} sm={6}>
            <Card
              sx={{
                background: 'var(--card-glass)',
                border: `1px solid ${'var(--border)'}`,
                borderRadius: '8px',
                boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                p: 3,
                transition: 'box-shadow 0.15s',
                '&:hover': {
                  boxShadow: '0 4px 12px rgba(26, 26, 26, 0.1)',
                },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <Box
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: '8px',
                    background: 'var(--nav-active)',
                    color: 'var(--accent-dark)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <AttachMoney sx={{ fontSize: 22 }} />
                </Box>
                <Box>
                  <Typography variant="body2" sx={{ color: 'var(--text3)' }} gutterBottom>
                    {t('admin.monthRevenue')}
                  </Typography>
                  <Typography variant="h5" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                    {stats ? formatCurrency(stats.monthlyRevenue || 0) : '—'}
                  </Typography>
                </Box>
              </Box>
            </Card>
          </Grid>

          <Grid item xs={12} sm={6}>
            <Card
              sx={{
                background: 'var(--card-glass)',
                border: `1px solid ${'var(--border)'}`,
                borderRadius: '8px',
                boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                p: 3,
                transition: 'box-shadow 0.15s',
                '&:hover': {
                  boxShadow: '0 4px 12px rgba(26, 26, 26, 0.1)',
                },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <Box
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: '8px',
                    background: 'var(--nav-active)',
                    color: 'var(--accent-dark)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <TrendingUp sx={{ fontSize: 22 }} />
                </Box>
                <Box>
                  <Typography variant="body2" sx={{ color: 'var(--text3)' }} gutterBottom>
                    {t('admin.totalRevenue')}
                  </Typography>
                  <Typography variant="h5" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                    {stats ? formatCurrency(stats.totalRevenue || 0) : '—'}
                  </Typography>
                </Box>
              </Box>
            </Card>
          </Grid>
        </Grid>

        {/* Real reports / analytics */}
        {reports && (
          <Card
            sx={{
              background: 'var(--card-glass)',
              border: `1px solid ${'var(--border)'}`,
              borderRadius: '8px',
              boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
              p: { xs: 2, sm: 3 },
              mb: 4,
            }}
          >
            <Typography variant="h6" fontWeight="bold" sx={{ color: 'var(--text)' }} gutterBottom>
              {t('admin.repTitle')}
            </Typography>
            <Grid container spacing={3} sx={{ mt: 0.5 }}>
              {/* Revenue by month */}
              <Grid item xs={12} md={7}>
                <Typography variant="subtitle2" sx={{ color: 'var(--text3)', mb: 2 }}>{t('admin.repRevenueByMonth')}</Typography>
                <MonthBars rows={reports.monthlyRevenue.map((m) => ({ month: m.month, value: m.revenue }))} format={formatCurrency}
                  emptyText={t('admin.repRevenueEmpty')} language={language} label={t('admin.repRevenueByMonth')} />
              </Grid>
              {/* Top lawyers */}
              <Grid item xs={12} md={5}>
                <Typography variant="subtitle2" sx={{ color: 'var(--text3)', mb: 0.5 }}>{t('admin.repTopLawyers')}</Typography>
                {/* Рейтинг строится по LawyerProfile.completedCases, который на этой
                    базе засеян демо-значениями. Пока реальных завершённых консультаций
                    нет — честно помечаем, чтобы цифры не читались как факт. */}
                {(!reports?.consultationsByStatus?.completed) && (
                  <Typography variant="caption" sx={{ color: axelionColors.warning, display: 'block', mb: 1.5 }}>
                    {t('admin.repSeeded')}
                  </Typography>
                )}
                {reports.topLawyers && reports.topLawyers.length ? reports.topLawyers.map((l, i) => (
                  <Box key={i} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 1, borderBottom: `1px solid ${'var(--border)'}` }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                      <Typography sx={{ color: 'var(--accent)', fontWeight: 'bold', width: 18, flexShrink: 0 }}>{i + 1}</Typography>
                      <Typography variant="body2" noWrap sx={{ color: 'var(--text)' }}>{l.name}</Typography>
                    </Box>
                    <Typography variant="caption" sx={{ color: 'var(--text3)', whiteSpace: 'nowrap', pl: 1 }}>{l.completedCases} {t('admin.repCases')} · ★ {l.rating}</Typography>
                  </Box>
                )) : <Typography variant="body2" sx={{ color: 'var(--text3)' }}>—</Typography>}
              </Grid>
              {/* Рост пользователей: бэкенд считал usersGrowth (запрос + цикл по месяцам)
                  и никто это не выводил — работа впустую. Теперь показываем. */}
              <Grid item xs={12} md={7}>
                <Typography variant="subtitle2" sx={{ color: 'var(--text3)', mb: 2 }}>{t('admin.repUsersGrowth')}</Typography>
                <MonthBars rows={(reports.usersGrowth || []).map((m) => ({ month: m.month, value: m.clients + m.lawyers, note: `${t('admin.repClients')} ${m.clients} · ${t('admin.repLawyers')} ${m.lawyers}` }))}
                  emptyText={t('admin.repUsersEmpty')} language={language} label={t('admin.repUsersGrowth')} height={120} />
              </Grid>

              {/* Consultations by status */}
              <Grid item xs={12}>
                <Typography variant="subtitle2" sx={{ color: 'var(--text3)', mb: 1.5 }}>{t('admin.repByStatus')}</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                  {Object.entries(reports.consultationsByStatus).map(([st, cnt]) => (
                    <Chip key={st} label={`${t('admin.st_' + st)}: ${cnt}`} size="small" sx={{ background: 'var(--canvas)', color: 'var(--text)', border: `1px solid ${'var(--border)'}` }} />
                  ))}
                </Box>
              </Grid>

              {/* Оценки ответов ИИ по темам: только числа, тексты вопросов людей админу не показываются */}
              {reports.aiFeedback?.length > 0 && (
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ color: 'var(--text3)', mb: 1.5 }}>{t('admin.repAi')}</Typography>
                  {[...reports.aiFeedback].sort((a, b) => b.notHelped - a.notHelped).map((row) => {
                    const all = row.helped + row.notHelped;
                    return (
                      <Box key={row.category || 'none'} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '220px 1fr auto' }, alignItems: 'center', gap: { xs: 0.5, sm: 2 }, py: 0.75, borderTop: '1px solid var(--border)' }}>
                        <Typography variant="body2" sx={{ color: 'var(--text)' }}>{row.category ? specLabel(t, row.category) : t('admin.repAiNoTopic')}</Typography>
                        <Box role="img" aria-label={t('admin.repAiRow', { bad: row.notHelped, all })} sx={{ height: 6, background: 'var(--border)' }}>
                          <Box sx={{ height: '100%', width: `${all ? (row.notHelped / all) * 100 : 0}%`, background: 'var(--accent)' }} />
                        </Box>
                        <Typography variant="body2" sx={{ color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>{t('admin.repAiRow', { bad: row.notHelped, all })}</Typography>
                      </Box>
                    );
                  })}
                </Grid>
              )}
            </Grid>
          </Card>
        )}

        {/* Quick Actions */}
        <Card
          sx={{
            background: 'var(--card-glass)',
            border: `1px solid ${'var(--border)'}`,
            borderRadius: '8px',
            boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                  p: { xs: 2, sm: 3 },
            mb: 4,
          }}
        >
          <Typography variant="h6" fontWeight="bold" sx={{ color: 'var(--text)' }} gutterBottom>
            {t('admin.quickActions')}
          </Typography>
          <Grid container spacing={2} sx={{ mt: 1 }}>
            {[
              {
                icon: <People />,
                label: t('admin.manageUsers'),
                path: '/admin/users',
                color: 'var(--accent)',
              },
              {
                icon: <Gavel />,
                label: t('admin.manageLawyers'),
                path: '/admin/lawyers',
                color: axelionColors.warning,
              },
              {
                icon: <Category />,
                label: t('admin.specializations'),
                path: '/admin/specializations',
                color: axelionColors.bronze,
              },
              {
                icon: <LocalOffer />,
                label: t('admin.promos'),
                path: '/admin/promos',
                color: axelionColors.success,
              },
              {
                icon: <SupportAgent />,
                label: t('admin.support'),
                path: '/admin/support',
                color: axelionColors.info || 'var(--accent)',
              },
              {
                icon: <RateReview />,
                label: t('admin.reviews'),
                path: '/admin/reviews',
                color: axelionColors.bronze,
              },
            ].map((action, index) => (
              <Grid item xs={12} sm={6} md={4} key={index}>
                <Button
                  fullWidth
                  variant="outlined"
                  startIcon={action.icon}
                  onClick={() => navigate(action.path)}
                  sx={{
                    py: 2,
                    justifyContent: 'flex-start',
                    color: 'var(--text)',
                    borderColor: 'var(--border)',
                    borderRadius: '8px',
                    textTransform: 'none',
                    fontWeight: 600,
                    '&:hover': {
                      background: action.color,
                      borderColor: action.color,
                      color: '#FFFFFF',
                        },
                    transition: 'box-shadow 0.15s',
                  }}
                >
                  {action.label}
                </Button>
              </Grid>
            ))}
          </Grid>
        </Card>

        <Grid container spacing={3}>
          {/* Recent Activity */}
          <Grid item xs={12} lg={8}>
            <Card
              sx={{
                background: 'var(--card-glass)',
                border: `1px solid ${'var(--border)'}`,
                borderRadius: '8px',
                boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                p: 3,
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
                <Typography variant="h6" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                  {t('admin.recentActivity')}
                </Typography>
                <Chip
                  label={`${recentActivity.length} ${t('admin.records')}`}
                  sx={{
                    background: 'var(--canvas)',
                    color: 'var(--text)',
                    fontWeight: 'bold',
                    border: `1px solid ${'var(--border)'}`,
                  }}
                />
              </Box>

              {recentActivity.length > 0 ? (
                <ResponsiveDataView
                  items={recentActivity.map((activity, index) => ({ ...activity, id: activity.id || `${activity.type}-${activity.createdAt}-${index}` }))}
                  mobileLabel={t('admin.recentActivity')}
                  renderMobileItem={(activity) => (
                    <Box sx={{ display: 'flex', gap: 1.5, minWidth: 0 }}>
                      <Box sx={{ width: 44, height: 44, borderRadius: '8px', bgcolor: getActivityColor(activity.type), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{getActivityIcon(activity.type)}</Box>
                      <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1, minWidth: 0, flex: 1 }}>
                        <MobileDataField label={t('admin.colDesc')}>{activityText(activity)}</MobileDataField>
                        <MobileDataField label={t('admin.colUser')}>{activity.userName || t('admin.userUnknown')}</MobileDataField>
                        <MobileDataField label={t('admin.colDate')}>{fmtActivityDate(activity.createdAt)}</MobileDataField>
                      </Box>
                    </Box>
                  )}
                  desktop={(
                    <TableContainer>
                      <Table>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ color: 'var(--text3)', fontWeight: 'bold', borderBottom: `1px solid ${'var(--border)'}` }}>
                          {t('admin.colType')}
                        </TableCell>
                        <TableCell sx={{ color: 'var(--text3)', fontWeight: 'bold', borderBottom: `1px solid ${'var(--border)'}` }}>
                          {t('admin.colDesc')}
                        </TableCell>
                        <TableCell sx={{ color: 'var(--text3)', fontWeight: 'bold', borderBottom: `1px solid ${'var(--border)'}` }}>
                          {t('admin.colUser')}
                        </TableCell>
                        <TableCell sx={{ color: 'var(--text3)', fontWeight: 'bold', borderBottom: `1px solid ${'var(--border)'}` }}>
                          {t('admin.colDate')}
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {recentActivity.map((activity, index) => (
                        <TableRow
                          key={index}
                          hover
                          sx={{
                            '&:hover': {
                              background: 'var(--canvas)',
                            },
                          }}
                        >
                          <TableCell sx={{ borderBottom: `1px solid ${'var(--border)'}` }}>
                            <Box
                              sx={{
                                width: 40,
                                height: 40,
                                borderRadius: '8px',
                                background: getActivityColor(activity.type),
                                color: '#FFFFFF',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {getActivityIcon(activity.type)}
                            </Box>
                          </TableCell>
                          <TableCell sx={{ borderBottom: `1px solid ${'var(--border)'}` }}>
                            <Typography variant="body2" sx={{ color: 'var(--text)' }}>
                              {activityText(activity)}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ borderBottom: `1px solid ${'var(--border)'}` }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Avatar sx={{ width: 32, height: 32, bgcolor: 'var(--accent)' }}>
                                {activity.userName?.charAt(0) || 'U'}
                              </Avatar>
                              <Typography variant="body2" sx={{ color: 'var(--text)' }}>
                                {activity.userName || t('admin.userUnknown')}
                              </Typography>
                            </Box>
                          </TableCell>
                          <TableCell sx={{ borderBottom: `1px solid ${'var(--border)'}` }}>
                            <Typography variant="body2" sx={{ color: 'var(--text3)' }}>
                              {fmtActivityDate(activity.createdAt)}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                />
              ) : (
                <Box sx={{ textAlign: 'center', py: 4 }}>
                  <Typography variant="body1" sx={{ color: 'var(--text3)' }}>
                    {t('admin.noActivity')}
                  </Typography>
                </Box>
              )}
            </Card>
          </Grid>

          {/* System Overview */}
          <Grid item xs={12} lg={4}>
            <Card
              sx={{
                background: 'var(--card-glass)',
                border: `1px solid ${'var(--border)'}`,
                borderRadius: '8px',
                boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                  p: { xs: 2, sm: 3 },
                mb: 3,
              }}
            >
              <Typography variant="h6" fontWeight="bold" sx={{ color: 'var(--text)' }} gutterBottom>
                {t('admin.systemOverview')}
              </Typography>

              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 3 }}>
                <Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                    <Typography variant="body2" sx={{ color: 'var(--text3)' }}>
                      {t('admin.totalUsers')}
                    </Typography>
                    <Typography variant="body2" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                      {stats ? (stats.totalUsers ?? 0).toLocaleString() : '—'}
                    </Typography>
                  </Box>
                  {/* Полоса убрана: она была захардкожена в 100% и ничего не показывала.
                      Две полосы ниже считаются от этого числа как от базы. */}
                </Box>

                <Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                    <Typography variant="body2" sx={{ color: 'var(--text3)' }}>
                      {t('admin.activeLawyers')}
                    </Typography>
                    <Typography variant="body2" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                      {stats?.totalLawyers?.toLocaleString() || '0'}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      height: 4,
                      borderRadius: 2,
                      background: 'var(--canvas)',
                      overflow: 'hidden',
                    }}
                  >
                    <Box
                      sx={{
                        height: '100%',
                        width: stats?.totalUsers ? `${Math.round((stats.totalLawyers / stats.totalUsers) * 100)}%` : '0%',
                        background: axelionColors.warning,
                      }}
                    />
                  </Box>
                </Box>

                <Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                    <Typography variant="body2" sx={{ color: 'var(--text3)' }}>
                      {t('admin.consultations')}
                    </Typography>
                    <Typography variant="body2" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                      {stats?.activeConsultations?.toLocaleString() || '0'}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      height: 4,
                      borderRadius: 2,
                      background: 'var(--canvas)',
                      overflow: 'hidden',
                    }}
                  >
                    <Box
                      sx={{
                        height: '100%',
                        width: stats?.totalConsultations ? `${Math.round((stats.activeConsultations / stats.totalConsultations) * 100)}%` : '0%',
                        background: axelionColors.success,
                      }}
                    />
                  </Box>
                </Box>
              </Box>
            </Card>

            {/* System Health */}
            <Card
              sx={{
                background: 'var(--card-glass)',
                border: `1px solid ${'var(--border)'}`,
                borderRadius: '8px',
                boxShadow: '0 2px 6px rgba(26, 26, 26, 0.06)',
                  p: { xs: 2, sm: 3 },
              }}
            >
              <Typography variant="h6" fontWeight="bold" sx={{ color: 'var(--text)' }} gutterBottom>
                {t('admin.systemHealth')}
              </Typography>

              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 3 }}>
                {/* Статус выводится из фактического результата запросов этой страницы,
                    а не рисуется зелёным всегда: /admin/dashboard/stats ходит в БД,
                    поэтому его отказ — сигнал и по API, и по базе. */}
                {[
                  { label: t('admin.apiServer'), ok: !errors.stats && !errors.activity },
                  { label: t('admin.database'), ok: !errors.stats },
                ].map((system, index) => (
                  <Box
                    key={index}
                    sx={{
                      p: 2,
                      borderRadius: '8px',
                      background: 'var(--canvas)',
                      border: `1px solid ${'var(--border)'}`,
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                      <Box
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          bgcolor: system.ok ? axelionColors.success : axelionColors.error,
                        }}
                      />
                      <Typography variant="body2" fontWeight="bold" sx={{ color: 'var(--text)' }}>
                        {system.label}
                      </Typography>
                    </Box>
                    <Typography variant="caption" sx={{ color: system.ok ? axelionColors.success : axelionColors.error }}>
                      {system.ok ? t('admin.working') : t('admin.notResponding')}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Card>
          </Grid>
        </Grid>
      </Container>
    </GlassShell>
  );
};

export default AdminDashboardGlass;

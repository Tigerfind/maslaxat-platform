import React, { lazy, Suspense, useEffect, useRef } from 'react';
import api from './services/api';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { returnPath } from './utils/returnPath';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import { CssBaseline, Box } from '@mui/material';
import { QueryClient, QueryClientProvider } from 'react-query';
import { toast, ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import './styles/toast.css';

import store from './store/store';
import { initializeApp } from './store/slices/appSlice';
import { updateToken } from './store/slices/authSlice';
import { LanguageProvider, useTranslation } from './i18n';

// Components
import Layout from './components/Layout/Layout';
import GlobalCallListener from './components/Call/GlobalCallListener';
import AppLock from './components/Plan/AppLock';
import ProtectedRoute from './components/ProtectedRoute';
import LoadingSpinner from './components/UI/LoadingSpinner';
import ErrorBoundary from './components/ErrorBoundary';
import EmailVerificationBanner from './components/Auth/EmailVerificationBanner';
import PWAUpdatePrompt from './components/PWAUpdatePrompt';
import PWAInstallPrompt from './components/PWAInstallPrompt';
import ConnectivityStatus from './components/ConnectivityStatus';
import { forgetPerson } from './utils/forgetPerson';
import { axelionTheme } from './theme/axelionTheme';
import { CALL_RECORD_SHOWN } from './components/Call/callRecord';
import { callsAllowed, isNative, setAppIcon } from './utils/native';
import { isTelegram, showBack } from './utils/telegram';

// Pages
// В приложении экраны клиента и юриста лежат на телефоне: после первого экрана тихо подгружаем их по одному, чтобы переход не ждал загрузки.
// Админку, лендинг, звонки и т. п. не трогаем: их стили и код не нужны в кабинете
const loaders = [];
const page = (load) => { loaders.push(load); return lazy(load); };
const warmScreens = () => loaders.reduce((turn, load) => turn.then(() => new Promise((done) => setTimeout(done, 40))).then(() => load().catch(() => {})), Promise.resolve());
const LoginPage = page(() => import('./pages/Auth/LoginPage'));
const RegisterPage = page(() => import('./pages/Auth/RegisterPage'));
const WelcomePage = page(() => import('./pages/Auth/WelcomePage'));
const LinkedInCallbackPage = page(() => import('./pages/Auth/LinkedInCallbackPage'));
const GoogleAppPage = page(() => import('./pages/Auth/GoogleAppPage'));
const StartPage = page(() => import('./pages/Client/StartPage'));
const DashboardPageGlass = page(() => import('./pages/Dashboard/DashboardPageGlass'));
const LawyerDashboard = page(() => import('./pages/Lawyer/LawyerDashboardGlass'));
const LawyerSchedulePage = page(() => import('./pages/Lawyer/LawyerSchedulePage'));
const LawyerConsultationsPage = page(() => import('./pages/Lawyer/LawyerConsultationsPage'));
const LawyerAnalyticsPage = page(() => import('./pages/Lawyer/LawyerAnalyticsPage'));
const LawyerReviewsPage = page(() => import('./pages/Lawyer/LawyerReviewsPage'));
const LawyerProfileEditPage = page(() => import('./pages/Lawyer/LawyerProfileEditPage'));
const AdminDashboard = lazy(() => import('./pages/Admin/AdminDashboardGlass'));
const AIChatPageGlass = page(() => import('./pages/AI/AIChatPageGlass'));
const ConsultationsPageGlass = page(() => import('./pages/Consultations/ConsultationsPageGlass'));
const ConsultationDetailsPage = page(() => import('./pages/Consultations/ConsultationDetailsPage'));
const TranscriptPage = CALL_RECORD_SHOWN && page(() => import('./pages/Consultations/TranscriptPage'));
const VideoCallPage = lazy(() => import('./pages/Consultations/VideoCallPage'));
const ZoomMeetingPage = lazy(() => import('./pages/Consultations/ZoomMeetingPage'));
const ChatPage = page(() => import('./pages/Consultations/ChatPage'));
const LawyersPageGlass = page(() => import('./pages/Lawyers/LawyersPageGlass'));
const LawyerProfilePage = page(() => import('./pages/Lawyers/LawyerProfilePage'));
const DocumentsPageGlass = page(() => import('./pages/Documents/DocumentsPageGlass'));
const ProfilePageGlass = page(() => import('./pages/Profile/ProfilePageGlass'));
const SettingsPageGlass = page(() => import('./pages/Settings/SettingsPageGlass'));
const HelpPage = page(() => import('./pages/Help/HelpPage'));
const ForgotPasswordPage = page(() => import('./pages/Auth/ForgotPasswordPage'));
const ResetPasswordPage = page(() => import('./pages/Auth/ResetPasswordPage'));
const PromoLinkPage = page(() => import('./pages/Promo/PromoLinkPage'));
const SpecializationsPageGlass = lazy(() => import('./pages/Admin/SpecializationsPageGlass'));
const AdminLawyersPage = lazy(() => import('./pages/Admin/AdminLawyersPage'));
const AdminUsersPage = lazy(() => import('./pages/Admin/AdminUsersPage'));
const AdminPromosPage = lazy(() => import('./pages/Admin/AdminPromosPage'));
const AdminSubscriptionsPage = lazy(() => import('./pages/Admin/AdminSubscriptionsPage'));
const AdminSupportPage = lazy(() => import('./pages/Admin/AdminSupportPage'));
const AdminReviewsPage = lazy(() => import('./pages/Admin/AdminReviewsPage'));
const AdminFinancePage = lazy(() => import('./pages/Admin/AdminFinancePage'));
const AdminConsultationsPage = lazy(() => import('./pages/Admin/AdminConsultationsPage'));
const LawyerMattersPage = page(() => import('./pages/Lawyer/LawyerMattersPage'));
const CalcPage = page(() => import('./pages/Tools/CalcPage'));
const ComparePage = page(() => import('./pages/Tools/ComparePage'));
const LawyerDeadlinesPage = page(() => import('./pages/Lawyer/LawyerDeadlinesPage'));
const LawyerCasePage = page(() => import('./pages/Lawyer/LawyerCasePage'));
const LawyerMatterBoardPage = page(() => import('./pages/Lawyer/LawyerMatterBoardPage'));
const LawyerClientPage = page(() => import('./pages/Lawyer/LawyerClientPage'));
const LawyerClientsPage = page(() => import('./pages/Lawyer/LawyerClientsPage'));
const InvoicePage = page(() => import('./pages/Payments/InvoicePage'));
const PortfolioPage = page(() => import('./pages/Client/PortfolioPage'));
const PaymentsPageGlass = page(() => import('./pages/Payments/PaymentsPageGlass'));
const VerifyEmailPage = page(() => import('./pages/Auth/VerifyEmailPage'));
const TelegramPage = page(() => import('./pages/Auth/TelegramPage'));
const HomePage = lazy(() => import('./pages/Home/HomePage'));
const LegalPage = lazy(() => import('./pages/Legal/LegalPage'));
const DeleteAccountPage = lazy(() => import('./pages/Legal/DeleteAccountPage'));
const DesktopPage = lazy(() => import('./pages/Desktop/DesktopPage'));
const DesktopLinkPage = page(() => import('./pages/Desktop/DesktopLinkPage'));
const MyLawyersPage = page(() => import('./pages/Client/MyLawyersPage'));
const MessagesPage = page(() => import('./pages/Client/MessagesPage'));
const DeadlinesPage = page(() => import('./pages/Client/DeadlinesPage'));
const CasesPage = page(() => import('./pages/Client/CasesPage'));
const InvitePage = page(() => import('./pages/Invite/InvitePage'));
const DraftPage = page(() => import('./pages/Client/DraftPage'));
const CaseDetailsPage = page(() => import('./pages/Client/CaseDetailsPage'));
const CaseBoardPage = page(() => import('./pages/Client/CaseBoardPage'));
const GiftPage = lazy(() => import('./pages/Gift/GiftPage'));
const GiftRedeemPage = lazy(() => import('./pages/Gift/GiftPage').then((m) => ({ default: m.GiftRedeemPage })));

const theme = axelionTheme;

// Query client configuration
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000,
      cacheTime: 10 * 60 * 1000,
    },
  },
});

// Дело завели, переименовали или убрали в архив — меню слева показывает это сразу, а не через минуту
api.interceptors.response.use((res) => {
  if (res.config?.method !== 'get' && /\/client\/cases/.test(res.config?.url || '')) queryClient.invalidateQueries('menu');
  // оформили план или ввели промокод — бейдж, цвет и заставка подтягиваются сразу
  if (res.config?.method !== 'get' && /\/subscriptions\//.test(res.config?.url || '')) queryClient.invalidateQueries('plan');
  return res;
});

// Стрелка «назад» в шапке Telegram
const TelegramBack = () => {
  const location = useLocation();
  useEffect(() => { showBack(window.history.state?.idx > 0); }, [location]);
  return null;
};

// App content component
const AppContent = () => {
  const dispatch = useDispatch();
  const { t } = useTranslation();
  const { isAuthenticated, role } = useSelector((state) => state.auth);

  useEffect(() => {
    dispatch(initializeApp());
  }, [dispatch]);

  const wasIn = useRef(isAuthenticated);
  useEffect(() => {
    if (wasIn.current && !isAuthenticated) forgetPerson(queryClient);
    wasIn.current = isAuthenticated;
  }, [isAuthenticated]);

  // вошёл юрист — иконка на телефоне становится тёмной; вышел или вошёл клиент — светлой
  useEffect(() => { setAppIcon(isAuthenticated ? role : null); }, [isAuthenticated, role]);
  useEffect(() => { if (!isNative()) return undefined; const id = setTimeout(warmScreens, 2500); return () => clearTimeout(id); }, []);

  useEffect(() => {
    const syncToken = (event) => {
      if (event.key === 'token') dispatch(updateToken(event.newValue));
    };
    window.addEventListener('storage', syncToken);
    return () => window.removeEventListener('storage', syncToken);
  }, [dispatch]);

  // запрос к ИИ остановлен: человек отказался от обработки
  useEffect(() => {
    const say = () => toast.info(t('aiConsent.blocked'), { toastId: 'ai-off' });
    window.addEventListener('ai-consent:off', say);
    return () => window.removeEventListener('ai-consent:off', say);
  }, [t]);

  return (
    <Router>
      <a className="skip-link" href="#main-content">{t('pwa.skipToContent')}</a>
      <PWAUpdatePrompt />
      {isTelegram() && <TelegramBack />}
      <PWAInstallPrompt hasBottomNav={isAuthenticated} />
      <ConnectivityStatus hasBottomNav={isAuthenticated} />
      {isAuthenticated && callsAllowed() && <GlobalCallListener />}
      {isAuthenticated && <AppLock />}
      {isAuthenticated && <EmailVerificationBanner />}
      <div id="main-content" tabIndex="-1">
      <Suspense fallback={(
        <Box display="flex" justifyContent="center" alignItems="center" minHeight="100vh" bgcolor="var(--canvas)">
          <LoadingSpinner />
        </Box>
      )}>
        <Routes>
        <Route path="/" element={
          isAuthenticated ? <Navigate to="/start" /> : isNative() ? <Navigate to="/welcome" replace /> : <HomePage />
        } />

        <Route path="/login" element={!isAuthenticated ? <LoginPage /> : <Navigate to={returnPath() || '/start'} />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/welcome" element={isAuthenticated ? <Navigate to="/start" /> : <WelcomePage />} />
        <Route path="/tg" element={<TelegramPage />} />
        <Route path="/oauth/linkedin" element={<LinkedInCallbackPage />} />
        <Route path="/oauth/google-app" element={<GoogleAppPage />} />
        <Route path="/forgot-password" element={!isAuthenticated ? <ForgotPasswordPage /> : <Navigate to="/start" />} />
        <Route path="/reset-password" element={!isAuthenticated ? <ResetPasswordPage /> : <Navigate to="/start" />} />
        <Route path="/promo/:code" element={<PromoLinkPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/calculator" element={<CalcPage role="guest" />} />
        <Route path="/calculator/:court" element={<CalcPage role="guest" />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="/terms" element={<LegalPage documentType="terms" />} />
        <Route path="/privacy" element={<LegalPage documentType="privacy" />} />
        <Route path="/refund-policy" element={<LegalPage documentType="refund" />} />
        <Route path="/delete-account" element={<DeleteAccountPage />} />
        <Route path="/desktop" element={<DesktopPage />} />
        <Route path="/desktop/link" element={<ProtectedRoute allowedRoles={['client', 'lawyer']}><DesktopLinkPage /></ProtectedRoute>} />

        <Route element={
          <ProtectedRoute allowedRoles={['client']}>
            <Layout />
          </ProtectedRoute>
        }>
          <Route path="start" element={<StartPage />} />
          <Route path="dashboard" element={<DashboardPageGlass />} />
          <Route path="ai-chat" element={<AIChatPageGlass />} />
          <Route path="consultations" element={<ConsultationsPageGlass />} />
          <Route path="consultations/:consultationId" element={<ConsultationDetailsPage />} />
          <Route path="lawyers" element={<LawyersPageGlass />} />
          <Route path="lawyers/:lawyerId" element={<LawyerProfilePage />} />
          <Route path="documents" element={<DocumentsPageGlass />} />
          <Route path="draft" element={<DraftPage />} />
          <Route path="favorites" element={<Navigate to="/my-lawyers" replace />} />
          <Route path="my-lawyers" element={<MyLawyersPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="deadlines" element={<DeadlinesPage />} />
          <Route path="calc" element={<CalcPage />} />
          <Route path="compare" element={<ComparePage />} />
          <Route path="cases" element={<CasesPage />} />
          <Route path="cases/:caseId" element={<CaseDetailsPage />} />
          <Route path="cases/:caseId/board" element={<CaseBoardPage />} />
          <Route path="case-chain" element={<CaseBoardPage />} />
          <Route path="portfolio" element={<PortfolioPage />} />
          <Route path="payments" element={<PaymentsPageGlass />} />
          <Route path="profile" element={<ProfilePageGlass />} />
          {/* в приложении из магазинов подарок подписки только через встроенную покупку (App Store 3.1.1, Google Play Billing) — экрана нет */}
          <Route path="gift" element={isNative() ? <Navigate to="/start" replace /> : <GiftPage />} />
          <Route path="gift/:code" element={isNative() ? <Navigate to="/start" replace /> : <GiftRedeemPage />} />
        </Route>

        {/* Video call — accessible to both client and lawyer, fullscreen (no Layout) */}
        <Route path="/consultations/video/:consultationId" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer']}>
            {callsAllowed() ? <VideoCallPage /> : <Navigate to="/consultations" replace />}
          </ProtectedRoute>
        } />
        <Route path="/consultations/zoom/:consultationId" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer']}>
            {callsAllowed() ? <ZoomMeetingPage /> : <Navigate to="/consultations" replace />}
          </ProtectedRoute>
        } />

        {/* Chat — accessible to both client and lawyer */}
        <Route path="/consultations/chat/:consultationId" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer']}>
            <ChatPage />
          </ProtectedRoute>
        } />

        {/* Settings & Help — доступны всем авторизованным ролям (свой GlassShell-каркас) */}
        <Route path="/settings" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer', 'admin']}>
            <div className="page-in"><SettingsPageGlass /></div>
          </ProtectedRoute>
        } />
        <Route path="/help" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer', 'admin']}>
            <div className="page-in"><HelpPage /></div>
          </ProtectedRoute>
        } />

        <Route path="/lawyer/dashboard" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerDashboard />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/consultations" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerConsultationsPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/ai" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <AIChatPageGlass role="lawyer" />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/matters" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerMattersPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/deadlines" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerDeadlinesPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/templates" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <DraftPage role="lawyer" />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/compare" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <ComparePage role="lawyer" />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/calc" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <CalcPage role="lawyer" />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/clients" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerClientsPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/clients/:id" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerClientPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/matters/:id/board" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerMatterBoardPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/matters/:id/case" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerCasePage />
          </ProtectedRoute>
        } />
        <Route path="/consultations/:consultationId/transcript" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer']}>
            {CALL_RECORD_SHOWN ? <TranscriptPage /> : <Navigate to={role === 'lawyer' ? '/lawyer/consultations' : '/consultations'} replace />}
          </ProtectedRoute>
        } />
        <Route path="/invoices/:invoiceId" element={
          <ProtectedRoute allowedRoles={['client', 'lawyer']}>
            <InvoicePage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/schedule" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerSchedulePage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/analytics" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerAnalyticsPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/profile/edit" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerProfileEditPage />
          </ProtectedRoute>
        } />
        <Route path="/lawyer/reviews" element={
          <ProtectedRoute allowedRoles={['lawyer']}>
            <LawyerReviewsPage />
          </ProtectedRoute>
        } />

        <Route path="/admin/dashboard" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminDashboard />
          </ProtectedRoute>
        } />
        <Route path="/admin/specializations" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <SpecializationsPageGlass />
          </ProtectedRoute>
        } />
        <Route path="/admin/lawyers" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminLawyersPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/users" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminUsersPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/promos" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminPromosPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/subscriptions" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminSubscriptionsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/support" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminSupportPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/finance" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminFinancePage />
          </ProtectedRoute>
        } />
        <Route path="/admin/consultations" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminConsultationsPage />
          </ProtectedRoute>
        } />
        <Route path="/admin/reviews" element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminReviewsPage />
          </ProtectedRoute>
        } />

        <Route path="*" element={
          isAuthenticated ? <Navigate to="/start" /> : <Navigate to="/login" />
        } />
        </Routes>
      </Suspense>
      </div>
    </Router>
  );
};

// Main App component
function App() {
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <ThemeProvider theme={theme}>
            <CssBaseline />
            <ErrorBoundary>
              <AppContent />
            </ErrorBoundary>
            <ToastContainer
              position="top-right"
              autoClose={4000}
              hideProgressBar={false}
              newestOnTop
              closeOnClick
              rtl={false}
              pauseOnFocusLoss
              draggable
              pauseOnHover
              theme="dark"
              toastStyle={{
                background: 'linear-gradient(150deg, #241F1A, #332B22)',
                color: '#F1E7D8',
                borderRadius: '15px',
                boxShadow: '0 14px 34px rgba(0, 0, 0, 0.34)',
                border: '1px solid rgba(201, 169, 128, 0.22)',
                fontFamily: '"Inter", sans-serif',
              }}
            />
          </ThemeProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </Provider>
  );
}

export default App;

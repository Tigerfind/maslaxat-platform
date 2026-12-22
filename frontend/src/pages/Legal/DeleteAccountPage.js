import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Box, Container, Typography } from '@mui/material';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { tokenColors as C } from '../../theme/tokenColors';
import useCabinetLook from '../../hooks/useCabinetLook';
import Logo from '../../components/Brand/Logo';
import { useTranslation } from '../../i18n';
import { rememberPath } from '../../utils/returnPath';
import './legal.css';

/** Открытая страница удаления аккаунта (Google Play требует веб-ссылку): как удалить, срок и что храним. */
export default function DeleteAccountPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const signedIn = useSelector((s) => s.auth?.isAuthenticated);
  useCabinetLook();
  const go = () => { if (!signedIn) rememberPath('/settings'); navigate(signedIn ? '/settings' : '/login'); };
  const line = { color: C.textSecondary, lineHeight: 1.75, mb: 2 };
  return (
    <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))' }}>
      <Box component="header" sx={{ borderBottom: `1px solid ${C.borderLight}` }}>
        <Container maxWidth="md" sx={{ py: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box component="a" href="/" aria-label="eMaslaXat" onClick={(e) => { e.preventDefault(); navigate('/'); }} sx={{ display: 'flex' }}><Logo height={30} /></Box>
          <LanguageSwitcher variant="dropdown" />
        </Container>
      </Box>
      <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
        <Box className="auth-sheet" sx={{ p: { xs: 3, md: 6 } }}>
          <Typography variant="h3" sx={{ fontSize: { xs: 26, md: 38 }, fontWeight: 600, color: C.textDark, mb: 3 }}>{t('erasePage.title')}</Typography>
          <Typography sx={{ ...line, color: C.textDark }}>{t('erasePage.lead')}</Typography>
          <ol style={{ margin: '0 0 24px', paddingLeft: 20, color: C.textSecondary, lineHeight: 1.75 }}>
            <li>{t('erasePage.app')}</li>
            <li>{t('erasePage.site')}</li>
          </ol>
          <button type="button" onClick={go} style={{ minHeight: 48, padding: '0 28px', marginBottom: 28, border: 0, borderRadius: 24, font: 'inherit', fontSize: 16, fontWeight: 600, color: 'var(--on-accent)', background: 'var(--accent)', cursor: 'pointer' }}>{t('erasePage.go')}</button>
          <Typography sx={line}>{t('erasePage.what')}</Typography>
          <Typography sx={line}>{t('erasePage.mail')}</Typography>
        </Box>
      </Container>
    </Box>
  );
}

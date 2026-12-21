import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Typography, TextField, Button, Container, Alert } from '@mui/material';
import { ArrowBack, Email } from '../../components/UI/iconSet';
import { tokenColors as axelionColors } from '../../theme/tokenColors';
import useCabinetLook from '../../hooks/useCabinetLook';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';

const ForgotPasswordPage = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  useCabinetLook();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  // Без почты на сервере письмо не уйдёт: говорим об этом сразу, а не после ввода адреса
  const [emailOff, setEmailOff] = useState(false);
  useEffect(() => { api.get('/system/capabilities').then(({ data }) => setEmailOff(data?.email === false)).catch(() => {}); }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;

    setLoading(true);
    setError('');
    try {
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || t('authFlow.error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))', display: 'flex', alignItems: 'center' }}>
      <Container maxWidth="sm">
        <Box className="auth-sheet" sx={{ p: { xs: 3, md: 5 } }}>
          <Box sx={{ textAlign: 'center', mb: 4 }}>
            <Logo height={36} light style={{ margin: '0 auto 12px' }} />
            <Typography sx={{ fontWeight: 400, fontSize: '1.1rem', letterSpacing: 0, color: axelionColors.textDark, textTransform: 'none' }}>
              {t('authFlow.forgotTitle')}
            </Typography>
          </Box>

          {emailOff && !sent ? (
            <Box sx={{ textAlign: 'center' }}>
              <Typography sx={{ color: axelionColors.textDark, mb: 3, fontSize: '0.95rem', lineHeight: 1.6 }}>{t('authFlow.emailOff')}</Typography>
              <Button startIcon={<ArrowBack />} onClick={() => navigate('/login')} sx={{ color: axelionColors.gold, textTransform: 'none' }}>
                {t('authFlow.backToLogin')}
              </Button>
            </Box>
          ) : sent ? (
            <Box sx={{ textAlign: 'center' }}>
              <Email sx={{ fontSize: 64, color: axelionColors.gold, mb: 2, opacity: 0.6 }} />
              <Typography sx={{ color: axelionColors.textDark, mb: 1, fontWeight: 500 }}>
                {t('authFlow.sentTitle')}
              </Typography>
              <Typography sx={{ color: axelionColors.textMuted, mb: 3, fontSize: '0.9rem' }}>
                {t('authFlow.sentText')}
              </Typography>
              <Button
                onClick={() => navigate('/login')}
                sx={{ color: axelionColors.gold, textTransform: 'none' }}
              >
                {t('authFlow.backToLogin')}
              </Button>
            </Box>
          ) : (
            <form onSubmit={handleSubmit}>
              <Typography sx={{ color: axelionColors.textMuted, mb: 3, fontSize: '0.9rem' }}>
                {t('authFlow.forgotIntro')}
              </Typography>

              {error && <Alert severity="error" sx={{ mb: 2, borderRadius: '8px' }}>{error}</Alert>}

              <TextField
                fullWidth
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                sx={{ mb: 3 }}
              />

              <Button
                type="submit"
                fullWidth
                variant="contained"
                disabled={loading || !email.trim()}
                sx={{
                  bgcolor: axelionColors.gold,
                  color: 'var(--on-accent)',
                  py: 1.5,
                  borderRadius: '8px',
                  textTransform: 'none',
                  letterSpacing: 0,
                  fontWeight: 500,
                  boxShadow: 'none',
                  mb: 2,
                  '&:hover': { bgcolor: axelionColors.goldDark, boxShadow: 'none' },
                }}
              >
                {loading ? t('authFlow.sending') : t('authFlow.sendLink')}
              </Button>

              <Button
                startIcon={<ArrowBack />}
                onClick={() => navigate('/login')}
                fullWidth
                sx={{ color: axelionColors.textMuted, textTransform: 'none' }}
              >
                {t('authFlow.backToLogin')}
              </Button>
            </form>
          )}
        </Box>
      </Container>
    </Box>
  );
};

export default ForgotPasswordPage;

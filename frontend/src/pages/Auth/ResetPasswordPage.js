import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Typography, TextField, Button, Container, Alert } from '@mui/material';
import { CheckCircle } from '../../components/UI/iconSet';
import { tokenColors as axelionColors } from '../../theme/tokenColors';
import useCabinetLook from '../../hooks/useCabinetLook';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';

const ResetPasswordPage = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  useCabinetLook();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 8) {
      setError(t('authFlow.pwMin'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('authFlow.pwMismatch'));
      return;
    }

    setLoading(true);
    setError('');
    try {
      await api.post('/auth/reset-password', { token, password });
      setSuccess(true);
    } catch (err) {
      setError(err.response?.data?.error || t('authFlow.error'));
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))', display: 'flex', alignItems: 'center' }}>
        <Container maxWidth="sm">
          <Box className="auth-sheet" sx={{ p: 5, textAlign: 'center' }}>
            <Typography sx={{ color: axelionColors.error, mb: 2 }}>
              {t('authFlow.resetInvalid')}
            </Typography>
            <Button onClick={() => navigate('/forgot-password')} sx={{ color: axelionColors.gold, textTransform: 'none' }}>
              {t('authFlow.requestNew')}
            </Button>
          </Box>
        </Container>
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))', display: 'flex', alignItems: 'center' }}>
      <Container maxWidth="sm">
        <Box className="auth-sheet" sx={{ p: { xs: 3, md: 5 } }}>
          <Box sx={{ textAlign: 'center', mb: 4 }}>
            <Logo height={36} light style={{ margin: '0 auto 12px' }} />
            <Typography sx={{ fontWeight: 400, fontSize: '1.1rem', letterSpacing: 0, color: axelionColors.textDark, textTransform: 'none' }}>
              {t('authFlow.resetTitle')}
            </Typography>
          </Box>

          {success ? (
            <Box sx={{ textAlign: 'center' }}>
              <CheckCircle sx={{ fontSize: 64, color: axelionColors.success, mb: 2 }} />
              <Typography sx={{ color: axelionColors.textDark, mb: 1, fontWeight: 500 }}>
                {t('authFlow.resetDoneTitle')}
              </Typography>
              <Typography sx={{ color: axelionColors.textMuted, mb: 3, fontSize: '0.9rem' }}>
                {t('authFlow.resetDoneText')}
              </Typography>
              <Button
                variant="contained"
                onClick={() => navigate('/login')}
                sx={{
                  bgcolor: axelionColors.gold,
                  color: 'var(--on-accent)',
                  px: 4,
                  borderRadius: '8px',
                  textTransform: 'none',
                  letterSpacing: 0,
                  boxShadow: 'none',
                  '&:hover': { bgcolor: axelionColors.goldDark, boxShadow: 'none' },
                }}
              >
                {t('authFlow.login')}
              </Button>
            </Box>
          ) : (
            <form onSubmit={handleSubmit}>
              {error && <Alert severity="error" sx={{ mb: 2, borderRadius: '8px' }}>{error}</Alert>}

              <TextField
                fullWidth
                label={t('authFlow.newPassword')}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                sx={{ mb: 2 }}
              />

              <TextField
                fullWidth
                label={t('authFlow.confirmPassword')}
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                sx={{ mb: 3 }}
              />

              <Button
                type="submit"
                fullWidth
                variant="contained"
                disabled={loading}
                sx={{
                  bgcolor: axelionColors.gold,
                  color: 'var(--on-accent)',
                  py: 1.5,
                  borderRadius: '8px',
                  textTransform: 'none',
                  letterSpacing: 0,
                  fontWeight: 500,
                  boxShadow: 'none',
                  '&:hover': { bgcolor: axelionColors.goldDark, boxShadow: 'none' },
                }}
              >
                {loading ? t('authFlow.saving') : t('authFlow.savePassword')}
              </Button>
            </form>
          )}
        </Box>
      </Container>
    </Box>
  );
};

export default ResetPasswordPage;

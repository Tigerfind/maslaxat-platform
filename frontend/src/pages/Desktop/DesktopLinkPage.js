import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import { Box, Container, Typography } from '@mui/material';
import { tokenColors as C } from '../../theme/tokenColors';
import useCabinetLook from '../../hooks/useCabinetLook';
import Logo from '../../components/Brand/Logo';
import { latinize } from '../../utils/uzLatin';
import { useTranslation } from '../../i18n';
import api from '../../services/api';

const TEXT = {
  ru: {
    title: 'Вход в программу на компьютере',
    check: 'Сверьте код с окном программы. Совпадает — подтвердите. Вы ничего не открывали на компьютере — закройте страницу.',
    yes: 'Да, войти в программу', wait: 'Подтверждаем…',
    done: 'Готово. Вернитесь в программу: вход уже там. Эту вкладку можно закрыть.',
    noCode: 'Откройте эту страницу из программы: кнопка «Войти через браузер».',
    notLawyer: 'Программа для компьютера — для юристов. Войдите на сайт аккаунтом юриста.',
    failed: 'Не получилось. Проверьте связь и нажмите ещё раз.',
  },
  uz: {
    title: 'Компьютердаги дастурга кириш',
    check: 'Кодни дастур ойнаси билан солиштиринг. Мос келса, тасдиқланг. Компьютерда ҳеч нарса очмаган бўлсангиз, саҳифани ёпинг.',
    yes: 'Ҳа, дастурга кириш', wait: 'Тасдиқланмоқда…',
    done: 'Тайёр. Дастурга қайтинг: кириш у ерда. Бу вкладкани ёпиш мумкин.',
    noCode: 'Бу саҳифани дастурдан очинг: «Браузер орқали кириш» тугмаси.',
    notLawyer: 'Компьютер дастури юристлар учун. Сайтга юрист аккаунти билан киринг.',
    failed: 'Бўлмади. Алоқани текширинг ва яна босинг.',
  },
  en: {
    title: 'Sign in to the desktop app',
    check: 'Compare the code with the app window. If it matches, confirm. If you did not open anything on your computer, close this page.',
    yes: 'Yes, sign in to the app', wait: 'Confirming…',
    done: 'Done. Go back to the app: you are signed in there. You can close this tab.',
    noCode: 'Open this page from the app: the “Sign in with the browser” button.',
    notLawyer: 'The desktop app is for lawyers. Sign in to the site with a lawyer account.',
    failed: 'That did not work. Check the connection and try again.',
  },
};

/** Код из адреса: только буквы и цифры кода, вида ABCD-EFGH. */
export const codeOf = (raw = '') => {
  const clean = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : '';
};

const DesktopLinkPage = () => {
  const { language, latin } = useTranslation();
  useCabinetLook();
  const t = latin ? latinize(TEXT.uz) : (TEXT[language] || TEXT.ru);
  const role = useSelector((s) => s.auth.role || s.auth.user?.role);
  const code = codeOf(useSearchParams()[0].get('code'));
  const [step, setStep] = useState('ask'); // ask | wait | done
  const [error, setError] = useState('');

  const approve = async () => {
    setStep('wait'); setError('');
    try {
      await api.post('/auth/desktop/approve', { code });
      setStep('done');
    } catch (e) {
      setStep('ask');
      setError(e.response?.data?.error || t.failed); // код устарел, уже использован или не юрист: сервер объясняет сам
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))' }}>
      <Container maxWidth="sm" sx={{ py: { xs: 5, md: 10 } }}>
        <Box sx={{ display: 'flex', mb: 3 }}><Logo height={30} /></Box>
        <Box className="auth-sheet" sx={{ p: { xs: 3, md: 5 } }} aria-live="polite">
          <Typography component="h1" sx={{ fontSize: { xs: 24, md: 30 }, fontWeight: 600, color: C.textDark, lineHeight: 1.2 }}>{t.title}</Typography>
          {!code && <Typography sx={{ color: C.textSecondary, mt: 2, lineHeight: 1.6 }}>{t.noCode}</Typography>}
          {code && role !== 'lawyer' && <Typography sx={{ color: C.textSecondary, mt: 2, lineHeight: 1.6 }}>{t.notLawyer}</Typography>}
          {code && role === 'lawyer' && (
            <>
              <Typography sx={{ mt: 3, font: '500 34px/1.2 ui-monospace, "SF Mono", Menlo, Consolas, monospace', letterSpacing: '.08em', color: C.textDark }}>{code}</Typography>
              {step === 'done' ? (
                <Typography sx={{ color: C.textDark, mt: 2, lineHeight: 1.6 }}>{t.done}</Typography>
              ) : (
                <>
                  <Typography sx={{ color: C.textSecondary, mt: 1.5, lineHeight: 1.6 }}>{t.check}</Typography>
                  {error && <Typography role="alert" sx={{ color: 'var(--danger, #974B4B)', mt: 2 }}>{error}</Typography>}
                  <Box component="button" type="button" onClick={approve} disabled={step === 'wait'}
                    sx={{ mt: 3, px: 3.5, py: 1.5, border: 0, borderRadius: '14px', bgcolor: 'var(--accent)', color: 'var(--on-accent, #fff)', font: 'inherit', fontWeight: 600, fontSize: 16, cursor: 'pointer', '&:hover': { bgcolor: 'var(--accent-dark)' }, '&:disabled': { opacity: 0.6, cursor: 'default' }, '&:focus-visible': { outline: '2px solid var(--accent-dark)', outlineOffset: 3 } }}>
                    {step === 'wait' ? t.wait : t.yes}
                  </Box>
                </>
              )}
            </>
          )}
        </Box>
      </Container>
    </Box>
  );
};

export default DesktopLinkPage;

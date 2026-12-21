import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Container, Typography } from '@mui/material';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { tokenColors as C } from '../../theme/tokenColors';
import useCabinetLook from '../../hooks/useCabinetLook';
import Logo from '../../components/Brand/Logo';
import { latinize } from '../../utils/uzLatin';
import { useTranslation } from '../../i18n';
import { QRCodeSVG } from 'qrcode.react';

const TEXT = {
  ru: {
    title: 'eMaslaXat на компьютере',
    lead: 'Таймер по делам в углу экрана — без открытой вкладки браузера.',
    get: { mac: 'Скачать для Mac', macIntel: 'Скачать для Mac на Intel', win: 'Скачать для Windows' },
    other: 'Другие сборки', names: { mac: 'Mac на Apple-чипе', macIntel: 'Mac на Intel', win: 'Windows' },
    version: 'Версия {v}', soon: 'Ссылки на загрузку появятся здесь совсем скоро.',
    phone: 'Программа ставится на Mac или Windows. Откройте эту страницу на компьютере.',
    can: [
      'Таймер идёт по выбранному делу и встаёт сам, когда вы отошли от компьютера.',
      'На время видеоконсультации таймер ждёт, звонок записывается в дело клиента один раз.',
      'Пока программа запущена, звонок клиента и новое сообщение приходят и при закрытом сайте.',
    ],
    first: 'Первый запуск',
    firstMac: 'Mac: откройте файл и перетащите eMaslaXat в «Программы». Программа подписана и проверена Apple.',
    firstWin: 'Windows: если появится синее окно «Windows защитила ваш компьютер», нажмите «Подробнее», затем «Выполнить в любом случае».',
    qr: 'eMaslaXat на телефоне: наведите камеру — откроется сайт, его можно добавить на экран «Домой».',
    need: 'Нужно: macOS 12 или новее, Windows 10 или 11 (64-бит). Вход — через браузер (Google, Telegram или пароль) или почтой и паролем юриста eMaslaXat.',
  },
  uz: {
    title: 'eMaslaXat компьютерда',
    lead: 'Ишлар бўйича таймер экран бурчагида — браузер вкладкаси очмасдан.',
    get: { mac: 'Mac учун юклаб олиш', macIntel: 'Intel’ли Mac учун юклаб олиш', win: 'Windows учун юклаб олиш' },
    other: 'Бошқа версиялар', names: { mac: 'Apple чипли Mac', macIntel: 'Intel’ли Mac', win: 'Windows' },
    version: 'Версия {v}', soon: 'Юклаб олиш ҳаволалари шу ерда тез орада пайдо бўлади.',
    phone: 'Дастур Mac ёки Windows’га ўрнатилади. Бу саҳифани компьютерда очинг.',
    can: [
      'Таймер танланган иш бўйича юради ва компьютердан узоқлашсангиз ўзи тўхтайди.',
      'Видеоконсультация вақтида таймер кутади, қўнғироқ мижоз ишига бир марта ёзилади.',
      'Дастур ишлаб турганда мижоз қўнғироғи ва янги хабар сайт ёпиқ бўлса ҳам келади.',
    ],
    first: 'Биринчи ишга тушириш',
    firstMac: 'Mac: файлни очинг ва eMaslaXat’ни «Программы» (Applications) папкасига судраб ўтказинг. Дастур имзоланган ва Apple томонидан текширилган.',
    firstWin: 'Windows: «Windows компьютерингизни ҳимоя қилди» деган кўк ойна чиқса, «Подробнее», кейин «Выполнить в любом случае» тугмасини босинг.',
    qr: 'eMaslaXat телефонда: камерани йўналтиринг — сайт очилади, уни «Бош экран»га қўшиш мумкин.',
    need: 'Керак: macOS 12 ёки янгироқ, Windows 10 ёки 11 (64-бит). Кириш — браузер орқали (Google, Telegram ёки парол) ёки eMaslaXat юристининг почтаси ва пароли билан.',
  },
  en: {
    title: 'eMaslaXat for desktop',
    lead: 'Your matter timer in the corner of the screen — no browser tab needed.',
    get: { mac: 'Download for Mac', macIntel: 'Download for Intel Mac', win: 'Download for Windows' },
    other: 'Other builds', names: { mac: 'Mac with Apple chip', macIntel: 'Intel Mac', win: 'Windows' },
    version: 'Version {v}', soon: 'Download links will appear here very soon.',
    phone: 'The app installs on a Mac or a Windows PC. Open this page on your computer.',
    can: [
      'The timer runs on the chosen matter and pauses by itself when you step away.',
      'During a video consultation the timer waits; the call is recorded in the client’s matter once.',
      'While the app is running, client calls and new messages reach you even with the website closed.',
    ],
    first: 'First launch',
    firstMac: 'Mac: open the file and drag eMaslaXat to Applications. The app is signed and notarized by Apple.',
    firstWin: 'Windows: if a blue “Windows protected your PC” window appears, click “More info”, then “Run anyway”.',
    qr: 'eMaslaXat on your phone: point the camera — the site opens, and you can add it to the Home screen.',
    need: 'Requires macOS 12 or later, Windows 10 or 11 (64-bit). Sign in through the browser (Google, Telegram or password) or with your eMaslaXat lawyer email and password.',
  },
};

const BUILDS = ['mac', 'macIntel', 'win'];

/** Какой компьютер: 'mac' | 'macIntel' | 'win' | null (телефон и прочее). На Mac без подсказки браузера — Apple-чип: таких большинство, Intel — ссылкой рядом. */
export const pickBuild = ({ userAgent = '', platform = '', mobile = false, arch = '' } = {}) => {
  if (mobile || /iPhone|iPad|Android/i.test(userAgent)) return null;
  if (/Win/i.test(platform) || /Windows/i.test(userAgent)) return 'win';
  if (/Mac/i.test(platform) || /Macintosh/i.test(userAgent)) return /x86/i.test(arch) ? 'macIntel' : 'mac';
  return null;
};

const thisComputer = async () => {
  const ua = navigator.userAgentData;
  // архитектуру отдают только браузеры на Chromium; Safari и Firefox — нет
  const arch = ua?.getHighEntropyValues ? (await ua.getHighEntropyValues(['architecture']).catch(() => ({}))).architecture : '';
  return pickBuild({ userAgent: navigator.userAgent, platform: ua?.platform || navigator.platform, mobile: ua?.mobile, arch });
};

const linkSx = { color: 'var(--accent-dark)', textUnderlineOffset: 3 };

const DesktopPage = () => {
  const navigate = useNavigate();
  const { language, latin } = useTranslation();
  useCabinetLook();
  const t = latin ? latinize(TEXT.uz) : (TEXT[language] || TEXT.ru);
  const [info, setInfo] = useState(undefined); // undefined — грузим, null — файла нет
  const [mine, setMine] = useState(undefined);

  useEffect(() => {
    let live = true;
    fetch('/desktop/latest.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null) // без файла сайт отдаёт свою страницу: json не разберётся
      .then((data) => { if (live) setInfo(data && BUILDS.some((b) => data[b]) ? data : null); });
    thisComputer().then((b) => { if (live) setMine(b); });
    return () => { live = false; };
  }, []);

  const ready = info !== undefined && mine !== undefined;
  const main = ready && info && mine && info[mine] ? mine : null;
  const others = info ? BUILDS.filter((b) => b !== main && info[b]) : [];

  return (
    <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))' }}>
      <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 5, backdropFilter: 'blur(18px)', bgcolor: 'color-mix(in srgb, var(--canvas) 72%, transparent)', borderBottom: `1px solid ${C.borderLight}` }}>
        <Container maxWidth="md" sx={{ py: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box component="a" href="/" aria-label="eMaslaXat" onClick={(e) => { e.preventDefault(); navigate('/'); }} sx={{ display: 'flex' }}><Logo height={30} /></Box>
          <LanguageSwitcher variant="dropdown" />
        </Container>
      </Box>
      <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
        <Box className="auth-sheet" sx={{ p: { xs: 3, md: 6 } }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 2, md: 2.5 } }}>
            {/* та же иконка, что у программы в Dock и на панели задач — человек узнает её после установки */}
            <Box component="img" src="/desktop/icon.png" alt="" sx={{ width: { xs: 56, md: 72 }, height: { xs: 56, md: 72 }, flexShrink: 0, filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.12))' }} />
            <Typography component="h1" sx={{ fontSize: { xs: 28, md: 40 }, fontWeight: 600, color: C.textDark, lineHeight: 1.15 }}>{t.title}</Typography>
          </Box>
          <Typography sx={{ color: C.textSecondary, fontSize: { xs: 16, md: 18 }, lineHeight: 1.6, mt: 1.5, maxWidth: 560 }}>{t.lead}</Typography>

          <Box sx={{ mt: 4, display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 3 }}>
          <Box sx={{ minHeight: 72 }} aria-live="polite">
            {ready && main && (
              <>
                <Box component="a" href={info[main]} download sx={{ display: 'inline-flex', alignItems: 'center', px: 3.5, py: 1.6, borderRadius: '14px', bgcolor: 'var(--accent)', color: 'var(--on-accent, #fff)', fontWeight: 600, fontSize: 17, textDecoration: 'none', '&:hover': { bgcolor: 'var(--accent-dark)' }, '&:focus-visible': { outline: '2px solid var(--accent-dark)', outlineOffset: 3 } }}>
                  {t.get[main]}
                </Box>
                <Typography sx={{ color: C.textMuted, fontSize: 13, mt: 1 }}>{t.version.replace('{v}', info.version)} · {t.names[main]}</Typography>
              </>
            )}
            {ready && !info && <Typography sx={{ color: C.textSecondary }}>{t.soon}</Typography>}
            {ready && info && !main && mine === null && <Typography sx={{ color: C.textSecondary }}>{t.phone}</Typography>}
            {ready && others.length > 0 && (
              <Typography sx={{ color: C.textMuted, fontSize: 14, mt: main ? 2 : 1.5 }}>
                {t.other}: {others.map((b, i) => (
                  <React.Fragment key={b}>{i > 0 && ' · '}<Box component="a" href={info[b]} download sx={linkSx}>{t.names[b]}</Box></React.Fragment>
                ))}
              </Typography>
            )}
          </Box>
          {/* на компьютере — QR, чтобы открыть eMaslaXat на телефоне, не набирая адрес */}
          {mine && (
            <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 1.5, maxWidth: 300 }}>
              <Box sx={{ p: 1, bgcolor: '#fff', borderRadius: '12px', border: `1px solid ${C.borderLight}`, lineHeight: 0 }}>
                <QRCodeSVG value={`${window.location.origin}/`} size={96} fgColor="#1F1E1C" level="M" />
              </Box>
              <Typography sx={{ color: C.textMuted, fontSize: 13, lineHeight: 1.5 }}>{t.qr}</Typography>
            </Box>
          )}
          </Box>

          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: '40px 0 0', borderTop: `1px solid ${C.borderLight}` }}>
            {t.can.map((line) => (
              // ромб — тот же знак, что у выбора роли при регистрации
              <Box component="li" key={line} sx={{ position: 'relative', py: 1.75, pl: 3.25, borderBottom: `1px solid ${C.borderLight}`, color: C.textSecondary, lineHeight: 1.6, '&::before': { content: '""', position: 'absolute', left: 3, top: 22, width: 9, height: 9, border: '1.5px solid var(--accent)', transform: 'rotate(45deg)' } }}>{line}</Box>
            ))}
          </Box>

          <Typography component="h2" sx={{ fontSize: 18, fontWeight: 500, color: C.textDark, mt: 5, mb: 1 }}>{t.first}</Typography>
          <Typography sx={{ color: C.textSecondary, lineHeight: 1.7 }}>{t.firstMac}</Typography>
          <Typography sx={{ color: C.textSecondary, lineHeight: 1.7, mt: 1 }}>{t.firstWin}</Typography>
          <Typography sx={{ color: C.textMuted, fontSize: 13, lineHeight: 1.6, mt: 3 }}>{t.need}</Typography>
        </Box>
      </Container>
    </Box>
  );
};

export default DesktopPage;

import React from 'react';
import { useQuery } from 'react-query';
import { GuestFrame } from '../Tools/CalcPage';
import { goldBtn, ghostBtn } from '../../components/Client/caseUi';
import { useTranslation } from '../../i18n';

// Браузер не говорит честно, какой процессор у Mac (Safari пишет Intel и на Apple-чипе), поэтому на Mac две кнопки, а не угадывание
export const systemOf = (nav = typeof navigator === 'undefined' ? {} : navigator) => {
  const p = `${nav.userAgentData?.platform || ''} ${nav.platform || ''} ${nav.userAgent || ''}`;
  if (/iPhone|iPad|Android/i.test(p)) return 'phone';
  if (/Mac/i.test(p)) return 'mac';
  if (/Win/i.test(p)) return 'win';
  return 'other';
};

const loadLatest = () => fetch('/desktop/latest.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
const link = { color: 'var(--accent)', textDecoration: 'underline', textUnderlineOffset: 3 };
const note = { margin: '10px 0 0', fontSize: 13, lineHeight: 1.55, color: 'var(--text2)' };

/** Программа юриста для Mac и Windows: одна кнопка под систему посетителя, остальные сборки строкой ниже. */
const DesktopPage = () => {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useQuery('desktop-latest', loadLatest, { staleTime: 300000, retry: 1 });
  const sys = systemOf();
  const files = data && { mac: data.mac, macIntel: data.macIntel, win: data.win };
  const ready = files && (files.mac || files.win);
  const others = ready && [
    sys !== 'mac' && files.mac && [files.mac, t('desktop.macArm')],
    sys !== 'mac' && files.macIntel && [files.macIntel, t('desktop.macIntel')],
    sys !== 'win' && files.win && [files.win, t('desktop.win')],
  ].filter(Boolean);

  return (
    <GuestFrame title={t('desktop.title')} subtitle={t('desktop.subtitle')}>
      <section style={{ maxWidth: 760, margin: '0 auto' }} aria-busy={isLoading}>
        {isLoading && <p style={note}>{t('common.loading')}</p>}
        {(isError || (data !== undefined && !ready)) && <p style={note}>{t('desktop.none')}</p>}
        {ready && (
          <>
            {sys === 'mac' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {files.mac && <a href={files.mac} style={{ ...goldBtn, textDecoration: 'none' }}>{t('desktop.macArm')}</a>}
                {files.macIntel && <a href={files.macIntel} style={{ ...ghostBtn, textDecoration: 'none' }}>{t('desktop.macIntel')}</a>}
              </div>
            )}
            {sys === 'win' && files.win && <a href={files.win} style={{ ...goldBtn, textDecoration: 'none' }}>{t('desktop.win')}</a>}
            {(sys === 'phone' || sys === 'other') && <p style={{ ...note, marginTop: 0 }}>{t('desktop.onComputer')}</p>}
            <p style={note}>{t('desktop.version', { v: data.version })}</p>
            {sys === 'mac' && <p style={note}>{t('desktop.whichChip')}</p>}
            {sys === 'win' && <p style={note}>{t('desktop.smartscreen')}</p>}
            {others.length > 0 && (
              <p style={{ ...note, marginTop: 24 }}>
                {t('desktop.others')}{' '}
                {others.map(([href, label], i) => <React.Fragment key={href}>{i > 0 && ' · '}<a href={href} style={link}>{label}</a></React.Fragment>)}
              </p>
            )}
          </>
        )}
      </section>
    </GuestFrame>
  );
};

export default DesktopPage;

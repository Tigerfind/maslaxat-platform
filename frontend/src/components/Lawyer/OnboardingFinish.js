import React from 'react';
import './onboarding.css';
import { useTranslation } from '../../i18n';
import { specLabel } from '../../utils/specLabel';
import { resolvePublicAssetUrl } from '../../services/clientService';
import { MISSING } from './onboardingDraft';

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Что не пускает на проверку: пункты по шагам анкеты, у каждого — кнопка прямо к месту. */
export const MissingList = ({ missing, steps, onStep, onContact }) => {
  const { t } = useTranslation();
  return (
    <ol className="wiz-left">
      {[...missing].sort((a, b) => (MISSING[a]?.[0] ?? -1) - (MISSING[b]?.[0] ?? -1)).map((key) => {
        const [at, label] = MISSING[key] || [null, key];
        const contact = key === 'verifiedContact';
        return (
          <li key={key}>
            <span>
              <small>{contact ? t('onboarding.finAccount') : t('onboarding.finStep', { n: at + 1, title: steps[at] })}</small>
              {t(label)}
            </span>
            <button type="button" onClick={() => (contact ? onContact() : onStep(at))}>{t(contact ? 'onboarding.finConfirm' : 'onboarding.finFix')}</button>
          </li>
        );
      })}
    </ol>
  );
};

/** «Так вас увидят клиенты»: как карточка каталога, пустое не показываем. */
export const ProfilePreview = ({ data }) => {
  const { t } = useTranslation();
  const place = [data.location, !same(data.location, data.region) && data.region].filter(Boolean).join(', ');
  const facts = [
    Number(data.price) > 0 && `${t('onboarding.finFrom')} ${Number(data.price).toLocaleString('ru-RU')} ${t('lawyers.sum')}`,
    Number(data.experience) > 0 && `${data.experience} ${t('lawyerProfile.years')}`,
    place,
    data.languages?.length > 0 && data.languages.map((code) => t('lawyerProfile.langNames')[code] || code).join(', '),
  ].filter(Boolean);
  const parts = [
    [t('onboarding.experience'), (data.experiences || []).filter((x) => x.position || x.organization).map((x) => [x.position, x.organization].filter(Boolean).join(' — '))],
    [t('lawyerProfile.education'), (data.educations || []).filter((x) => x.university).map((x) => [x.university, x.specialty].filter(Boolean).join(', '))],
    [t('lawyerProfile.achievements'), (data.certificates || []).filter((x) => x.title).map((x) => [x.title, x.organization].filter(Boolean).join(' — '))],
  ].filter(([, rows]) => rows.length);
  const avatar = data.avatar && resolvePublicAssetUrl(data.avatar);
  return (
    <article className="wiz-card">
      <header>
        {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{(data.name || '?').trim()[0]}</span>}
        <div>
          <h3>{data.name}</h3>
          {data.professionalTitle && <p>{data.professionalTitle}</p>}
        </div>
      </header>
      {facts.length > 0 && <p className="wiz-facts">{facts.join(' · ')}</p>}
      {data.specializations?.length > 0 && <ul className="wiz-chips">{data.specializations.map((s) => <li key={s}>{specLabel(t, s)}</li>)}</ul>}
      {data.description && <p className="wiz-about">{data.description}</p>}
      {parts.map(([title, rows]) => (
        <section key={title}><h4>{title}</h4><ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul></section>
      ))}
    </article>
  );
};

/** Ступени анкеты нитью: пройдено — залитый ромб, здесь — кольцо, есть что исправить — число. Пустой необязательный шаг пройденным не считается. */
export const StageLine = ({ steps, step, missing, filled = [], onStep }) => {
  const { t } = useTranslation();
  const wants = (index) => (missing || []).filter((key) => MISSING[key]?.[0] === index).length;
  return (
    <ol className="thread-stages wiz-stages" role="tablist" aria-label={t('onboarding.title')}>
      {steps.map((title, index) => {
        const n = wants(index);
        const state = index === step ? 'now' : n ? 'want' : index < step && filled[index] !== false ? 'done' : '';
        return (
          <li key={title} className={state}>
            {index === step && <i aria-hidden="true" />}
            <button type="button" role="tab" aria-selected={index === step} onClick={() => onStep(index)}
              aria-label={`${index + 1}. ${title}${n ? `: ${t('onboarding.finWant', { n })}` : ''}`}>
              <span>{title}</span>{n > 0 && <b>{n}</b>}
            </button>
          </li>
        );
      })}
    </ol>
  );
};

/** Под полем цены — шкала: обычный разброс коллег сплошной линией, середина ромбом, ваша цена кольцом. Сравнивать не с кем — прежняя строка. */
export const PriceHint = ({ hint, spec, price, onPick }) => {
  const { t } = useTranslation();
  if (!hint) return <span className="wiz-price-note">{t('onboarding.priceFrom')}</span>;
  const sum = (n) => Number(n).toLocaleString('ru-RU');
  const mine = Number(price) > 0 ? Number(price) : null;
  const lo = Math.min(hint.low, mine ?? hint.low) * 0.85;
  const hi = Math.max(hint.high, mine ?? hint.high) * 1.1;
  const at = (n) => `${((n - lo) / (hi - lo)) * 100}%`;
  const where = mine == null ? 'priceStart' : mine < hint.low ? 'priceBelow' : mine > hint.high ? 'priceAbove' : 'priceInside';
  return (
    <div className="wiz-scale" role="group" aria-label={t('onboarding.priceTitle')}>
      <p className="wiz-scale-who">{hint.spec ? t('onboarding.priceWhoSpec', { spec: specLabel(t, spec) }) : t('onboarding.priceWhoAll')}</p>
      <div className="wiz-scale-track" aria-hidden="true">
        <span className="wiz-scale-usual" style={{ left: at(hint.low), width: `calc(${at(hint.high)} - ${at(hint.low)})` }} />
        <i className="wiz-scale-mid" style={{ left: at(hint.mid) }} />
        <b style={{ left: at(hint.mid) }}>{sum(hint.mid)}</b>
        {mine != null && <i className="wiz-scale-mine" style={{ left: at(mine) }} />}
        <small style={{ left: at(hint.low) }}>{sum(hint.low)}</small>
        <small style={{ left: at(hint.high) }}>{sum(hint.high)}</small>
      </div>
      <p className="wiz-scale-say" role="status">
        <span>{t(`onboarding.${where}`, { mine: mine && sum(mine), low: sum(hint.low), high: sum(hint.high), mid: sum(hint.mid) })}</span>
        {mine !== hint.mid && <button type="button" onClick={() => onPick(hint.mid)}>{t('onboarding.pricePick', { mid: sum(hint.mid) })}</button>}
      </p>
    </div>
  );
};

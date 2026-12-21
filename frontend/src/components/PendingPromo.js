import React, { useState } from 'react';
import './promoLink.css';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from '../i18n';
import { readPromo, dropPromo } from '../utils/pendingPromo';

/** После входа любым способом: «Код … ждёт» одной строкой над страницей кабинета. Скидка ждёт окна записи, здесь не показывается. */
const PendingPromo = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [promo, setPromo] = useState(readPromo);
  if (!promo || promo.booking || pathname.startsWith('/promo/')) return null;
  return (
    <p className="promo-pending" role="status">
      <span>{t('promoLink.waiting', { code: promo.code })}</span>
      <button type="button" className="promo-pending-go" onClick={() => navigate(`/promo/${encodeURIComponent(promo.code)}`)}>{t('promoLink.apply')}</button>
      <button type="button" className="promo-pending-later" onClick={() => { dropPromo(); setPromo(null); }}>{t('promoLink.later')}</button>
    </p>
  );
};

export default PendingPromo;

// Код из ссылки /promo/КОД ждёт, пока человек войдёт или зарегистрируется любым способом.
// Храним 30 дней: человек мог открыть ссылку сегодня, а зарегистрироваться через неделю.
const KEY = 'pendingPromo';
const TTL = 30 * 86400000;

export const savePromo = (code, extra = {}) => {
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now(), ...extra })); } catch { /* приватный режим */ }
};
export const readPromo = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return v && v.code && Date.now() - v.at < TTL ? v : null;
  } catch { return null; }
};
export const dropPromo = () => {
  try { localStorage.removeItem(KEY); } catch { /* приватный режим */ }
};

/** Что дал код — одной фразой для человека. */
export const promoDoneText = (t, r, locale = 'ru-RU') => {
  if (r.kind === 'ai') return t('promoLink.okAi', { n: r.aiCredits, total: r.aiBonus });
  const plan = t(`aiLimit.plan_${r.plan}`);
  return r.expiresAt
    ? t('promoLink.okPlan', { plan, date: new Date(r.expiresAt).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) })
    : t('promoLink.okPlanForever', { plan });
};

const REASONS = ['notfound', 'expired', 'limit', 'used', 'better', 'audience'];
export const promoFailText = (t, err) => {
  const reason = err?.response?.data?.reason;
  return REASONS.includes(reason) ? t(`promoLink.r_${reason}`) : err?.response?.data?.error || t('promoLink.r_error');
};

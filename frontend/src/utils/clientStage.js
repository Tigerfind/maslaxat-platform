// Меню клиента растёт вместе с его делом: «Моё дело» появляется с первым досье, «С юристом» — с первой записью к юристу.
// Ступени только открываются и помнятся в браузере, чтобы меню не мигало при загрузке.
const key = (userId) => `client-stage:${userId}`;

export const readStage = (userId) => {
  try { return JSON.parse(localStorage.getItem(key(userId))) || {}; } catch { return {}; }
};

export const markStage = (userId, next = {}) => {
  if (!userId) return;
  const was = readStage(userId);
  const now = { case: Boolean(was.case || next.case), lawyer: Boolean(was.lawyer || next.lawyer) };
  if (now.case === Boolean(was.case) && now.lawyer === Boolean(was.lawyer)) return;
  localStorage.setItem(key(userId), JSON.stringify(now));
  window.dispatchEvent(new Event('client-stage'));
};

// Страница сообщает, что ступень открылась прямо сейчас (собрано досье, сделана запись); меню ловит это в GlassShell
export const openStage = (name) => window.dispatchEvent(new CustomEvent('client-stage-open', { detail: name }));

// По ответу обзора (GET /client/dashboard): есть ли у человека дело и были ли отношения с юристом
export const stageOf = (d = {}) => ({
  case: Boolean(Number(d.activeCasesCount) || d.upcomingDeadlines?.length || d.recentEvents?.length),
  lawyer: Boolean(d.onboarding?.consultation || d.nextConsultation || Number(d.pendingPaymentsCount) || d.recentPayments?.length),
});

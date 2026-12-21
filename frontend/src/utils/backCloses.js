import { closeTop } from './native';

// «Назад» (жест iPhone, кнопка браузера, кнопка Android) сначала закрывает открытое окно, меню или лист,
// а не уводит со страницы вместе с заполненной формой. Пока окно открыто, в истории лежит запись-заглушка с тем же адресом.
// Закрыли окно сами (крестик, Esc, пункт меню) — историю не трогаем: back() тут спорил бы с переходом в раздел. Заглушку пропускаем потом, на «назад».
const opened = () => Boolean(document.querySelector('.MuiModal-root:not(.MuiModal-hidden), [role="dialog"][aria-modal="true"]:not([aria-hidden="true"])'));
const guard = () => Boolean(window.history.state?.sheet);

export const startBackCloses = () => {
  let was = false, skipping = false;
  let last = { guard: false, url: '' }; // где стояли до «назад»
  const note = () => { last = { guard: guard(), url: window.location.href }; };
  const sync = () => {
    note();
    const now = opened();
    if (now === was) return;
    was = now;
    if (now && !guard()) { window.history.pushState({ ...window.history.state, sheet: true }, ''); note(); }
  };
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-hidden'] });
  window.addEventListener('popstate', () => {
    const from = last;
    if (skipping) { skipping = false; note(); return; }
    if (opened()) closeTop();
    else if (guard()) { skipping = true; window.history.back(); return; } // окно уже закрыто: заглушку проходим и встаём на саму страницу
    else if (from.guard && from.url === window.location.href) window.history.back(); // ушли с заглушки на ту же страницу — человек ничего не увидел бы
    note();
  });
};

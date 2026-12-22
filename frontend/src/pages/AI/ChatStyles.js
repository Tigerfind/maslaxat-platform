import React from 'react';

// Оформление ответа ИИ: одно для чата и для разбора на главной. Стоит в теле страницы, после всех таблиц стилей, — порядок правил важен.
const ChatStyles = () => (
  <style>{`
:root:root .glass-shell-sheet textarea.ai-input{border-radius:0;padding:7px 2px !important;background:none !important;border:0 !important;box-shadow:none !important}
.ai-pill,.ai-act{font:inherit;font-size:13px;min-height:36px;padding:0;background:none;border:0;border-bottom:1px solid transparent;color:var(--text2);cursor:pointer}
.ai-pill{color:var(--accent-dark);font-weight:600}
.ai-pill:hover,.ai-act:hover{color:var(--text);border-bottom-color:var(--border-strong)}
.ai-hello{margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.2;font-weight:400;color:var(--text)}
.ai-examples{list-style:none;margin:20px auto 0;padding:0;max-width:460px;text-align:left;border-top:1px solid var(--border)}
.ai-examples button{position:relative;display:block;width:100%;min-height:44px;padding:11px 8px 11px 26px;font:inherit;font-size:14px;line-height:1.4;text-align:left;color:var(--text);background:none;border:0;border-bottom:1px solid var(--border);cursor:pointer;transition:padding-left .2s,background-color .2s}
.ai-examples button::before{content:"";position:absolute;left:6px;top:17px;width:8px;height:8px;box-sizing:border-box;border:1.5px solid var(--accent);transform:rotate(45deg);transition:background-color .2s}
.ai-examples button:hover,.ai-examples button:focus-visible{background:var(--nav-hover);padding-left:32px;outline:none}
.ai-examples button:hover::before,.ai-examples button:focus-visible::before{background:var(--accent)}
.ai-examples li{animation:aiIn .4s ease both}.ai-examples li:nth-child(2){animation-delay:.07s}.ai-examples li:nth-child(3){animation-delay:.14s}.ai-examples li:nth-child(4){animation-delay:.21s}
@media print{
.ai-page{display:block !important;height:auto !important}
.ai-page>*:not(.ai-chat){display:none !important}
.ai-chat{display:block !important;height:auto !important;overflow:visible !important;border:0 !important;background:none !important;box-shadow:none !important}
.ai-message-region{display:block !important;overflow:visible !important;padding:0 !important}
.ai-composer,.ai-bar,.ai-pins,.ai-guide,.ai-actions,.ai-thinking,.ai-msg button:not(.law-cite):not(.ai-num){display:none !important}
.ai-msg{max-width:100% !important;margin:0 0 14px;break-inside:avoid}
:root[data-print-msg] [data-msg]:not([data-print]),.ai-msg p.ai-alldone{display:none !important}
/* лист длиннее страницы: рвём между ячейками, а не уносим весь ответ на новую страницу; номер шага печатаем контуром (фон в печати не идёт) */
.ai-msg:has(.ai-sheet){break-inside:auto}
.ai-risk,.ai-answer ol.ai-steps>li,.ai-deadline,.ai-fold{break-inside:avoid}
.ai-cell h3{break-after:avoid}
/* нить и узлы радара нарисованы фоном, а фон в печать не идёт — просим печатать как на экране */
.ai-risk::before,.ai-risk p::before{-webkit-print-color-adjust:exact;print-color-adjust:exact;animation:none !important}
.ai-num{color:var(--text) !important}
.ai-num::before{background:none !important;box-shadow:none !important;border:1px solid var(--text2)}
}
.ai-pins{position:sticky;top:-28px;margin:-28px -28px 0;z-index:2;display:grid;gap:2px;padding:8px 28px;background:var(--surface);border-bottom:1px solid var(--border)}
.ai-pins label,.ai-find label{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--text3)}
.ai-find{flex:1;min-width:0}.ai-find label{max-width:420px;white-space:nowrap}
.ai-message-region [data-msg]{scroll-margin-top:56px}
:root:root .glass-shell-sheet .ai-pins input,:root:root .glass-shell-sheet .ai-find input{flex:1;min-width:0;font:inherit;font-size:13px;color:var(--text);background:none !important;border:0 !important;border-bottom:1px solid var(--border) !important;border-radius:0;box-shadow:none !important;padding:4px 0;outline:0}
:root:root .glass-shell-sheet .ai-pins input:focus,:root:root .glass-shell-sheet .ai-find input:focus{border-bottom-color:var(--accent) !important}
.ai-pins button{font:inherit;font-size:12.5px;text-align:left;color:var(--text2);background:none;border:0;border-left:2px solid var(--accent);padding:3px 0 3px 10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-pins button:hover{color:var(--text)}
.ai-rate{display:inline-flex;flex-wrap:wrap;gap:0 14px;margin-left:auto}.ai-rate>span{font-size:12px;color:var(--text3);align-self:center}.ai-more{position:relative}.ai-more>summary{list-style:none;display:inline-flex;align-items:center}.ai-more>summary::-webkit-details-marker{display:none}.ai-more>div{position:absolute;z-index:3;bottom:100%;left:-12px;display:grid;min-width:150px;padding:4px 12px;background:var(--surface);border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(30,20,10,.12)}.ai-more>div>button{text-align:left}.ai-rate button{white-space:nowrap}
.ai-rate button{font:inherit;font-size:12px;color:var(--text3);background:none;border:0;padding:6px 0;cursor:pointer;border-bottom:1px solid transparent}
.ai-rate button:hover{color:var(--text)}
.ai-rate button[aria-pressed="true"]{color:var(--accent-dark);font-weight:600;border-bottom-color:var(--accent)}
.ai-field:focus-within{border-color:var(--accent) !important}
@media(min-width:601px){:root:root .ai-field button{min-width:36px !important;min-height:36px !important}}
.ai-found{flex:0 0 100%;list-style:none;margin:2px 0 4px;padding:0 0 0 17px;display:grid;gap:3px;font-size:13px;font-weight:400;color:var(--text2)}
.ai-found li{animation:aiIn .35s ease both;overflow-wrap:anywhere}.ai-found b{font-weight:600;color:var(--text)}
.ai-found button{min-height:32px;padding:0;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.ai-found li>button:hover,.ai-found li>button[aria-expanded="true"]{text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px}
.ai-found button:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}
.ai-found em{font-style:normal;color:var(--error)}
.ai-found-text{margin:4px 0 8px;padding:10px 12px;border-radius:14px;background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd,var(--border));box-shadow:inset 0 1px 2px rgba(0,0,0,.06);max-width:100%;box-sizing:border-box}
.ai-found-text p{margin:0;max-height:240px;overflow-y:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.6;color:var(--text)}
.ai-found-text small{display:block;margin-top:8px;color:var(--text3)}.ai-found-text a{display:inline-block;margin-top:8px;font-size:13px;color:var(--accent-dark)}
.ai-laws-live .ai-found{padding:0;gap:6px}
.ai-found-more{display:none}.ai-found-more button{color:var(--accent-dark);min-height:44px}
@media(max-width:600px){.ai-found:not(.all) li:nth-child(n+5):not(.ai-found-more){display:none}.ai-found-more{display:block}}
@media(prefers-reduced-motion:reduce){.ai-found li{animation:none}}
.ai-fresh .ai-sheet>:nth-child(2){animation-delay:.25s}.ai-fresh .ai-sheet>:nth-child(3){animation-delay:.5s}.ai-fresh .ai-sheet>:nth-child(4){animation-delay:.75s}.ai-fresh .ai-sheet>:nth-child(5){animation-delay:1s}.ai-fresh .ai-sheet>:nth-child(n+6){animation-delay:1.25s}
.ai-files{list-style:none;flex:1 0 100%;box-sizing:border-box;max-height:128px;overflow-y:auto;margin:2px 0;padding:0 2px;display:flex;flex-wrap:wrap;gap:6px}
.ai-field:has(.ai-files){flex-wrap:wrap}.ai-field:has(.ai-files)>textarea{min-width:0}
.ai-files li{display:flex;align-items:center;gap:8px;max-width:100%;min-height:36px;padding:0 4px 0 10px;border:1px solid var(--border-strong);border-radius:8px;font-size:13px;color:var(--text)}
.ai-files b{font-size:10.5px;font-weight:700;color:var(--accent-dark)}
.ai-files span{min-width:0;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ai-files small{color:var(--text3);white-space:nowrap}
.ai-files button{display:grid;place-items:center;width:28px;height:28px;min-width:0;min-height:0;padding:0;border:0;background:none;color:var(--text3);cursor:pointer;border-radius:6px}
.ai-files button:hover{color:var(--error)}
.ai-composer.dropping{outline:2px dashed var(--accent);outline-offset:-6px}
.ai-drop{margin:0 0 10px;font-size:13px;color:var(--accent-dark)}
.ai-clarify{margin-top:14px;padding-bottom:4px;color:var(--text);animation:aiIn .4s ease both}
.ai-clarify .ai-num{cursor:default}
.ai-clarify label{display:grid;gap:8px}
.ai-clarify label>b{font-weight:600}
.ai-clarify fieldset{margin:0;padding:0;border:0;min-width:0;display:grid;gap:8px}.ai-clarify legend{padding:0;margin-bottom:8px;font-weight:600}
.ai-why{display:block;margin:-4px 0 4px;font-size:13px;color:var(--text3)}
.ai-clarify .ai-options b{font-weight:inherit}
.ai-clarify .ai-options em{font-style:normal;margin-left:8px;padding:1px 8px;border-radius:999px;background:var(--accent);color:var(--surface);font-size:11.5px;font-weight:600;vertical-align:1px;white-space:nowrap}
.ai-clarify .ai-options-rich{display:grid;gap:8px}
.ai-clarify .ai-options.ai-options-rich button{width:100%;box-sizing:border-box;display:grid;gap:2px;border-radius:14px;padding:10px 14px;text-align:left}
.ai-clarify .ai-options.ai-options-rich button span{font-size:13px;font-weight:400;color:var(--text2);line-height:1.4}
.ai-clarify .ai-options button.ai-rec{border-color:var(--accent)}
.ai-skip{font:inherit;font-size:13.5px;min-height:44px;padding:0 4px;border:0;background:none;color:var(--text2);text-decoration:underline;text-underline-offset:3px;cursor:pointer}.ai-skip:hover{color:var(--accent-dark)}
.ai-clarify .ai-options button{font-weight:500;color:var(--text)}
.ai-clarify .ai-options button[aria-pressed="true"]{background:var(--nav-active);border-color:var(--accent);color:var(--accent-dark);font-weight:600;text-decoration:none !important}
/* поля и варианты — то же стекло, что у полей кабинета (glass.css, вариант B): полупрозрачная заливка, тонкая кромка, блик сверху */
.ai-clarify input,.ai-own input{width:100%;min-height:44px;padding:0 14px;border-radius:14px;background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),inset 0 1px 2px rgba(0,0,0,.06);color:var(--text);font:inherit;font-size:16px;outline:0;transition:border-color .2s}
.ai-clarify input:focus,.ai-own input:focus{border-color:var(--accent)}
.ai-clarify .ai-options{display:flex;flex-wrap:wrap;gap:8px}
.ai-clarify .ai-options button{min-height:40px;padding:8px 14px;border-radius:999px;border:1px solid color-mix(in srgb,var(--text3) 45%,transparent);background:var(--surface);box-shadow:none}
/* кромка листа в светлой теме белая и на кремовом не видна: поле обводим как поля кабинета */
.ai-clarify input{box-sizing:border-box;background:var(--surface);border:1px solid color-mix(in srgb,var(--text3) 45%,transparent);box-shadow:none}
.ai-clarify>div{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:16px}
.ai-clarify>div small{margin:0}
.ai-own{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:10px}.ai-own input{flex:1 1 200px;width:auto}
@keyframes aiPull{0%{background-size:0 1.5px,calc(100% - 26px) 1.5px}75%,100%{background-size:calc(100% - 26px) 1.5px,calc(100% - 26px) 1.5px}}
@keyframes aiIn{from{opacity:0;transform:translateY(5px)}}
.ai-actions,.ai-guide,.ai-msg .law-src,.ai-sheet>*{animation:aiIn .4s ease both}
.ai-sheet>:nth-child(2){animation-delay:.06s}.ai-sheet>:nth-child(3){animation-delay:.12s}.ai-sheet>:nth-child(n+4){animation-delay:.18s}
.ai-sheet{font-size:16px;line-height:1.65}
.ai-answer .ai-sheet p:not(.md p){margin:0}
.ai-verdict{font-size:1.06em;line-height:1.55;font-weight:600;margin-bottom:14px;text-wrap:pretty}
.ai-verdict strong{font-weight:inherit}
.ai-sheet .ai-verdict.long{font-size:1.06em;line-height:1.55;font-weight:500}.ai-verdict.long strong{font-weight:700}
.ai-why{margin-bottom:22px}
.ai-cell{border-top:1px solid var(--border);padding:20px 0}
.ai-cell h3{margin:0 0 12px;font-size:16px;font-weight:600;color:var(--text)}
.ai-cell small{display:block;margin-top:10px;font-size:12.5px;color:var(--text3)}
.ai-fold{border-top:1px solid var(--border)}
.ai-fold>summary{list-style:none;cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px;font-weight:600;color:var(--text)}
.ai-fold>summary::-webkit-details-marker{display:none}
.ai-fold>summary::after{content:"";flex:none;width:8px;height:8px;border-right:1.5px solid var(--text2);border-bottom:1.5px solid var(--text2);transform:rotate(45deg);margin:0 6px 4px 0}
.ai-fold[open]>summary::after{transform:rotate(-135deg);margin-bottom:-4px}
.ai-fold>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ai-fold>:not(summary){margin-bottom:14px}
.ai-sheet .ai-fold>:not(summary){color:var(--text2)}
.ai-sheet .ai-fold ul{margin-top:0;padding-left:18px}
.ai-risk{position:relative;display:grid;grid-template-columns:22px minmax(0,1fr);column-gap:12px;--lv:var(--error)}.ai-risk+.ai-risk{margin-top:18px}
.ai-risk[data-level=medium]{--lv:var(--warning)}.ai-risk[data-level=low]{--lv:var(--accent)}
.ai-risk-sign{width:22px;height:22px;fill:none;color:color-mix(in srgb,var(--lv) 75%,var(--text));stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.ai-risk::before{content:"";position:absolute;left:10.5px;top:26px;bottom:4px;width:1px;background:color-mix(in srgb,var(--lv) 45%,var(--border));transform-origin:top;animation:aiDraw .45s ease both;animation-delay:calc(.15s + var(--i,0)*.1s)}
.ai-risk:not(:has(p))::before{display:none}
.ai-risk b{display:block;font-weight:600}
.ai-risk-lv{display:block;font-size:13px;font-weight:600;color:color-mix(in srgb,var(--lv) 70%,var(--text))}
.ai-risk p{position:relative;margin:6px 0 0;color:var(--text2)}
.ai-risk p>i{margin-right:8px;font-style:normal;font-size:12.5px;font-weight:400;color:var(--text3)}
.ai-risk p::before{content:"";position:absolute;left:-25.5px;top:.6em;width:5px;height:5px;border-radius:50%;background:color-mix(in srgb,var(--lv) 60%,var(--text3))}
.ai-risk p.ai-act{color:var(--text);font-size:inherit;line-height:inherit;font-weight:500}
.ai-risk[data-level=low]:not(:has(p)) b{font-weight:400}
.ai-risk p.ai-act::before{left:-26.5px;top:.5em;width:7px;height:7px;border-radius:0;background:var(--accent);transform:rotate(45deg)}
@media(max-width:600px){.ai-risk p>i{display:block;margin:0}}
.ai-deadline span{display:block;color:var(--text2)}
.ai-answer ol.ai-steps{list-style:none;margin:0;padding:0}
.ai-answer ol.ai-steps>li{position:relative;isolation:isolate;margin:0;padding:0 0 18px 40px;animation:aiIn .45s ease both;animation-delay:calc(.2s + var(--i,0)*.14s)}
.ai-answer ol.ai-steps>li:last-child{padding-bottom:0}
.ai-steps>li:not(:last-child)::before{content:"";position:absolute;left:11px;top:26px;bottom:0;border-left:1.5px solid var(--accent);transform-origin:top;animation:aiDraw .5s ease both;animation-delay:calc(.4s + var(--i,0)*.14s)}
@keyframes aiDraw{from{transform:scaleY(0)}}
.ai-num{position:absolute;left:0;top:0;width:24px;height:24px;min-width:0;min-height:0;display:grid;place-items:center;padding:0;border:0;background:none;font:inherit;font-size:12px;font-weight:600;color:var(--on-accent);cursor:pointer}
.ai-num::after{content:"";position:absolute;inset:-10px}
.ai-num:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.ai-num:hover::before{background:var(--accent-dark)}
.ai-steps>li.done>.ai-num{color:var(--accent-dark)}
.ai-steps>li.done>.ai-num::before{background:var(--nav-active);box-shadow:inset 0 0 0 1.5px var(--accent)}
.ai-steps>li.done>div,.ai-steps>li.done>dl{opacity:.55;transition:opacity .25s}
.ai-steps .ai-pill{margin-top:4px}
.ai-deadline{flex-wrap:wrap}
/* на страницах ИИ нижней командной строки нет — место под неё отдаём чату */
@media(max-width:1023px){.screen:has(.ai-page){padding:8px 8px calc(8px + env(safe-area-inset-bottom)) !important}}
.ai-hint{display:flex;flex-wrap:wrap;gap:0 5px;margin:6px 4px 0;font-size:11.5px;line-height:1.45;color:var(--text3)}.ai-store[open]{flex-basis:100%}.ai-store summary{display:inline;cursor:pointer;list-style:none;text-decoration:underline dotted;text-underline-offset:3px}.ai-store summary::-webkit-details-marker{display:none}.ai-store summary:hover{color:var(--text2)}.ai-store[open] summary{display:block;margin-bottom:2px}
.ai-alldone{display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:14px;color:var(--text2);animation:aiIn .35s ease both}
.ai-alldone span{flex:1 1 220px}
.ai-num::before{content:"";position:absolute;inset:3px;background:var(--accent);transform:rotate(45deg);z-index:-1}
.ai-steps dl{margin:6px 0 0;display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;font-size:15px}
.ai-steps dt{color:var(--text3)}.ai-steps dd{margin:0}
.ai-deadline{display:flex;gap:14px}.ai-deadline+.ai-deadline{margin-top:12px}
.ai-deadline>i{animation:stageLoop .7s cubic-bezier(.34,1.4,.64,1) .3s both;flex:none;width:26px;height:26px;margin-top:1px;border:1.5px solid var(--accent);border-radius:50%;display:grid;place-items:center}
.ai-deadline>i::before{content:"";width:9px;height:9px;background:var(--accent);transform:rotate(45deg)}
.ai-deadline b{display:block;font-size:18px;line-height:1.3;font-weight:600}
.ai-sheet .ai-ask{font-size:16px;font-weight:600;margin-bottom:12px}
.ai-asking .ai-actions,.ai-asking .ai-guide{display:none !important}
.ai-answered{align-self:flex-end;max-width:70%;font-size:13.5px;color:var(--text2)}.ai-answered summary{cursor:pointer;list-style:none;min-height:36px;display:flex;align-items:center;justify-content:flex-end;text-align:right}.ai-answered summary::-webkit-details-marker{display:none}.ai-answered summary:hover{color:var(--text)}.ai-answered p{margin:6px 0 0;white-space:pre-wrap;text-align:right;color:var(--text)}
.ai-offer{display:flex;flex-wrap:wrap;align-items:center;gap:0 10px;margin-top:14px}.ai-offer p,.ai-offer small{flex-basis:100%;margin:0;font-size:13.5px;color:var(--text2)}.ai-offer small{margin-top:6px;font-size:12.5px;color:var(--text3)}.ai-offer .ai-next{margin:8px 0 2px}
.ai-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ai-options button{font:inherit;font-weight:600;min-height:44px;padding:10px 16px;text-align:left;color:var(--accent-dark);background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),inset 0 1px 2px rgba(0,0,0,.06);border-radius:var(--radius);cursor:pointer;transition:background .2s,border-color .2s}
.ai-options button:hover:not(:disabled),.ai-options button:focus-visible{background:var(--nav-active);border-color:var(--accent);outline:none}
.ai-options button:disabled{cursor:default;opacity:.6}
@media(max-width:600px){.ai-options{grid-template-columns:1fr}}
.ai-knot{display:block;flex:none;align-self:flex-start;width:24px;height:24px;margin-top:-2px}
.ai-knot svg{overflow:visible}
.ai-knot .logo-lawyer path{stroke-dasharray:100;animation:aiWeave 2.4s cubic-bezier(.6,0,.3,1) infinite}
@keyframes aiWeave{0%{stroke-dashoffset:100}45%,60%{stroke-dashoffset:0}100%{stroke-dashoffset:-100}}
.ai-caret{display:inline-block;width:7px;height:7px;margin-left:2px;background:var(--accent);transform:rotate(45deg);animation:pulse 1s infinite}
.ai-answer em{color:var(--text2)}
textarea.ai-input::placeholder{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:600px){.ai-pins{top:-14px;margin:-14px -10px 0;padding:6px 10px}.ai-thinking{max-width:100%}}
@media(prefers-reduced-motion:reduce){.ai-clarify,.ai-trace-steps>li,.ai-trace-steps>li.now::before,.ai-knot .logo-lawyer path,.ai-caret,.ai-thinking p b,.ai-thinking .thread-stages>.now,.ai-actions,.ai-guide,.ai-msg .law-src,.ai-sheet>*,.ai-alldone,.ai-answer ol.ai-steps>li,.ai-steps>li::before,.ai-risk::before,.ai-deadline>i,.ai-examples li{animation:none}.ai-examples button{transition:none}}
/* пока написан один вывод — ромб в конце строки: текст ещё идёт */
.ai-draft .ai-verdict:only-child::after{content:'';display:inline-block;width:7px;height:7px;margin-left:6px;background:var(--accent);transform:rotate(45deg);animation:pulse 1s infinite}@media(prefers-reduced-motion:reduce){.ai-draft .ai-verdict:only-child::after{animation:none}}
.ai-next{display:inline-flex;align-items:center;gap:10px;max-width:100%;min-height:44px;margin:16px 0 2px;padding:9px 16px;font:inherit;font-size:15px;font-weight:600;line-height:1.35;text-align:left;color:var(--accent-dark);background:var(--nav-active);border:0;border-radius:14px;cursor:pointer}.ai-next>span{min-width:0;overflow-wrap:anywhere}.ai-next svg{flex:none;transition:transform .2s}.ai-next:hover svg{transform:translateX(3px)}.ai-next:focus-visible{outline:2px solid var(--accent);outline-offset:2px}@media(prefers-reduced-motion:reduce){.ai-next svg{transition:none}}
.ai-ready{align-self:center;display:inline-flex;align-items:center;gap:6px;margin:0 0 8px;padding:6px 14px;font:inherit;font-size:13px;font-weight:600;color:var(--accent-dark);background:var(--surface);border:1px solid var(--border-strong);border-radius:999px;cursor:pointer}.ai-advice{margin:0 0 14px;padding-left:14px;border-left:2px solid var(--accent)}.ai-advice p:last-child{margin-bottom:0}.ai-answer .ai-sheet p.ai-understood:not(.md p){margin:0 0 10px}.ai-understood,.ai-note{margin:0 0 10px;font-size:13.5px;line-height:1.5;color:var(--text2)}.ai-note{margin:14px 0 0}.ai-do{margin-top:16px;min-height:44px;text-align:left}.ai-why .ai-h{margin:0 0 6px}.ai-options button[aria-pressed="true"]{border-color:var(--accent);color:var(--accent-dark)}.ai-draft-note{margin:14px 0 0;font-size:12.5px;color:var(--text3)}.ai-draft button{pointer-events:none}
.ai-conv-del:hover{color:var(--error)}@media(max-width:600px){.ai-message-region{padding:14px 10px !important;gap:12px !important}.ai-msg{max-width:100% !important}.ai-av{display:none !important}.ai-composer{position:sticky;bottom:0;padding:10px max(10px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left)) !important}.ai-composer button{min-width:44px !important;min-height:44px !important}.ai-pill,.ai-act,.ai-rate button{min-height:44px}}`}</style>
);

export default ChatStyles;

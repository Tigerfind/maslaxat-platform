import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import PathLine from '../../components/Thread/PathLine';
import { meetLogo } from '../../components/Brand/Logo';
import { latinize } from '../../utils/uzLatin';
import './landingExtras.css';

// Дополнения к публичной главной: «было → стало», путь одной консультации, два вопроса FAQ,
// кнопка темы и блик. Тексты лежат здесь, а не в translations.js, чтобы блок жил одним файлом.
const TEXT = {
  ru: {
    whyTitle: 'Кому какая польза',
    client: 'Клиенту',
    lawyer: 'Юристу',
    clientRows: [
      ['Искать юриста по знакомым', 'Каталог проверенных юристов', 'Специализация, рейтинг и отзывы видны до записи.'],
      ['Ехать через весь город', 'Видеозвонок из дома', 'Звонок и переписка открываются в браузере.'],
      ['Платить, не зная за что', 'Условия видны заранее', 'Деньги хранятся на платформе и уходят юристу после консультации.'],
      ['Разбираться в законе одному', 'AI объясняет простым языком', 'Ответ со ссылками на статьи, которые можно проверить.'],
    ],
    lawyerRows: [
      ['Искать клиентов самому', 'Заявки приходят в кабинет', 'Принять или отклонить — одна кнопка.'],
      ['Созваниваться и напоминать', 'Расписание ведёт платформа', 'Клиент выбирает свободное время, напоминание приходит обоим.'],
      ['Выбивать оплату', 'Клиент платит до встречи', 'После консультации сумма попадает на ваш баланс.'],
      ['Считать доход в тетради', 'Отчёты в кабинете', 'Доход по месяцам и путь от заявки до завершения.'],
    ],
    routeTitle: 'Путь одной консультации',
    routeNote: 'Залитые шаги делаете вы, остальное — платформа.',
    route: [
      ['Клиент выбрал время и оплатил', 'деньги на удержании'],
      ['Вы приняли заявку', 'одна кнопка', true],
      ['Напоминание вам и клиенту', 'за час до встречи'],
      ['Видеоконсультация', 'в браузере', true],
      ['Клиент оставил оценку', 'рейтинг обновился'],
      ['Сумма на вашем балансе', 'можно выводить'],
    ],
    faq: [
      { q: 'Может ли AI заменить юриста?', a: 'Нет. AI помогает понять ситуацию и первые шаги и показывает статьи закона. Для суда, договоров и спорных случаев нужен юрист — AI сам предложит записаться по вашей теме.' },
      { q: 'Как проходит оплата консультации?', a: 'Вы платите при записи. Деньги хранятся на платформе и переходят юристу после того, как консультация состоялась.' },
    ],
    theme: 'Светлая или тёмная тема',
    shotAlt: 'Кабинет клиента: срок по делу и события на нити',
    storyLabel: 'Пример одного дела',
    story: [
      'Вы пишете: «Не платят зарплату второй месяц». ИИ отвечает и показывает статьи закона.',
      'Спор настоящий — рассказ, документы и сроки собраны в одно досье.',
      'Час с юристом по видео: он уже прочитал ваше досье.',
      'Юрист ведёт дело: вы видите стадию, записанную работу и отчёт каждый месяц.',
    ],
    pause: 'Остановить пример',
    play: 'Показать пример',
  },
  // Узбекский — кириллицей, как весь translations.js; латиницу (выбор «Oʻzbekcha») даёт latinize в useText
  uz: {
    whyTitle: 'Кимга қандай фойда',
    client: 'Мижозга',
    lawyer: 'Юристга',
    clientRows: [
      ['Юристни танишлар орқали излаш', 'Текширилган юристлар каталоги', 'Ихтисослик, рейтинг ва шарҳлар ёзилишдан олдин кўринади.'],
      ['Шаҳарнинг нариги четига бориш', 'Уйдан видеоқўнғироқ', 'Қўнғироқ ва ёзишма браузерда очилади.'],
      ['Нима учун тўлаётганини билмай тўлаш', 'Шартлар олдиндан кўринади', 'Пул платформада сақланади ва маслаҳатдан кейин юристга ўтади.'],
      ['Қонунни ёлғиз ўзи тушунишга уриниш', 'AI содда тилда тушунтиради', 'Жавоб текшириш мумкин бўлган моддаларга ҳаволалар билан берилади.'],
    ],
    lawyerRows: [
      ['Мижозларни ўзи излаш', 'Аризалар кабинетга келади', 'Қабул қилиш ёки рад этиш — битта тугма.'],
      ['Қўнғироқ қилиб эслатиб юриш', 'Жадвални платформа юритади', 'Мижоз бўш вақтни танлайди, эслатма иккалангизга келади.'],
      ['Тўловни ундириб юриш', 'Мижоз учрашувдан олдин тўлайди', 'Маслаҳатдан кейин сумма балансингизга тушади.'],
      ['Даромадни дафтарда ҳисоблаш', 'Ҳисоботлар кабинетда', 'Ойлар бўйича даромад ва аризадан якунгача бўлган йўл.'],
    ],
    routeTitle: 'Битта маслаҳатнинг йўли',
    routeNote: 'Тўлдирилган қадамларни сиз бажарасиз, қолганини — платформа.',
    route: [
      ['Мижоз вақтни танлади ва тўлади', 'пул ушлаб турилади'],
      ['Сиз аризани қабул қилдингиз', 'битта тугма', true],
      ['Сизга ва мижозга эслатма', 'учрашувдан бир соат олдин'],
      ['Видеомаслаҳат', 'браузерда', true],
      ['Мижоз баҳо қолдирди', 'рейтинг янгиланди'],
      ['Сумма балансингизда', 'ечиб олиш мумкин'],
    ],
    faq: [
      { q: 'AI юрист ўрнини боса оладими?', a: 'Йўқ. AI вазиятни ва биринчи қадамларни тушунишга ёрдам беради ҳамда қонун моддаларини кўрсатади. Суд, шартномалар ва баҳсли ҳолатлар учун юрист керак — AI мавзуингиз бўйича ёзилишни ўзи таклиф қилади.' },
      { q: 'Маслаҳат учун тўлов қандай ўтади?', a: 'Ёзилиш пайтида тўлайсиз. Пул платформада сақланади ва маслаҳат бўлиб ўтгандан кейин юристга ўтади.' },
    ],
    theme: 'Ёруғ ёки қоронғи мавзу',
    shotAlt: 'Мижоз кабинети: иш бўйича муддат ва воқеалар',
    storyLabel: 'Битта иш мисоли',
    story: [
      'Сиз ёзасиз: «Икки ойдан бери маош тўланмаяпти». AI жавоб беради ва қонун моддаларини кўрсатади.',
      'Низо ҳақиқий — ҳикоянгиз, ҳужжатлар ва муддатлар битта иш папкасига йиғилади.',
      'Юрист билан бир соат видеода: у папкангизни аллақачон ўқиган.',
      'Юрист ишни юритади: босқични, ёзилган ишни ва ҳар ойлик ҳисоботни кўрасиз.',
    ],
    pause: 'Мисолни тўхтатиш',
    play: 'Мисолни кўрсатиш',
  },
  en: {
    whyTitle: 'Who gets what',
    client: 'For clients',
    lawyer: 'For lawyers',
    clientRows: [
      ['Asking around for a lawyer', 'A catalogue of verified lawyers', 'Practice area, rating and reviews are visible before you book.'],
      ['Travelling across the city', 'A video call from home', 'The call and the chat open in your browser.'],
      ['Paying without knowing for what', 'Terms are visible in advance', 'The money is held by the platform and goes to the lawyer after the consultation.'],
      ['Working out the law alone', 'AI explains in plain language', 'The answer links to the articles so you can check it.'],
    ],
    lawyerRows: [
      ['Looking for clients yourself', 'Requests arrive in your console', 'Accept or decline with one button.'],
      ['Calling and reminding', 'The platform keeps the schedule', 'The client picks a free slot and both of you get a reminder.'],
      ['Chasing payment', 'The client pays before the meeting', 'After the consultation the amount lands on your balance.'],
      ['Counting income in a notebook', 'Reports in your console', 'Income by month and the path from request to completion.'],
    ],
    routeTitle: 'The path of one consultation',
    routeNote: 'You do the filled steps; the platform does the rest.',
    route: [
      ['The client picked a time and paid', 'money on hold'],
      ['You accepted the request', 'one button', true],
      ['A reminder to you and the client', 'an hour before'],
      ['Video consultation', 'in the browser', true],
      ['The client left a rating', 'rating updated'],
      ['The amount is on your balance', 'ready to withdraw'],
    ],
    faq: [
      { q: 'Can AI replace a lawyer?', a: 'No. AI helps you understand the situation and the first steps, and shows the articles of law. For court, contracts and disputed cases you need a lawyer — the AI will offer to book one on your topic.' },
      { q: 'How is a consultation paid for?', a: 'You pay when you book. The money is held by the platform and goes to the lawyer once the consultation has taken place.' },
    ],
    theme: 'Light or dark theme',
    shotAlt: 'Client cabinet: the case deadline and events on the thread',
    storyLabel: 'One case, as an example',
    story: [
      'You write: “My salary has not been paid for two months.” The AI answers and shows the articles of law.',
      'The dispute is real — your story, documents and deadlines go into one case file.',
      'An hour with a lawyer on video: they have already read your case file.',
      'The lawyer runs the case: you see the stage, the recorded work and a report every month.',
    ],
    pause: 'Stop the example',
    play: 'Show the example',
  },
};

const useText = () => {
  const { language, getCurrentLanguage } = useTranslation();
  const x = TEXT[language] || TEXT.ru;
  return getCurrentLanguage().code === 'uzl' ? latinize(x) : x;
};

/** Два дополнительных вопроса для FAQ главной (в том же виде, что landing.faq). */
export const useExtraFaq = () => useText().faq;

const Swap = ({ title, rows }) => (
  <div className="lx-swap">
    <h3>{title}</h3>
    {rows.map(([was, now, note]) => (
      <div key={was}>
        <s>{was}</s>
        <div><b>{now}</b><span>{note}</span></div>
      </div>
    ))}
  </div>
);

/** Раздел «Что меняется»: боль → решение, отдельно для клиента и юриста. */
export const WhySection = () => {
  const x = useText();
  return (
    <section id="why" className="land-sec">
      <h2>{x.whyTitle}</h2>
      <div>
        <Swap title={x.client} rows={x.clientRows} />
        <Swap title={x.lawyer} rows={x.lawyerRows} />
      </div>
    </section>
  );
};

/** Путь одной консультации — что из шести шагов делает юрист, а что платформа. */
export const ConsultationRoute = () => {
  const x = useText();
  return (
    <div className="lx-route">
      <h3>{x.routeTitle}</h3>
      <p>{x.routeNote}</p>
      <ol>
        {x.route.map(([step, note, mine], i) => (
          <li key={step} style={{ '--i': i }} className={[mine && 'lx-me', i === x.route.length - 1 && 'lx-done'].filter(Boolean).join(' ') || undefined}>
            {step}<small>{note}</small>
          </li>
        ))}
      </ol>
    </div>
  );
};

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Живой путь в первом экране: нить сама проходит четыре шага одного дела, под ней — что происходит на шаге.
 * Замирает, когда человек начинает писать свой вопрос; на шаге «час с юристом» знак в шапке сплетается.
 */
export const LivePath = () => {
  const x = useText();
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(() => !calm());
  const met = useRef(false);

  useEffect(() => {
    if (!run) return undefined;
    const id = setInterval(() => { if (!document.hidden) setStep((n) => (n + 1) % 4); }, 3600);
    return () => clearInterval(id);
  }, [run]);

  useEffect(() => {
    if (step === 2 && !met.current) { met.current = true; meetLogo(); }
  }, [step]);

  useEffect(() => {
    const stop = (e) => { if (e.target.matches?.('.land-hero textarea')) { setRun(false); setStep(0); } };
    document.addEventListener('focusin', stop);
    return () => document.removeEventListener('focusin', stop);
  }, []);

  return (
    <div className="lx-live">
      <PathLine step={step} />
      <p className="lx-story" key={step}><b>{x.storyLabel}.</b> {x.story[step]}</p>
      <button type="button" className="lx-live-btn" onClick={() => setRun(!run)}>{run ? x.pause : x.play}</button>
    </div>
  );
};

/** Снимок кабинета клиента справа в первом экране (только на широком экране; картинка — фоном, на телефоне не грузится). */
export const HeroShot = () => <div className="lx-shot" role="img" aria-label={useText().shotAlt} />;

/** Кнопка темы (тот же ключ localStorage 'theme', что в кабинете клиента) и блик за курсором. */
export const ThemeGloss = () => {
  const x = useText();
  const { language } = useTranslation();

  // Разделы и строки проявляются, когда до них доходят; без JS и при «меньше движения» всё видно сразу
  useEffect(() => {
    const root = document.querySelector('.land');
    if (!root || calm() || !('IntersectionObserver' in window)) return undefined;
    root.classList.add('lx-anim');
    const io = new IntersectionObserver((list) => list.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('lx-in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -10% 0px' });
    root.querySelectorAll('.land-sec, .land-console, .lx-swap > div, .lx-route li').forEach((el) => io.observe(el));
    return () => { io.disconnect(); root.classList.remove('lx-anim'); };
  }, [language]);
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');

  useEffect(() => {
    const el = document.documentElement;
    const prev = el.getAttribute('data-theme');
    el.setAttribute('data-theme', dark ? 'dark' : 'light');
    // уходя с главной, возвращаем тему, которую выставил кабинет или страница входа
    return () => (prev ? el.setAttribute('data-theme', prev) : el.removeAttribute('data-theme'));
  }, [dark]);

  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return undefined;
    const onMove = (e) => document.documentElement.style.setProperty('--gx', `${(e.clientX / window.innerWidth - 0.5) * 60}px`);
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const toggle = () => {
    localStorage.setItem('theme', dark ? 'light' : 'dark');
    setDark(!dark);
  };

  return (
    <>
      <span className="lx-gloss" aria-hidden="true"><i /></span>
      <button type="button" className="lx-theme" onClick={toggle} aria-label={x.theme} title={x.theme} aria-pressed={dark}>
        {dark
          ? <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5" /></svg>
          : <svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>}
      </button>
    </>
  );
};

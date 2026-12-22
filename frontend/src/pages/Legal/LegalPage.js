import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Container, Typography } from '@mui/material';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { tokenColors as C } from '../../theme/tokenColors';
import useCabinetLook from '../../hooks/useCabinetLook';
import Logo from '../../components/Brand/Logo';
import { latinize } from '../../utils/uzLatin';
import { useTranslation } from '../../i18n';
import './legal.css';

export const DOCUMENTS = {
  ru: {
    updated: 'Редакция от 13 августа 2026 года', operator: "Оператор: ООО «AXELION», Ташкент, Узбекистан", contact: 'Контакт: support@maslaxat.uz', docs: 'Документы', short: { terms: 'Оферта', privacy: 'Конфиденциальность', refund: 'Возврат' },
    terms: {
      title: 'Публичная оферта и условия использования',
      intro: 'Используя eMaslaXat или создавая аккаунт, пользователь принимает эти условия. Платные услуги оформляются только после отображения цены и условий оплаты.',
      sections: [
        ['1. Назначение платформы', 'eMaslaXat предоставляет техническую площадку для AI-справки, работы с документами и связи с независимыми юристами. AI-ответ является информационным и не заменяет индивидуальную юридическую консультацию.'],
        ['2. Аккаунт пользователя', 'Пользователь сообщает достоверные данные, защищает доступ к аккаунту и не передаёт его третьим лицам. Действия из аккаунта считаются совершёнными его владельцем до сообщения о компрометации.'],
        ['3. Юристы и консультации', 'Юристы оказывают услуги самостоятельно и несут ответственность за профессиональные рекомендации. Платформа проверяет заявленные документы профиля, но не гарантирует конкретный результат дела.'],
        ['4. Цена и оплата', 'Стоимость и продолжительность показываются до бронирования. Если применяется отложенное списание, оно выполняется по условиям, показанным перед подтверждением. История платежей доступна в аккаунте.'],
        ['5. Допустимое использование', 'Запрещены незаконные действия, вмешательство в работу сервиса, загрузка вредоносных файлов, выдача себя за другое лицо и распространение чужих персональных данных без основания.'],
        ['6. Ответственность', 'Платформа не отвечает за решения, принятые только на основании AI-справки, перебои внешних провайдеров и обстоятельства вне разумного контроля. Ограничение не применяется там, где ответственность обязательна по закону.'],
        ['7. Изменения условий', 'Новая редакция публикуется на этой странице. Существенные изменения сообщаются через интерфейс или email. Продолжение использования после вступления изменений в силу означает принятие новой редакции.'],
      ],
    },
    privacy: { updated: "Редакция от 22 декабря 2026 года",
      title: 'Политика конфиденциальности',
      intro: 'Политика описывает обработку персональных данных пользователей eMaslaXat и применяется к сайту, кабинетам, чатам, документам и видеоконсультациям.',
      sections: [
        ["1. Какие данные обрабатываются", "Имя, email, телефон, роль, профиль юриста, настройки, обращения, вопросы elɘx и ответы, документы, сообщения, сведения о консультациях и статусы платежей. Звук консультации обрабатывается, только если обе стороны согласились на расшифровку. Полные реквизиты банковских карт и CVV платформа не хранит."],
        ['2. Цели обработки', 'Регистрация и защита аккаунта, оказание услуг, бронирование, связь сторон, платежный учёт, поддержка, предотвращение мошенничества, соблюдение закона и улучшение качества сервиса.'],
        ['3. Основания', 'Обработка выполняется для исполнения пользовательского соглашения, на основании согласия, законного интереса по защите сервиса и требований применимого законодательства Республики Узбекистан.'],
        ["4. Получатели и обработчики", "Мы передаём только то, что нужно для работы сервиса:", ["ответы elɘx: AXELION и Microsoft Azure;", "если включено на сервере: Anthropic (Claude) и сервис распознавания речи;", "хостинг: Railway; сеть и сайт: Cloudflare, через него идут и запросы к elɘx;", "SMS: Eskiz, письма: почтовый сервис;", "уведомления на телефон: Google и Apple, в Telegram: если вы его привязали;", "видеовстречи: Zoom, если его подключил юрист;", "платежи: Payme и Click;", "вход: Apple, Google, Telegram или LinkedIn, если вы выбрали этот способ;", "юрист, которого вы выбрали: данные, нужные для консультации."], "Мы не продаём данные и не передаём их для рекламы."],
        ["5. Документы и ИИ", "Когда вы задаёте вопрос elɘx, просите разобрать дело или составить документ, мы передаём текст вопроса, переписку в беседе, описание дела и приложенные файлы компании AXELION и в облако Microsoft Azure; запросы идут через сеть Cloudflare. Цель: подготовить ответ по законам Узбекистана, разбор дела или документ. Данные уходят только после вашего согласия: мы спрашиваем его при регистрации или при первом входе и храним ответ с датой. Отозвать согласие можно в настройках. Не загружайте данные третьих лиц без законного основания. Если вы отдельно включите память, elɘx запомнит из ваших сообщений имя, язык и до 20 коротких фактов о вас, например город и занятие, и будет учитывать их в следующих ответах; для этого они передаются тем же получателям. По умолчанию память выключена."],
        ["6. Срок хранения", "Данные хранятся, пока действует аккаунт. После заявки на удаление мы удаляем аккаунт и личные данные в течение 30 дней и присылаем подтверждение. Удаляются профиль, беседы с elɘx, дела, документы, сообщения и консультации. Записи о платежах хранятся столько, сколько требует закон. Запомненное elɘx хранится, пока вы не удалите строку, беседу, из которой она взята, или аккаунт либо не выключите память: «Настройки», «Что elɘx помнит обо мне»."],
        ["7. Права пользователя", "Можно запросить доступ, исправление, экспорт или удаление данных и отозвать согласие. Удалить аккаунт можно в приложении: «Настройки», затем «Удалить аккаунт», или на странице emaslaxat.com/delete-account. Если доступа к аккаунту нет, напишите с его почты на support@maslaxat.uz."],
        ['8. Безопасность', 'Используются разграничение ролей, шифрование соединения, журналирование, 2FA для привилегированных ролей и ограничение доступа к документам. Абсолютная безопасность передачи данных не может быть гарантирована.'],
      ],
    },
    refund: {
      title: 'Правила отмены и возврата',
      intro: 'Возврат зависит от состояния консультации и подтверждения платёжного провайдера. Статус заявки отображается в аккаунте.',
      sections: [
        ['1. До начала консультации', 'При отмене до начала консультации внутренний резерв снимается, а возврат ставится в очередь. Фактическое зачисление зависит от подтверждения Payme и банка пользователя.'],
        ['2. После начала', 'После фактического начала консультации автоматический полный возврат обычно недоступен. Пользователь может открыть спор, если услуга не состоялась, связь была непригодна или имело место существенное нарушение.'],
        ['3. Подтверждение провайдера', 'Статус «возврат запрошен» не означает зачисление. Возврат считается завершённым только после подтверждения Payme. Банковская обработка может занять дополнительное время.'],
        ['4. Подписки и бесплатные услуги', 'Неиспользованная платная подписка рассматривается по обращению. Использованные AI-запросы, консультации и предоставленные цифровые услуги учитываются при расчёте возможного возврата.'],
        ['5. Как подать обращение', 'Напишите на support@maslaxat.uz, укажите email аккаунта, номер консультации, сумму, дату и причину. Не отправляйте CVV, пароль или полный номер карты.'],
        ['6. Срок рассмотрения', 'Обращение регистрируется и рассматривается в разумный срок. Если требуется проверка юриста или провайдера, пользователь получает промежуточный статус.'],
      ],
    },
  },
  uz: {
    updated: '2026 йил 13 август таҳрири', operator: "Оператор: «AXELION» МЧЖ, Тошкент, Ўзбекистон", contact: 'Алоқа: support@maslaxat.uz', docs: 'Ҳужжатлар', short: { terms: 'Оферта', privacy: 'Махфийлик', refund: 'Пулни қайтариш' },
    terms: { title: 'Оммавий оферта ва фойдаланиш шартлари', intro: 'eMaslaXatдан фойдаланиш ёки аккаунт яратиш орқали фойдаланувчи ушбу шартларни қабул қилади.', sections: [['1. Платформа вазифаси', 'eMaslaXat AI маълумотномаси, ҳужжатлар билан ишлаш ва мустақил юристлар билан боғланиш учун техник платформа тақдим этади. AI жавоби шахсий юридик консультация ўрнини босмайди.'], ['2. Аккаунт', 'Фойдаланувчи ҳаққоний маълумот беради ва аккаунт хавфсизлигини таъминлайди.'], ['3. Юристлар', 'Юристлар хизматни мустақил кўрсатади ва ўз профессионал тавсиялари учун жавоб беради. Платформа иш натижасини кафолатламайди.'], ['4. Нарх ва тўлов', 'Нарх ва давомийлик тасдиқлашдан олдин кўрсатилади. Кечиктирилган ечиб олиш шартлари бронлаш пайтида кўрсатилади.'], ['5. Тақиқлар', 'Ноқонуний ҳаракатлар, зарарли файллар, бошқа шахс номидан фойдаланиш ва асоссиз шахсий маълумот тарқатиш тақиқланади.'], ['6. Жавобгарлик', 'Платформа фақат AI маълумоти асосида қабул қилинган қарорлар ёки ташқи провайдер узилишлари учун қонунда белгиланган чегарада жавоб бермайди.'], ['7. Ўзгаришлар', 'Янги таҳрир ушбу саҳифада эълон қилинади. Муҳим ўзгаришлар интерфейс ёки email орқали хабар қилинади.']] },
    privacy: { updated: "2026 йил 22 декабрь таҳрири", title: 'Махфийлик сиёсати', intro: 'Сиёсат eMaslaXatда шахсий маълумотлар қандай қайта ишланишини тушунтиради.', sections: [["1. Маълумотлар", "Исм, email, телефон, роль, юрист профили, созламалар, мурожаатлар, elɘx’га саволлар ва жавоблар, ҳужжатлар, хабарлар, консультация ва тўлов ҳолатлари. Консультация овози фақат икки томон матнга айлантиришга рози бўлса қайта ишланади. Тўлиқ карта рақами ва CVV сақланмайди."], ['2. Мақсадлар', 'Рўйхатдан ўтиш, хавфсизлик, хизмат кўрсатиш, бронлаш, алоқа, тўлов ҳисоби, қўллаб-қувватлаш ва фирибгарликдан ҳимоя.'], ['3. Асослар', 'Шартномани бажариш, розилик, хизматни ҳимоя қилиш манфаати ва Ўзбекистон қонунчилиги талаблари.'], ["4. Олувчилар", "Фақат хизмат ишлаши учун зарур маълумот берилади:", ["elɘx жавоблари: AXELION ва Microsoft Azure;", "серверда ёқилган бўлса: Anthropic (Claude) ва нутқни таниш хизмати;", "хостинг: Railway; тармоқ ва сайт: Cloudflare, elɘx’га сўровлар ҳам у орқали ўтади;", "SMS: Eskiz, хатлар: почта хизмати;", "телефонга билдиришномалар: Google ва Apple, Telegram’га: уни уласангиз;", "видеоучрашувлар: Zoom, агар юрист уни улаган бўлса;", "тўловлар: Payme ва Click;", "кириш: Apple, Google, Telegram ёки LinkedIn, агар шу усулни танласангиз;", "сиз танлаган юрист: консультация учун зарур маълумотлар."], "Биз маълумотларни сотмаймиз ва реклама учун бермаймиз."], ["5. Ҳужжатлар ва СИ", "elɘx’га савол берганингизда, ишни таҳлил қилишни ёки ҳужжат тузишни сўраганингизда савол матни, суҳбатдаги ёзишма, иш тавсифи ва илова қилинган файллар AXELION компаниясига ва Microsoft Azure булутига юборилади; сўровлар Cloudflare тармоғи орқали ўтади. Мақсад: Ўзбекистон қонунлари бўйича жавоб, иш таҳлили ёки ҳужжат тайёрлаш. Маълумот фақат розилигингиздан кейин юборилади: уни рўйхатдан ўтишда ёки биринчи киришда сўраймиз ва жавобни санаси билан сақлаймиз. Розиликни созламаларда қайтариб олиш мумкин. Учинчи шахс маълумотини қонуний асоссиз юкламанг. Хотирани алоҳида ёқсангиз, elɘx хабарларингиздан исмингиз, тилингиз ва сиз ҳақингиздаги 20 тагача қисқа фактни, масалан, шаҳар ва машғулотни эслаб қолади ва кейинги жавобларда ҳисобга олади; бунинг учун улар шу олувчиларга юборилади. Хотира дастлаб ўчиқ бўлади."], ["6. Сақлаш", "Маълумот аккаунт фаол бўлган даврда сақланади. Ўчириш аризасидан кейин аккаунт ва шахсий маълумотларни 30 кун ичида ўчирамиз ва тасдиқ юборамиз. Профиль, elɘx билан суҳбатлар, ишлар, ҳужжатлар, хабарлар ва консультациялар ўчирилади. Тўлов ёзувлари қонун талаб қилган муддатда сақланади. elɘx эслаб қолган маълумот сиз қаторни, у олинган суҳбатни ёки аккаунтни ўчиргунингизча ёхуд хотирани ўчириб қўйгунингизча сақланади: «Созламалар», «elɘx мен ҳақимда нимани эслаб қолган»."], ["7. Ҳуқуқлар", "Маълумотни олиш, тузатиш, экспорт қилиш ёки ўчиришни сўраш ва розиликни қайтариб олиш мумкин. Аккаунтни иловада, «Созламалар» бўлимида ёки emaslaxat.com/delete-account саҳифасида ўчириш мумкин. Аккаунтга кира олмасангиз, унинг почтасидан support@maslaxat.uz манзилига ёзинг."], ['8. Хавфсизлик', 'Роллар, шифрланган алоқа, журналлар, 2FA ва ҳужжатларга кириш назорати қўлланади.']] },
    refund: { title: 'Бекор қилиш ва пул қайтариш қоидалари', intro: 'Қайтариш консультация ҳолати ва тўлов провайдери тасдиғига боғлиқ.', sections: [['1. Бошланишидан олдин', 'Консультация бошланишидан олдин бекор қилинса, ички резерв ечилади ва қайтариш навбатга қўйилади.'], ['2. Бошланганидан кейин', 'Консультация бошланганидан кейин автоматик тўлиқ қайтариш одатда мавжуд эмас. Хизмат амалга ошмаган бўлса, низо очиш мумкин.'], ['3. Провайдер тасдиғи', '«Қайтариш сўралди» ҳолати пул тушганини англатмайди. Қайтариш Payme тасдиғидан кейин якунланади.'], ['4. Обуналар', 'Фойдаланилмаган обуна мурожаат асосида кўриб чиқилади; ишлатилган хизматлар ҳисобга олинади.'], ['5. Мурожаат', 'support@maslaxat.uz га аккаунт email, консультация рақами, сумма, сана ва сабабни юборинг. CVV ёки тўлиқ карта рақамини юборманг.'], ['6. Муддат', 'Мурожаат оқилона муддатда кўриб чиқилади, зарур бўлса оралиқ ҳолат берилади.']] },
  },
  en: {
    updated: 'Effective 13 August 2026', operator: "Operator: AXELION LLC, Tashkent, Uzbekistan", contact: 'Contact: support@maslaxat.uz', docs: 'Documents', short: { terms: 'Terms', privacy: 'Privacy', refund: 'Refunds' },
    terms: { title: 'Public offer and terms of use', intro: 'By using eMaslaXat or creating an account, the user accepts these terms.', sections: [['1. Platform purpose', 'eMaslaXat provides technical tools for AI information, documents and communication with independent lawyers. AI output is informational and is not individual legal advice.'], ['2. Account', 'Users provide accurate information, protect account access and remain responsible for account activity until compromise is reported.'], ['3. Lawyers', 'Lawyers provide services independently and remain responsible for professional advice. Verification does not guarantee a specific case outcome.'], ['4. Price and payment', 'Price and duration are displayed before confirmation. Deferred charging terms are shown during booking.'], ['5. Acceptable use', 'Illegal activity, service interference, malicious files, impersonation and unlawful disclosure of personal data are prohibited.'], ['6. Liability', 'To the extent permitted by law, the platform is not liable for decisions based solely on AI information or failures of external providers.'], ['7. Changes', 'New versions are published here. Material changes are communicated through the interface or email.']] },
    privacy: { updated: "Effective 22 December 2026", title: 'Privacy policy', intro: 'This policy explains how eMaslaXat processes personal data across the website, accounts, chats, documents and consultations.', sections: [["1. Data collected", "Name, email, phone, role, lawyer profile, settings, support requests, questions to elɘx and its answers, documents, messages, consultations and payment statuses. Consultation audio is processed only if both sides agreed to a transcript. Full card details and CVV are not stored."], ['2. Purposes', 'Registration, account security, service delivery, booking, communication, payment accounting, support, fraud prevention and legal compliance.'], ['3. Legal bases', 'Contract performance, consent, legitimate security interests and applicable laws of Uzbekistan.'], ["4. Recipients", "We share only what the service needs to work:", ["elɘx answers: AXELION and Microsoft Azure;", "if enabled on the server: Anthropic (Claude) and a speech recognition service;", "hosting: Railway; network and website: Cloudflare, which also carries requests to elɘx;", "SMS: Eskiz, email: a mail service;", "phone notifications: Google and Apple, Telegram: if you linked it;", "video meetings: Zoom, if the lawyer connected it;", "payments: Payme and Click;", "sign-in: Apple, Google, Telegram or LinkedIn, if you choose that method;", "the lawyer you choose: the data needed for the consultation."], "We do not sell data or share it for advertising."], ["5. Documents and AI", "When you ask elɘx a question, request a case review or a document, we send the question, the conversation, the case description and the attached files to AXELION and to the Microsoft Azure cloud; requests pass through the Cloudflare network. The purpose is to prepare an answer under the laws of Uzbekistan, a case review or a document. Data is sent only after you agree: we ask when you register or first sign in and store your answer with its date. You can withdraw consent in Settings. Do not upload third-party data without a lawful basis. If you separately turn on memory, elɘx remembers your name, language and up to 20 short facts about you from your messages, such as your city and occupation, and uses them in later answers; for this they are sent to the same recipients. Memory is off by default."], ["6. Retention", "Data is kept while the account is active. After a deletion request we delete the account and personal data within 30 days and send a confirmation. This covers the profile, elɘx chats, cases, documents, messages and consultations. Payment records are kept for as long as the law requires. What elɘx remembers is kept until you delete the line, the conversation it came from or your account, or turn memory off: Settings, What elɘx remembers about me."], ["7. Your rights", "You can request access, correction, export or deletion and withdraw consent. Delete the account in the app under Settings, Delete account, or at emaslaxat.com/delete-account. If you cannot access the account, write from its email address to support@maslaxat.uz."], ['8. Security', 'Role controls, encrypted transport, logging, privileged-role 2FA and document access controls are used.']] },
    refund: { title: 'Cancellation and refund policy', intro: 'Refunds depend on consultation status and payment-provider confirmation.', sections: [['1. Before consultation', 'Cancellation before the consultation starts releases internal escrow and queues a refund. Actual crediting depends on Payme and the user bank.'], ['2. After consultation starts', 'An automatic full refund is generally unavailable after service starts. A dispute may be opened if the service did not take place or materially failed.'], ['3. Provider confirmation', '“Refund requested” does not mean credited. A refund completes only after Payme confirmation.'], ['4. Subscriptions', 'Unused paid subscriptions are reviewed on request; consumed digital services are considered in the calculation.'], ['5. Requesting a refund', 'Email support@maslaxat.uz with account email, consultation ID, amount, date and reason. Never send CVV, password or a full card number.'], ['6. Review period', 'Requests are reviewed within a reasonable period and an interim status is provided when provider checks are needed.']] },
  },
};

const PATHS = { terms: '/terms', privacy: '/privacy', refund: '/refund-policy' };

const LegalPage = ({ documentType }) => {
  const navigate = useNavigate();
  const { language, latin } = useTranslation();
  useCabinetLook();
  const locale = latin ? latinize(DOCUMENTS.uz) : (DOCUMENTS[language] || DOCUMENTS.ru);
  const document = locale[documentType] || locale.terms;

  return (
    <Box sx={{ minHeight: '100vh', background: 'var(--shell-bg, var(--canvas))', position: 'relative', overflowX: 'hidden' }}>
      <Box sx={{ position: 'relative', zIndex: 2 }}>
        <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 5, backdropFilter: 'blur(18px)', bgcolor: 'color-mix(in srgb, var(--canvas) 72%, transparent)', borderBottom: `1px solid ${C.borderLight}` }}>
          <Container maxWidth="md" sx={{ py: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Box component="a" href="/" aria-label="eMaslaXat" onClick={(e) => { e.preventDefault(); navigate('/'); }} sx={{ display: 'flex' }}><Logo height={30} /></Box>
            <LanguageSwitcher variant="dropdown" />
          </Container>
        </Box>
        <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
          <Box className="auth-sheet" sx={{ p: { xs: 3, md: 6 } }}>
            <nav className="legal-docs" aria-label={locale.docs}>
              {['terms', 'privacy', 'refund'].map((k) => <a key={k} href={PATHS[k]} aria-current={(documentType || 'terms') === k ? 'page' : undefined} onClick={(e) => { e.preventDefault(); navigate(PATHS[k]); }}>{locale.short[k]}</a>)}
            </nav>
            <Typography variant="h3" sx={{ fontSize: { xs: 26, md: 38 }, fontWeight: 600, color: C.textDark, mb: 2 }}>{document.title}</Typography>
            <Typography sx={{ color: C.textMuted, fontSize: 13 }}>{document.updated || locale.updated}</Typography>
            <Typography sx={{ color: C.textMuted, fontSize: 13 }}>{locale.operator} · {locale.contact}</Typography>
            <Typography sx={{ color: C.textSecondary, lineHeight: 1.75, mt: 3, mb: 4 }}>{document.intro}</Typography>
            {document.sections.map(([title, text, list, after]) => (
              <Box key={title} component="section" sx={{ mb: 3.5 }}>
                <Typography variant="h6" sx={{ color: C.textDark, fontWeight: 500, mb: 1 }}>{title}</Typography>
                <Typography sx={{ color: C.textSecondary, lineHeight: 1.75 }}>{text}</Typography>
                {list && <Box component="ul" sx={{ color: C.textSecondary, lineHeight: 1.75, pl: 2.5, my: 1 }}>{list.map((item) => <li key={item}>{item}</li>)}</Box>}
                {after && <Typography sx={{ color: C.textSecondary, lineHeight: 1.75 }}>{after}</Typography>}
              </Box>
            ))}
          </Box>
        </Container>
      </Box>
    </Box>
  );
};

export default LegalPage;

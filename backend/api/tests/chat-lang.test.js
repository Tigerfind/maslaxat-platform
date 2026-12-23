const { speechLang, turnLang, textLang } = require('../src/services/chatLang');

const turn = (text, prev, extra = {}) => turnLang({ text, prev, ui: 'ru', ...extra });

test.each([
  ['What u mean ?', 'ru', 'en'],
  ['How do I get my deposit back?', 'ru', 'en'],
  ['Меня уволили без предупреждения, что делать?', 'en', 'ru'],
  ["Ishdan bo'shatishdi, nima qilay?", 'ru', 'uzl'],
  ['Мени ишдан бўшатишди, нима қилай?', 'en', 'uz'],
  ['Мени ишдан бушатишди нима килай', 'ru', 'uz'],
  ['Ijara shartnomasi bo‘yicha depozitni qaytarishmayapti', 'en', 'uzl'],
  ['ok', 'uzl', 'uzl'],
  ['IT Park', 'en', 'en'],
  ['Dilnoza Karimova', 'ru', 'ru'],
  ['15 000 000 so‘m', 'en', 'en'],
  ['Toshkent', 'en', 'en'],
  ['Иванов Пётр', 'en', 'en'],
  ['yes', 'ru', 'ru'],
  ['Да', 'en', 'en'],
  ['Rahmat', 'en', 'en'],
  ['а если он откажется?', 'en', 'ru'],
  ['what if he refuses?', 'ru', 'en'],
  ['Ответь на английском', 'ru', 'en'],
  ['Explain in Uzbek please', 'en', 'uzl'],
  ['кириллицада ёзинг', 'uzl', 'uz'],
  ['My employer Akmal Yusupov from IT Park did not pay my salary', 'ru', 'en'],
  ['Работодатель ООО «Silk Road Tech» не платит зарплату', 'en', 'ru'],
])('%s (было %s) → %s', (text, prev, want) => expect(turn(text, prev)).toBe(want));

test('нажатый вариант язык не меняет', () => {
  expect(turn('Да, составьте претензию', 'en', { picked: true })).toBe('en');
});

test('первое слабое сообщение — язык интерфейса', () => {
  expect(turnLang({ text: 'ok', ui: 'uzl' })).toBe('uzl');
  expect(speechLang('42')).toBeNull();
});

test('язык готового ответа: цитаты и ссылки на статьи не в счёт', () => {
  expect(textLang('You can demand the deposit back within 10 days under ст. 541 ГК РУз «Арендатор вправе требовать возврата»; the landlord must pay.')).toBe('en');
  expect(textLang('Вы можете потребовать вернуть залог, и это нужно сделать письменно, по ст. 541 ГК РУз.')).toBe('ru');
});

test('промахи живого прогона 22.12', () => {
  expect(turnLang({ text: 'Как оформить развод через суд?', ui: 'ru' })).toBe('ru');
  expect(turnLang({ text: 'Тушунмадим, ўзбекча тушунтиринг', prev: 'en' })).toBe('uz');
  expect(turnLang({ text: 'Explain in Uzbek please', prev: 'uz' })).toBe('uzl');
  expect(turnLang({ text: 'ўзбекча, лотинда ёзинг', prev: 'ru' })).toBe('uzl');
  expect(turnLang({ text: '5 000 000', prev: speechLang('Қарзни қайтармаяпти, тилхат бор. Нима қилиш керак?'), ui: 'ru' })).toBe('uz');
});

test('приветствие и «кто ты» по-узбекски — уже речь; одно «салом» или «rahmat» язык беседы не меняет', () => {
  expect(speechLang('Salom, qalaysan')).toBe('uzl');
  expect(speechLang('sen kimsan')).toBe('uzl');
  expect(speechLang('Сен кимсан?')).toBe('uz');
  expect(speechLang('калайсиз')).toBe('uz');
  expect(speechLang('как ты')).toBe('ru');
  expect(turnLang({ text: 'rahmat', prev: 'ru', ui: 'ru' })).toBe('ru');
  expect(turnLang({ text: 'салом', prev: 'ru', ui: 'ru' })).toBe('ru');
});

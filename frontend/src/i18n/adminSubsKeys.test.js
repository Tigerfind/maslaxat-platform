import translations from './translations';

// Подписки и промокоды на план: у всех трёх языков одинаковый набор ключей
const same = (block) => {
  const ru = Object.keys(translations[block].ru).sort();
  for (const lang of ['uz', 'en']) expect(Object.keys(translations[block][lang]).sort()).toEqual(ru);
};

test('adminSubs и adminPromo одинаковы на ru/uz/en', () => {
  same('adminSubs');
  same('adminPromo');
  for (const lang of ['ru', 'uz', 'en']) {
    for (const k of ['promoAsk', 'promoField', 'promoApply', 'promoDone']) expect(translations.aiLimit[lang][k]).toEqual(expect.any(String));
    expect(translations.authFlow[lang].emailOff).toEqual(expect.any(String));
  }
});

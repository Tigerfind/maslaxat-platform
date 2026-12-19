import { autofill, factsOf, learn } from './autofill';

test('подставляет только известное и не трогает заполненное', () => {
  const facts = factsOf({ name: 'Рустам Алиев' }, 'lawyer', { client: { name: 'Азиза Каримова' }, lawyer: { name: 'Рустам Алиев' }, rate: 200000 });
  const blanks = ['заказчик', 'исполнитель', 'дата', 'паспорт заказчика', 'телефон заказчика', 'ставка', 'пропуск 1', 'дата рождения'];
  const { values, added } = autofill(blanks, { исполнитель: 'Адвокат А.' }, facts);
  expect(added).toBe(3);
  expect(values).toMatchObject({ заказчик: 'Азиза Каримова', исполнитель: 'Адвокат А.', ставка: '200 000' });
  expect(values.дата).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
  expect(Object.keys(values)).toHaveLength(4);
  expect(autofill(['ФИО', 'телефон'], {}, factsOf({ name: 'Азиза', phone: '+998901112233' }, 'client')).values).toEqual({ ФИО: 'Азиза', телефон: '+998901112233' });
});

test('анкета подставляется только в свои места и пополняется с листа', () => {
  const own = { fullName: 'Каримова Азиза Бахтияровна', passport: 'AA 1234567', address: 'г. Ташкент' };
  const blanks = ['заказчик', 'паспорт', 'паспорт заказчика', 'паспорт исполнителя', 'паспорт арендатора', 'адрес проживания', 'кем выдан паспорт', 'ПИНФЛ'];
  const { values } = autofill(blanks, {}, factsOf({ name: 'Азиза' }, 'client', null, own));
  expect(values).toEqual({ заказчик: own.fullName, паспорт: own.passport, 'паспорт заказчика': own.passport, 'адрес проживания': own.address });
  // юристу чужая анкета недоступна, а своя встаёт в места исполнителя
  expect(autofill(blanks, {}, factsOf({ name: 'Рустам' }, 'lawyer', null, { passport: 'AB 7654321' })).values).toEqual({ паспорт: 'AB 7654321', 'паспорт исполнителя': 'AB 7654321' });
  // клиент-предприниматель: свои ИНН и счёт встают в места заказчика и запоминаются с листа
  const shop = { firm: 'ИП Каримова', inn: '987654321' };
  expect(autofill(['наименование заказчика', 'ИНН заказчика', 'ИНН исполнителя'], {}, factsOf({ name: 'Азиза' }, 'client', null, shop)).values).toEqual({ 'наименование заказчика': shop.firm, 'ИНН заказчика': shop.inn });
  expect(learn(['расчётный счёт заказчика', 'лицензия'], { 'расчётный счёт заказчика': '2020 1', лицензия: '№ 5' }, 'client', {})).toEqual({ account: '2020 1' });
  // реквизиты юриста: лицензия, бюро, счёт; адрес исполнителя — адрес бюро; чужой ИНН не трогаем
  const firm = { license: '№ A-001', firm: 'Бюро «Пример»', firmAddress: 'г. Ташкент, офис 1', inn: '123456789', account: '2020 8000' };
  expect(autofill(['лицензия', 'наименование бюро', 'адрес исполнителя', 'ИНН', 'ИНН заказчика', 'расчётный счёт', 'гражданин'], {}, factsOf({ name: 'Рустам' }, 'lawyer', null, firm)).values)
    .toEqual({ лицензия: firm.license, 'наименование бюро': firm.firm, 'адрес исполнителя': firm.firmAddress, ИНН: firm.inn, 'расчётный счёт': firm.account });
  expect(learn(blanks, { паспорт: 'AA 1', 'паспорт арендатора': 'ZZ 9', 'кем выдан паспорт': 'ИИБ, 2020', ПИНФЛ: '123' }, 'client', { passport: 'AA 1' })).toEqual({ passportIssued: 'ИИБ, 2020' });
});

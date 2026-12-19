import { parseCommand, matchMatter, matchClients } from './commandParse';

test('разбирает срок с датой словами и цифрами', () => {
  expect(parseCommand('поставь срок Каримовой на 9 января', '2026-12-18')).toEqual({ title: 'Каримовой', day: '2027-01-09' });
  expect(parseCommand('срок подать жалобу до 25.12', '2026-12-18')).toEqual({ title: 'подать жалобу', day: '2026-12-25' });
  expect(parseCommand('Срок отзыв на иск к 3 марта 2027', '2026-12-18').day).toBe('2027-03-03');
  expect(parseCommand('срок жалоба на 5 мая', '2026-12-18').day).toBe('2027-05-05');
});

test('не выдумывает срок из обычного текста и невозможной даты', () => {
  expect(parseCommand('документы', '2026-12-18')).toBeNull();
  expect(parseCommand('срок жалоба на 31 февраля', '2026-12-18')).toBeNull();
  expect(parseCommand('срок жалоба на потом', '2026-12-18')).toBeNull();
});

test('находит дело по фамилии в косвенном падеже', () => {
  const matters = [{ id: 1, client: 'Тимур Юсупов', title: 'Долг' }, { id: 2, client: 'Азиза Каримова', title: 'Аренда' }];
  expect(matchMatter('Каримовой', matters).id).toBe(2);
  expect(matchMatter('подать жалобу', matters)).toBeNull();
});

test('отчёт по клиенту находится по фамилии в любом падеже и по короткой фамилии', () => {
  const clients = [{ id: 1, name: 'Тимур Юсупов' }, { id: 2, name: 'Азиза Каримова' }, { id: 3, name: 'Нина Ким' }];
  expect(matchClients('отчёт Каримовой', clients)).toEqual({ named: true, found: [clients[1]] });
  expect(matchClients('отчет по Киму', clients).found).toEqual([clients[2]]);
  expect(matchClients('юсуп', clients)).toEqual({ named: false, found: [clients[0]] });
  expect(matchClients('отчёт', clients).found).toEqual([]);
  expect(matchClients('шаблоны', clients).found).toEqual([]);
});

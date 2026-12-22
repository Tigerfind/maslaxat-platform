import { render, screen, fireEvent } from '@testing-library/react';
import { AskDock, answersOf, answersText, introOf } from './Questions';

vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k) }) }));

test('ответы уходят одним сообщением по строке на вопрос и читаются обратно', () => {
  const questions = [{ question: 'Кто вы?', options: ['Частное лицо'] }, { question: 'Сумма?', options: [] }, { question: 'Дата?', options: [] }];
  const text = answersText(questions, { 0: 'Частное лицо', 2: ' 1 ноября ' });
  expect(text).toBe('Кто вы? — Частное лицо\nДата? — 1 ноября');
  expect(answersOf(text)).toEqual(['Частное лицо', '1 ноября']);
  expect(answersText(questions, {})).toBe('');
});

test('вопросы у поля ввода: по одному, цифра выбирает вариант, после последнего уходит одно сообщение', () => {
  const onSend = vi.fn();
  const clarify = { questions: [{ question: 'Кто вы?', options: ['Частное лицо', 'Фирма'] }, { question: 'Сумма?', options: [] }] };
  render(<AskDock clarify={clarify} lang="ru" onSend={onSend} />);
  expect(screen.getByText('Кто вы?')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('region'), { key: '2' });
  expect(screen.getByText('Сумма?')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '20 млн' } });
  fireEvent.submit(screen.getByRole('textbox').closest('form'));
  expect(onSend).toHaveBeenCalledWith('Кто вы? — Фирма\nСумма? — 20 млн');
});

test('вводный текст — всё до первого вопроса, без его номера; вопросов в тексте нет — текст целиком', () => {
  const clarify = { question: 'Есть договор?', questions: [{ question: 'Есть договор?' }, { question: 'Когда съехали?' }] };
  expect(introOf('Залог **вернут**.\n\n1. **Есть договор?**\n2. Когда съехали?', clarify)).toBe('Залог **вернут**.');
  expect(introOf('По ст. 134 платят сразу. Ответьте на два вопроса.', clarify)).toBe('По ст. 134 платят сразу. Ответьте на два вопроса.');
  expect(introOf('Есть договор?', clarify)).toBe('');
});

import { render, screen, fireEvent } from '@testing-library/react';
import { AskDock, answersOf, answersText } from './Questions';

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

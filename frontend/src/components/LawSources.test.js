import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { LanguageProvider } from '../i18n';
import LawSources from './LawSources';
import { Found } from '../pages/AI/Thinking';
import AnswerSheet from '../pages/AI/AnswerSheet';

const show = (ui) => render(<LanguageProvider>{ui}</LanguageProvider>);
const SRC = { ref: 'ст. 51 Об инвестициях', head: 'Law on Investments, Article 51', heading: 'Foreign companies', text: 'Русский текст', original: { ref: 'ст. 51 Об инвестициях', title: 'Деятельность предприятий' } };

test('карточка: шапка на языке ответа, внутри пояснение и русский оригинал; сбой — повторное раскрытие просит снова', async () => {
  const explain = vi.fn().mockRejectedValueOnce(new Error('нет сети')).mockResolvedValue('In plain words.');
  const { container } = show(<LawSources sources={[SRC]} lang="en" explain={explain} />);
  const card = container.querySelector('details');
  expect(card.querySelector('summary').textContent).toBe('Law on Investments, Article 51');
  expect(explain).not.toHaveBeenCalled();
  const toggle = (open) => { card.open = open; fireEvent(card, new Event('toggle')); };
  toggle(true);
  await screen.findByText(/Could not write/);
  toggle(false); toggle(true);
  await screen.findByText('In plain words.');
  expect(explain).toHaveBeenLastCalledWith(SRC.ref, 'en');
  expect(screen.getByText('Original: the official text in Russian')).toBeTruthy();
  toggle(false); toggle(true);
  expect(explain).toHaveBeenCalledTimes(2); // удачное пояснение второй раз не просим
});

test('панель на компьютере: то же пояснение', async () => {
  const explain = vi.fn().mockResolvedValue('Oddiy so‘zlar bilan.');
  show(<Found sources={[{ ...SRC, ref: 'ст. 52', head: '52-modda' }]} lang="uzl" explain={explain} />);
  fireEvent.click(screen.getByRole('button', { name: '52-modda' }));
  await waitFor(() => expect(screen.getByText('Oddiy so‘zlar bilan.')).toBeTruthy());
});

test('цифра выбирает вариант; карточка вопросов над полем и открытое окно её не отдают', () => {
  const onOption = vi.fn();
  const clarify = { question: 'Is there a contract?', options: ['Yes', 'No'] };
  const sheet = (c) => <LanguageProvider><AnswerSheet blocks={{ verdict: 'x', clarify: c }} md={{ cites: [] }} lang="en" onOption={onOption} /></LanguageProvider>;
  const { rerender } = render(sheet(clarify));
  fireEvent.keyDown(window, { key: '2' });
  expect(onOption).toHaveBeenCalledWith('Is there a contract? — No');
  fireEvent.keyDown(window, { key: '2', repeat: true });
  rerender(sheet({ ...clarify, questions: [{ question: 'q', options: [] }] }));
  fireEvent.keyDown(window, { key: '1' });
  expect(onOption).toHaveBeenCalledTimes(1);
});

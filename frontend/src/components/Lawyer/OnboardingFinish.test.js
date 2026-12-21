import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { MissingList, PriceHint, ProfilePreview, StageLine } from './OnboardingFinish';

vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k, v) => (k === 'lawyerProfile.langNames' ? { uz: 'Узбекский' } : v ? `${k}:${JSON.stringify(v)}` : k) }) }));

const STEPS = ['Профиль', 'Специализация', 'Опыт', 'Образование', 'Достижения', 'Проверка'];

test('что осталось: пункт с шагом и кнопкой к нему; контакт — своей кнопкой', () => {
  const onStep = vi.fn(); const onContact = vi.fn();
  render(<MissingList missing={['price', 'verifiedContact']} steps={STEPS} onStep={onStep} onContact={onContact} />);
  expect(screen.getByText('onboarding.finStep:{"n":2,"title":"Специализация"}')).toBeTruthy();
  fireEvent.click(screen.getByText('onboarding.finFix'));
  expect(onStep).toHaveBeenCalledWith(1);
  fireEvent.click(screen.getByText('onboarding.finConfirm'));
  expect(onContact).toHaveBeenCalled();
});

test('карточка: без пустых разделов, «0 лет» и повтора города', () => {
  render(<ProfilePreview data={{ name: 'Shaxzod', location: 'Ташкент', region: 'ташкент', experience: 0, price: 0, languages: ['uz'], specializations: [], experiences: [], educations: [{ university: '' }], certificates: [] }} />);
  expect(screen.getByText('Ташкент · Узбекский')).toBeTruthy();
  expect(screen.queryByText('onboarding.experience')).toBeNull();
  expect(screen.queryByText('lawyerProfile.education')).toBeNull();
  expect(screen.queryByText(/lawyerProfile\.years/)).toBeNull();
});

test('нить шагов: текущий, пройденный и шаг с числом недостающего', () => {
  const onStep = vi.fn();
  render(<StageLine steps={STEPS} step={2} missing={['price', 'license', 'verifiedContact']} onStep={onStep} />);
  const tabs = screen.getAllByRole('tab');
  expect(tabs[2].getAttribute('aria-selected')).toBe('true');
  expect(tabs[0].closest('li').className).toBe('done');
  expect(tabs[1].closest('li').className).toBe('want');
  expect(tabs[1].textContent).toBe('Специализация2');
  fireEvent.click(tabs[5]);
  expect(onStep).toHaveBeenCalledWith(5);
});

test('шкала цены: без данных — прежняя строка; ниже обычного — так и пишем и даём поставить середину', () => {
  const onPick = vi.fn();
  const hint = { spec: 'family', count: 3, low: 150000, mid: 200000, high: 300000 };
  const { rerender } = render(<PriceHint hint={null} spec="family" price={100000} onPick={onPick} />);
  expect(screen.getByText('onboarding.priceFrom')).toBeTruthy();
  rerender(<PriceHint hint={hint} spec="family" price={100000} onPick={onPick} />);
  expect(screen.getByRole('status').textContent).toContain('onboarding.priceBelow');
  fireEvent.click(screen.getByRole('button'));
  expect(onPick).toHaveBeenCalledWith(200000);
  rerender(<PriceHint hint={hint} spec="family" price={0} onPick={onPick} />);
  expect(screen.getByRole('status').textContent).toContain('onboarding.priceStart');
  rerender(<PriceHint hint={hint} spec="family" price={200000} onPick={onPick} />);
  expect(screen.getByRole('status').textContent).toContain('onboarding.priceInside');
  expect(screen.queryByRole('button')).toBeNull();
});

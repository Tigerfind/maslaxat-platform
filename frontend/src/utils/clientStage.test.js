import { vi } from 'vitest';
import { readStage, markStage, stageOf } from './clientStage';

beforeEach(() => localStorage.clear());

test('новый клиент без дел и записей: ступени закрыты', () => {
  expect(stageOf({ activeCasesCount: 0, upcomingDeadlines: [], recentEvents: [], recentPayments: [], onboarding: { consultation: false } })).toEqual({ case: false, lawyer: false });
  expect(stageOf()).toEqual({ case: false, lawyer: false });
});

test('досье открывает «Моё дело», запись к юристу — «С юристом»', () => {
  expect(stageOf({ activeCasesCount: 1 })).toEqual({ case: true, lawyer: false });
  expect(stageOf({ onboarding: { consultation: true } })).toEqual({ case: false, lawyer: true });
  expect(stageOf({ pendingPaymentsCount: 1 }).lawyer).toBe(true);
});

test('ступень открывается один раз и не закрывается, у каждого человека своя', () => {
  const heard = vi.fn();
  window.addEventListener('client-stage', heard);
  markStage('u1', { lawyer: true });
  markStage('u1', { lawyer: false, case: false });
  expect(readStage('u1')).toEqual({ case: false, lawyer: true });
  expect(readStage('u2')).toEqual({});
  expect(heard).toHaveBeenCalledTimes(1);
  window.removeEventListener('client-stage', heard);
});

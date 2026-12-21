import { describe, expect, test } from 'vitest';
import { notificationTarget } from './notificationTarget';

describe('notificationTarget', () => {
  test('срок: клиент — в своё дело, юрист — на свою страницу сроков', () => {
    const n = { type: 'case_deadline', metadata: { clientCaseId: 'c1', matterId: 'm1' } };
    expect(notificationTarget(n, 'client')).toEqual(['/cases/c1']);
    expect(notificationTarget(n, 'lawyer')).toEqual(['/lawyer/deadlines']);
  });
  test('документ клиента в открытом деле ведёт юриста в материалы', () => {
    expect(notificationTarget({ type: 'case_document', metadata: { matterId: 'm1' } }, 'lawyer')).toEqual(['/lawyer/matters/m1/case']);
  });
});


test('уведомления ведут каждого на его страницу', () => {
  expect(notificationTarget({ type: 'booking_new', metadata: { consultationId: 'c1' } }, 'lawyer')).toEqual(['/lawyer/consultations']);
  expect(notificationTarget({ type: 'consultation_cancelled', metadata: { consultationId: 'c1' } }, 'client')).toEqual(['/consultations']);
  expect(notificationTarget({ type: 'new_review', metadata: {} }, 'lawyer')).toEqual(['/lawyer/reviews']);
  expect(notificationTarget({ type: 'matter_case_nudge', metadata: { matterId: 'm1' } }, 'lawyer')).toEqual(['/lawyer/matters/m1/case']);
  expect(notificationTarget({ type: 'case_deadline', metadata: { matterId: 'm1', caseId: 'k1' } }, 'client')).toEqual(['/cases/k1']);
});

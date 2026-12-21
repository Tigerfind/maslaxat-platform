import { notificationTarget } from './notificationTarget';

test('уведомления ведут каждого на его страницу', () => {
  expect(notificationTarget({ type: 'booking_new', metadata: { consultationId: 'c1' } }, 'lawyer')).toEqual(['/lawyer/consultations']);
  expect(notificationTarget({ type: 'consultation_cancelled', metadata: { consultationId: 'c1' } }, 'client')).toEqual(['/consultations']);
  expect(notificationTarget({ type: 'new_review', metadata: {} }, 'lawyer')).toEqual(['/lawyer/reviews']);
  expect(notificationTarget({ type: 'matter_case_nudge', metadata: { matterId: 'm1' } }, 'lawyer')).toEqual(['/lawyer/matters/m1/case']);
  expect(notificationTarget({ type: 'case_deadline', metadata: { matterId: 'm1', caseId: 'k1' } }, 'client')).toEqual(['/cases/k1']);
});

import { MISSING, autosaveDraft } from './onboardingDraft';
import translations from '../../i18n/translations';

const job = { organization: 'Адвокатское бюро', position: 'Адвокат', startDate: '2020-01-01', endDate: '', isCurrent: true };

test('недописанная строка и телефон не уходят в самосохранение, дописанное уходит', () => {
  const data = { name: 'Анна', phone: '+998 90 123', experiences: [job, { ...job, position: '' }], educations: [], certificates: [{ title: 'Медиация' }] };
  expect(autosaveDraft(data)).toEqual({ name: 'Анна', educations: [], certificates: [{ title: 'Медиация' }] });
  expect(autosaveDraft({ ...data, phone: '+998 90 123 45 67', experiences: [job] })).toMatchObject({ phone: '+998 90 123 45 67', experiences: [job] });
  expect(autosaveDraft({ ...data, experiences: [{ ...job, isCurrent: false }] }).experiences).toBeUndefined();
});

test('у каждого незаполненного пункта есть подпись на трёх языках', () => {
  Object.values(MISSING).forEach(([, key]) => ['ru', 'uz', 'en'].forEach((lang) => {
    const [section, name] = key.split('.');
    expect(translations[section][lang][name], `${lang} ${key}`).toBeTruthy();
  }));
});

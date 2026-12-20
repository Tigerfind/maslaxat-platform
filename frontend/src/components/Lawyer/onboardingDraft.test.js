import { MISSING, autosaveDraft, mergeLinkedin } from './onboardingDraft';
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

test('PDF LinkedIn дополняет анкету и не затирает написанное юристом', () => {
  const data = { professionalTitle: 'Адвокат', description: '', location: '', linkedinUrl: '', experience: 0, specializations: ['Семейное право'], languages: ['ru'], experiences: [job], educations: [], certificates: [] };
  const found = {
    professionalTitle: 'Senior Associate', description: 'Корпоративный юрист.', location: 'Ташкент', linkedinUrl: '', experience: 9,
    specializations: ['Семейное право', 'Корпоративное право'], languages: ['en'],
    experiences: [{ ...job, organization: 'адвокатское бюро' }, { organization: 'Dentons', position: 'Associate' }], educations: [{ university: 'ТГЮУ', specialty: 'Право' }], certificates: [],
  };
  const { next, fields, jobs, edu } = mergeLinkedin(data, found);
  expect(next).toMatchObject({ professionalTitle: 'Адвокат', description: 'Корпоративный юрист.', location: 'Ташкент', experience: 9, languages: ['ru', 'en'], specializations: ['Семейное право', 'Корпоративное право'] });
  expect(next.experiences.map((r) => r.organization)).toEqual(['Адвокатское бюро', 'Dentons']);
  expect([fields, jobs, edu]).toEqual([3, 1, 1]);
  ['ru', 'uz', 'en'].forEach((lang) => expect(translations.onboarding[lang].liDone).toContain('{{jobs}}'));
});

import { addSkill } from './SkillsField';
// Что сервер назвал незаполненным → на каком шаге это и как называется. Шага нет — исправляется не в анкете.
export const MISSING = {
  photo: [0, 'onboarding.lblPhoto'],
  professionalTitle: [0, 'onboarding.lblTitle'],
  description: [0, 'verification.chkDescription'],
  location: [0, 'onboarding.lblCity'],
  phone: [0, 'onboarding.lblPhone'],
  specialization: [1, 'verification.chkSpecialization'],
  license: [1, 'onboarding.missLicense'],
  price: [1, 'onboarding.missPrice'],
  languages: [1, 'onboarding.lblLanguages'],
  schedule: [1, 'verification.chkSchedule'],
  documents: [4, 'verification.chkDocuments'],
  verifiedContact: [null, 'onboarding.missContact'],
};

const full = {
  experiences: (r) => r.organization?.trim() && r.position?.trim() && r.startDate && (r.isCurrent || r.endDate),
  educations: (r) => r.university?.trim() && r.specialty?.trim(),
  certificates: (r) => r.title?.trim(),
};

/** Самосохранение: недописанное не отправляем (сервер отклонил бы весь черновик), прежнее на сервере остаётся. */
export const autosaveDraft = (data) => {
  const draft = { ...data };
  Object.keys(full).forEach((name) => { if (!(draft[name] || []).every(full[name])) delete draft[name]; });
  if (!/^\+998\d{9}$/.test(String(draft.phone || '').replace(/\s/g, ''))) delete draft.phone;
  return draft;
};

// PDF профиля LinkedIn: заполняем только пустое, дописываем недостающие места работы, учёбу и сертификаты
export const mergeLinkedin = (data, found) => {
  const next = { ...data };
  const filled = ['professionalTitle', 'description', 'location', 'linkedinUrl'].filter((key) => !String(data[key] || '').trim() && found[key]);
  filled.forEach((key) => { next[key] = found[key]; });
  if (!Number(data.experience) && found.experience) next.experience = found.experience;
  next.specializations = [...new Set([...data.specializations, ...found.specializations])];
  next.skills = (found.skills || []).reduce(addSkill, data.skills || []);
  if (found.languages.length) next.languages = [...new Set([...data.languages, ...found.languages])];
  const same = (row) => [row.organization || row.university || row.title, row.position || row.specialty || ''].join('|').toLowerCase();
  const added = {};
  ['experiences', 'educations', 'certificates'].forEach((list) => {
    const fresh = found[list].filter((row) => !data[list].some((have) => same(have) === same(row)));
    next[list] = [...data[list], ...fresh];
    added[list] = fresh.length;
  });
  return { next, fields: filled.length + next.specializations.length - data.specializations.length + next.skills.length - (data.skills || []).length, jobs: added.experiences, edu: added.educations, certs: added.certificates };
};

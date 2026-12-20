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

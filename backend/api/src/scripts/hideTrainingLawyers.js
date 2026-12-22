/*
  Учебные юристы из src/seeds/prod-seed.js (их рейтинги и отзывы придуманы) уходят из каталога, поиска и открытого профиля.
  Записи не удаляются: статус «suspended», прежний статус запоминается в users.settings.catalogHidden.
    node src/scripts/hideTrainingLawyers.js            — скрыть (печатает, кого)
    node src/scripts/hideTrainingLawyers.js --restore  — вернуть прежний статус
    node src/scripts/hideTrainingLawyers.js --dry      — только показать
  Трогает ровно эти почты; настоящих юристов скрипт не видит.
*/
const TRAINING_EMAILS = [
  'akbarov@maslaxat.uz', 'karimova@maslaxat.uz', 'rakhimov@maslaxat.uz', 'mirzaeva@maslaxat.uz', 'usmanov@maslaxat.uz', 'khasanova@maslaxat.uz',
  'salimov@maslaxat.uz', 'yunusova@maslaxat.uz', 'alimov@maslaxat.uz', 'ivanov@maslaxat.uz', 'yuladshev@maslaxat.uz',
];

async function run(models, { restore = false, dry = false } = {}) {
  const { User, LawyerProfile } = models;
  const users = await User.findAll({ where: { email: TRAINING_EMAILS, role: 'lawyer' } });
  const changed = [];
  for (const user of users) {
    const profile = await LawyerProfile.findOne({ where: { userId: user.id } });
    if (!profile) continue;
    const hidden = user.settings?.catalogHidden;
    if (restore) {
      if (!hidden) continue;
      changed.push(user.email);
      if (dry) continue;
      await profile.update({ verificationStatus: hidden.from });
      const { catalogHidden, ...rest } = user.settings || {};
      await user.update({ settings: rest });
    } else {
      if (hidden || profile.verificationStatus === 'suspended') continue;
      changed.push(user.email);
      if (dry) continue;
      await user.update({ settings: { ...(user.settings || {}), catalogHidden: { from: profile.verificationStatus, at: new Date().toISOString() } } });
      await profile.update({ verificationStatus: 'suspended' });
    }
  }
  return changed;
}

if (require.main === module) {
  const models = require('../models');
  const restore = process.argv.includes('--restore');
  run(models, { restore, dry: process.argv.includes('--dry') })
    .then((emails) => { console.log(`${restore ? 'restored' : 'hidden'}: ${emails.length}${emails.length ? ` — ${emails.join(', ')}` : ''}`); return models.sequelize.close(); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { run, TRAINING_EMAILS };

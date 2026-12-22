'use strict';

// Согласие на обработку вопросов и файлов ИИ: ответ человека, когда и на какой текст.
// NULL — ещё не спрашивали. При откате колонки можно оставить: старый код их не читает, а отметки согласия терять нельзя.
module.exports = {
  async up(queryInterface, Sequelize) {
    const users = await queryInterface.describeTable('users');
    if (!users.ai_consent) await queryInterface.addColumn('users', 'ai_consent', { type: Sequelize.BOOLEAN });
    if (!users.ai_consent_at) await queryInterface.addColumn('users', 'ai_consent_at', { type: Sequelize.DATE });
    if (!users.ai_consent_version) await queryInterface.addColumn('users', 'ai_consent_version', { type: Sequelize.STRING });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('users', 'ai_consent_version');
    await queryInterface.removeColumn('users', 'ai_consent_at');
    await queryInterface.removeColumn('users', 'ai_consent');
  },
};

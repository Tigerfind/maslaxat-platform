'use strict';

// Память elex о человеке: выключена, пока он сам не согласится (ai_memory). Факт стирается вместе с беседой и с аккаунтом
// самой базой (ON DELETE CASCADE), каким бы путём их ни удалили: вручную, по сроку хранения или заявкой.
module.exports = {
  async up(queryInterface, Sequelize) {
    const users = await queryInterface.describeTable('users');
    if (!users.ai_memory) await queryInterface.addColumn('users', 'ai_memory', { type: Sequelize.BOOLEAN });
    if (!users.ai_memory_at) await queryInterface.addColumn('users', 'ai_memory_at', { type: Sequelize.DATE });
    if ((await queryInterface.showAllTables()).includes('ai_facts')) return;
    const owner = (table) => ({ type: Sequelize.UUID, allowNull: false, references: { model: table, key: 'id' }, onDelete: 'CASCADE' });
    await queryInterface.createTable('ai_facts', {
      id: { type: Sequelize.UUID, primaryKey: true, defaultValue: Sequelize.UUIDV4 },
      user_id: owner('users'),
      conversation_id: owner('a_i_conversations'),
      kind: { type: Sequelize.STRING(10), allowNull: false },
      text: { type: Sequelize.STRING(120), allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('ai_facts', ['user_id', 'created_at'], { name: 'ai_facts_user_idx' });
    await queryInterface.addIndex('ai_facts', ['conversation_id'], { name: 'ai_facts_conversation_idx' });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ai_facts');
    await queryInterface.removeColumn('users', 'ai_memory_at');
    await queryInterface.removeColumn('users', 'ai_memory');
  },
};

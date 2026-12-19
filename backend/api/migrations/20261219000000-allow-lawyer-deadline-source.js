'use strict';

// Срок, поставленный юристом (source = 'lawyer'), отклоняла проверка из 20260911000000:
// в базах, собранных миграциями, юрист не мог поставить срок по открытому ему делу.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE case_deadlines DROP CONSTRAINT IF EXISTS case_deadlines_source_allowed;
      ALTER TABLE case_deadlines ADD CONSTRAINT case_deadlines_source_allowed
        CHECK (source IN ('manual','consultation','document','ai','lawyer'));
    `);
  },
  async down() { throw new Error('Forward-only migration: deadline source'); },
};

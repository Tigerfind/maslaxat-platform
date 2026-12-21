'use strict';

// Своя доска юриста у любого дела: листы и нити без разбора elex (как client_cases.board)
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`ALTER TABLE matters ADD COLUMN IF NOT EXISTS board JSONB NOT NULL DEFAULT '{}'::jsonb;`),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters DROP COLUMN IF EXISTS board;'),
};

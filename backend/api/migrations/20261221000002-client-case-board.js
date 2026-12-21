'use strict';

// Доска дела: свои листы и нити, которые чертят юрист и клиент поверх цепочки ИИ
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`ALTER TABLE client_cases ADD COLUMN IF NOT EXISTS board JSONB NOT NULL DEFAULT '{}'::jsonb;`),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE client_cases DROP COLUMN IF EXISTS board;'),
};

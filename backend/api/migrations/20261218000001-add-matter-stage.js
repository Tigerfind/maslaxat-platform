'use strict';

// Стадия дела, которую ведёт юрист и видит клиент.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters ADD COLUMN IF NOT EXISTS stage VARCHAR(20), ADD COLUMN IF NOT EXISTS stage_at TIMESTAMPTZ;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters DROP COLUMN IF EXISTS stage, DROP COLUMN IF EXISTS stage_at;'),
};

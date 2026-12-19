'use strict';

// Чем закончилось дело: отмечает юрист после закрытия, видит клиент.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters ADD COLUMN IF NOT EXISTS outcome VARCHAR(20), ADD COLUMN IF NOT EXISTS outcome_note VARCHAR(500);'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters DROP COLUMN IF EXISTS outcome, DROP COLUMN IF EXISTS outcome_note;'),
};

'use strict';

// Юрист может не включать отдельную запись работ в отчёт клиенту (в деле и в счёте она остаётся).
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS off_report BOOLEAN NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS off_reason VARCHAR(20);'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE time_entries DROP COLUMN IF EXISTS off_report, DROP COLUMN IF EXISTS off_reason;'),
};

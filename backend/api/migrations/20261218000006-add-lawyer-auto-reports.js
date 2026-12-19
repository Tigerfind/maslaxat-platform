'use strict';

// Юрист сам решает, уходит ли клиентам отчёт за прошлый месяц первого числа.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE lawyer_profiles ADD COLUMN IF NOT EXISTS auto_reports BOOLEAN NOT NULL DEFAULT true;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE lawyer_profiles DROP COLUMN IF EXISTS auto_reports;'),
};

'use strict';

// Клиент подтверждает итог дела; юрист сам решает, показывать ли подтверждённые итоги в открытом профиле.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE matters ADD COLUMN IF NOT EXISTS outcome_answer VARCHAR(12), ADD COLUMN IF NOT EXISTS outcome_answered_at TIMESTAMPTZ;
    ALTER TABLE lawyer_profiles ADD COLUMN IF NOT EXISTS show_outcomes BOOLEAN NOT NULL DEFAULT false;`),
  down: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE matters DROP COLUMN IF EXISTS outcome_answer, DROP COLUMN IF EXISTS outcome_answered_at;
    ALTER TABLE lawyer_profiles DROP COLUMN IF EXISTS show_outcomes;`),
};

'use strict';

// Время видеозвонка: идёт ли сейчас разговор и запись времени звонка в деле
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE consultations ADD COLUMN IF NOT EXISTS call_live_at TIMESTAMPTZ;
    ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS consultation_id UUID;
    ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS paid_apart BOOLEAN NOT NULL DEFAULT false;
    CREATE UNIQUE INDEX IF NOT EXISTS time_entries_call_unique ON time_entries (consultation_id, started_at);
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP INDEX IF EXISTS time_entries_call_unique;
    ALTER TABLE time_entries DROP COLUMN IF EXISTS paid_apart;
    ALTER TABLE time_entries DROP COLUMN IF EXISTS consultation_id;
    ALTER TABLE consultations DROP COLUMN IF EXISTS call_live_at;
  `),
};

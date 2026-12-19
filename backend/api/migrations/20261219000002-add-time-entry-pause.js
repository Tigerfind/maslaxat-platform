'use strict';

// Пауза таймера: когда поставили на паузу и сколько секунд уже простояли. В записанные минуты пауза не входит.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS paused_seconds INTEGER NOT NULL DEFAULT 0;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE time_entries DROP COLUMN IF EXISTS paused_at, DROP COLUMN IF EXISTS paused_seconds;'),
};

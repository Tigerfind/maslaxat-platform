'use strict';

module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE client_cases
      ADD COLUMN IF NOT EXISTS analysis_status VARCHAR(20),
      ADD COLUMN IF NOT EXISTS analysis_error VARCHAR(255),
      ADD COLUMN IF NOT EXISTS analysis_started_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS analysis JSONB,
      ADD COLUMN IF NOT EXISTS done_steps JSONB NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS conversation_id UUID;
    CREATE TABLE IF NOT EXISTS ai_usage (
      key VARCHAR(255) PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL
    );
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP TABLE IF EXISTS ai_usage;
    ALTER TABLE client_cases
      DROP COLUMN IF EXISTS analysis_status, DROP COLUMN IF EXISTS analysis_error, DROP COLUMN IF EXISTS analysis_started_at,
      DROP COLUMN IF EXISTS analysis, DROP COLUMN IF EXISTS done_steps, DROP COLUMN IF EXISTS conversation_id;
  `),
};

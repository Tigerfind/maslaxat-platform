'use strict';

// Завершённые входы: «Выйти» действует на сервере, а не только стирает токен в браузере.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS revoked_tokens (
      token_hash VARCHAR(64) PRIMARY KEY,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS revoked_tokens_expires_idx ON revoked_tokens (expires_at);
  `),
  down: (queryInterface) => queryInterface.sequelize.query('DROP TABLE IF EXISTS revoked_tokens;'),
};

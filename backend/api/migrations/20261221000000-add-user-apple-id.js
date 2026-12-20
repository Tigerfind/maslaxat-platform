'use strict';

// Вход через Apple: постоянный номер человека у Apple (sub)
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_id VARCHAR(255);
    CREATE UNIQUE INDEX IF NOT EXISTS users_apple_id_unique ON users (apple_id) WHERE apple_id IS NOT NULL;
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP INDEX IF EXISTS users_apple_id_unique;
    ALTER TABLE users DROP COLUMN IF EXISTS apple_id;
  `),
};

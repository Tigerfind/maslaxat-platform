'use strict';

// Напоминание клиенту о незаполненном листе (один раз) и анкета для документов (хранится зашифрованной).
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE sheet_requests ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS doc_facts TEXT;`),
  down: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE sheet_requests DROP COLUMN IF EXISTS reminded_at;
    ALTER TABLE users DROP COLUMN IF EXISTS doc_facts;`),
};

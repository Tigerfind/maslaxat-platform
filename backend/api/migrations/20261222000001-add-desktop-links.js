'use strict';

// Вход в программу для компьютера через сайт: короткий код на экране программы, юрист подтверждает его на сайте
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS desktop_links (
      id UUID PRIMARY KEY,
      user_code VARCHAR(9) NOT NULL,
      poll_hash VARCHAR(64) NOT NULL,
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      approved_at TIMESTAMPTZ,
      used_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS desktop_links_poll_hash ON desktop_links (poll_hash);
    CREATE UNIQUE INDEX IF NOT EXISTS desktop_links_user_code ON desktop_links (user_code);
  `),
  down: (queryInterface) => queryInterface.sequelize.query('DROP TABLE IF EXISTS desktop_links;'),
};

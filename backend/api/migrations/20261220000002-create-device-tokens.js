'use strict';

// Телефоны человека: куда слать звонок и уведомления, когда приложение закрыто
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS device_tokens (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token VARCHAR(512) NOT NULL UNIQUE,
      kind VARCHAR(12) NOT NULL CHECK (kind IN ('ios', 'ios_voip', 'android')),
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS device_tokens_user_id ON device_tokens (user_id);
  `),
  down: (queryInterface) => queryInterface.sequelize.query('DROP TABLE IF EXISTS device_tokens;'),
};

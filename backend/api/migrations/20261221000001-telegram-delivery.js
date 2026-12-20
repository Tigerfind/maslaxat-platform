'use strict';

// Telegram: когда уведомление ушло в бот (чтобы не слать дважды) и когда человек заблокировал бота; один Telegram — один аккаунт
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_blocked_at TIMESTAMPTZ;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS telegram_sent_at TIMESTAMPTZ;
    CREATE UNIQUE INDEX IF NOT EXISTS users_telegram_id_unique ON users (telegram_id) WHERE telegram_id IS NOT NULL;
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP INDEX IF EXISTS users_telegram_id_unique;
    ALTER TABLE notifications DROP COLUMN IF EXISTS telegram_sent_at;
    ALTER TABLE users DROP COLUMN IF EXISTS telegram_blocked_at;
  `),
};

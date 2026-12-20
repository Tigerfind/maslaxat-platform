'use strict';

// Переписка и уведомления читались перебором всей таблицы: меню спрашивает их у каждого вошедшего раз в минуту
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS messages_consultation_created_idx ON messages (consultation_id, created_at);
    CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at);
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP INDEX IF EXISTS messages_consultation_created_idx;
    DROP INDEX IF EXISTS notifications_user_created_idx;
  `),
};

'use strict';

// Ячейки ответа ИИ (вывод, риски, шаги, сроки…) хранятся вместе с сообщением, чтобы история открывалась тем же листом.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_messages ADD COLUMN IF NOT EXISTS blocks JSONB;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_messages DROP COLUMN IF EXISTS blocks;'),
};

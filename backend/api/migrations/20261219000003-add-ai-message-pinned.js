'use strict';

// Человек закрепляет ответ ИИ, чтобы не искать его в длинной беседе.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_messages ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_messages DROP COLUMN IF EXISTS pinned;'),
};

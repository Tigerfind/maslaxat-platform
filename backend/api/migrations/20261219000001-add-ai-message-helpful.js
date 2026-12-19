'use strict';

// Оценка ответа ИИ человеком: помог или нет. Пусто — не оценивал.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_messages ADD COLUMN IF NOT EXISTS helpful BOOLEAN;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_messages DROP COLUMN IF EXISTS helpful;'),
};

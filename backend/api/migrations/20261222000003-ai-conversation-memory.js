'use strict';

// Сжатая память беседы: что уже выяснено (факты, имена, даты, суммы, документы, статьи, решения, открытые вопросы) — по кнопке «Сжать разговор».
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_conversations ADD COLUMN IF NOT EXISTS memory JSONB;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE a_i_conversations DROP COLUMN IF EXISTS memory;'),
};

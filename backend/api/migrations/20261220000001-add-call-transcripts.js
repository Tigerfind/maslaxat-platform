'use strict';

// Расшифровка разговора: согласие обоих, ход записи и готовый текст. Сам звук лежит файлами и удаляется, как только текст готов.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS call_transcripts (
      id UUID PRIMARY KEY,
      consultation_id UUID NOT NULL UNIQUE REFERENCES consultations(id) ON DELETE CASCADE,
      status VARCHAR(16) NOT NULL,
      asked_by UUID NOT NULL REFERENCES users(id),
      language VARCHAR(2) NOT NULL DEFAULT 'ru',
      started_at TIMESTAMPTZ,
      stopped_at TIMESTAMPTZ,
      segments JSONB NOT NULL DEFAULT '[]',
      error VARCHAR(255),
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
  `),
  down: (queryInterface) => queryInterface.sequelize.query('DROP TABLE IF EXISTS call_transcripts;'),
};

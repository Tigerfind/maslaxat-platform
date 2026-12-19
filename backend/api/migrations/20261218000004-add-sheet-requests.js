'use strict';

// Лист шаблона, который юрист отправил клиенту на заполнение.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS sheet_requests (
      id UUID PRIMARY KEY, matter_id UUID NOT NULL, lawyer_id UUID NOT NULL, client_id UUID NOT NULL, template_id UUID,
      title VARCHAR(200) NOT NULL, body TEXT NOT NULL, "values" JSONB NOT NULL DEFAULT '{}', status VARCHAR(8) NOT NULL DEFAULT 'sent',
      lawyer_document_id UUID, client_document_id UUID, filled_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ NOT NULL);
    CREATE INDEX IF NOT EXISTS sheet_requests_lawyer_idx ON sheet_requests (lawyer_id);
    CREATE INDEX IF NOT EXISTS sheet_requests_client_idx ON sheet_requests (client_id);`),
  down: (queryInterface) => queryInterface.sequelize.query('DROP TABLE IF EXISTS sheet_requests;'),
};

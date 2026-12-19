'use strict';

module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS matters (
      id UUID PRIMARY KEY,
      lawyer_id UUID NOT NULL REFERENCES users(id),
      client_id UUID NOT NULL REFERENCES users(id),
      consultation_id UUID NOT NULL,
      client_case_id UUID,
      title VARCHAR(200) NOT NULL,
      scope TEXT NOT NULL DEFAULT '',
      category VARCHAR(255),
      rate INTEGER NOT NULL CHECK (rate > 0),
      hours_from INTEGER NOT NULL,
      hours_to INTEGER NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'offered',
      requested_hours_to INTEGER,
      limit_reason VARCHAR(500),
      accepted_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS matters_lawyer_idx ON matters (lawyer_id);
    CREATE INDEX IF NOT EXISTS matters_client_idx ON matters (client_id);
    CREATE TABLE IF NOT EXISTS invoices (
      id SERIAL PRIMARY KEY,
      matter_id UUID NOT NULL REFERENCES matters(id),
      minutes INTEGER NOT NULL,
      rate INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      lines JSONB NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'sent',
      dispute_reason VARCHAR(1000),
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS invoices_matter_idx ON invoices (matter_id);
    CREATE TABLE IF NOT EXISTS time_entries (
      id UUID PRIMARY KEY,
      matter_id UUID NOT NULL REFERENCES matters(id),
      lawyer_id UUID NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      minutes INTEGER,
      note VARCHAR(500) NOT NULL DEFAULT '',
      manual BOOLEAN NOT NULL DEFAULT false,
      invoice_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS time_entries_matter_idx ON time_entries (matter_id);
    CREATE UNIQUE INDEX IF NOT EXISTS time_entries_one_running ON time_entries (lawyer_id) WHERE minutes IS NULL;
    ALTER TABLE payments ADD COLUMN IF NOT EXISTS invoice_id INTEGER REFERENCES invoices(id);
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE payments DROP COLUMN IF EXISTS invoice_id;
    DROP TABLE IF EXISTS time_entries;
    DROP TABLE IF EXISTS invoices;
    DROP TABLE IF EXISTS matters;
  `),
};

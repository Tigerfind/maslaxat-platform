'use strict';

// Юрист зовёт своего клиента по ссылке: консультации на платформе ещё не было, поэтому дело может начаться и без неё.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE matters ALTER COLUMN consultation_id DROP NOT NULL;
    CREATE TABLE IF NOT EXISTS matter_invites (
      id UUID PRIMARY KEY,
      token VARCHAR(64) NOT NULL UNIQUE,
      lawyer_id UUID NOT NULL REFERENCES users(id),
      client_name VARCHAR(120) NOT NULL,
      title VARCHAR(200) NOT NULL,
      scope TEXT NOT NULL DEFAULT '',
      rate INTEGER NOT NULL CHECK (rate > 0),
      hours_from INTEGER NOT NULL,
      hours_to INTEGER NOT NULL,
      matter_id UUID REFERENCES matters(id),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS matter_invites_lawyer_idx ON matter_invites (lawyer_id);
  `),
  // consultation_id обратно в NOT NULL не возвращаем: дела по приглашениям пришлось бы удалить
  down: (queryInterface) => queryInterface.sequelize.query('DROP TABLE IF EXISTS matter_invites;'),
};

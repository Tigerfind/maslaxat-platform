'use strict';

// Виды промокодов (скидка, план, +вопросы elex), для кого код, один раз на человека, заметка и автор;
// запас вопросов elex у подписки; журнал действий администратора (только добавление).
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS kind VARCHAR(16);
    UPDATE promos SET kind = CASE WHEN plan IS NOT NULL THEN 'plan' ELSE 'discount' END WHERE kind IS NULL;
    ALTER TABLE promos ALTER COLUMN kind SET DEFAULT 'discount';
    ALTER TABLE promos ALTER COLUMN kind SET NOT NULL;
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS preset VARCHAR(16);
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS ai_credits INTEGER;
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS audience VARCHAR(8) NOT NULL DEFAULT 'all';
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS one_per_user BOOLEAN;
    UPDATE promos SET one_per_user = (kind <> 'discount') WHERE one_per_user IS NULL;
    ALTER TABLE promos ALTER COLUMN one_per_user SET DEFAULT true;
    ALTER TABLE promos ALTER COLUMN one_per_user SET NOT NULL;
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS note VARCHAR(200);
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS created_by UUID;
    ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS ai_bonus INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS admin_events (
      id UUID PRIMARY KEY,
      admin_id UUID,
      action VARCHAR(40) NOT NULL,
      target_type VARCHAR(40),
      target_id UUID,
      meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS admin_events_target_idx ON admin_events (target_type, target_id, created_at);
    CREATE INDEX IF NOT EXISTS admin_events_created_idx ON admin_events (created_at);
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP TABLE IF EXISTS admin_events;
    ALTER TABLE subscriptions DROP COLUMN IF EXISTS ai_bonus;
    ALTER TABLE promos DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS note, DROP COLUMN IF EXISTS one_per_user,
      DROP COLUMN IF EXISTS audience, DROP COLUMN IF EXISTS ai_credits, DROP COLUMN IF EXISTS preset, DROP COLUMN IF EXISTS kind;
  `),
};

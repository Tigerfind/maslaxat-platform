'use strict';

// Промокоды на план (basic/pro на N дней или бессрочно), журнал «кто воспользовался»,
// источник подписки (оплата, админ, промокод)
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE promos ALTER COLUMN discount_percent DROP NOT NULL;
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS plan VARCHAR(16);
    ALTER TABLE promos ADD COLUMN IF NOT EXISTS plan_days INTEGER;
    ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS source VARCHAR(64);
    CREATE TABLE IF NOT EXISTS promo_redemptions (
      id UUID PRIMARY KEY,
      promo_id UUID NOT NULL REFERENCES promos(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS promo_redemptions_promo_user_unique ON promo_redemptions (promo_id, user_id);
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    DROP TABLE IF EXISTS promo_redemptions;
    ALTER TABLE subscriptions DROP COLUMN IF EXISTS source;
    ALTER TABLE promos DROP COLUMN IF EXISTS plan_days;
    ALTER TABLE promos DROP COLUMN IF EXISTS plan;
  `),
};

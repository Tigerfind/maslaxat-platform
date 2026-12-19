'use strict';

// Клиент сам открывает юристу материалы своего дела; без отметки юрист их не видит.
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters ADD COLUMN IF NOT EXISTS case_shared_at TIMESTAMPTZ;'),
  down: (queryInterface) => queryInterface.sequelize.query('ALTER TABLE matters DROP COLUMN IF EXISTS case_shared_at;'),
};

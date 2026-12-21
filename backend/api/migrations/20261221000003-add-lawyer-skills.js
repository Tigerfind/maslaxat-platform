'use strict';

// Навыки юриста из LinkedIn (Top Skills) и своими словами: «Due diligence», «Переговоры»
module.exports = {
  up: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE lawyer_profiles ADD COLUMN IF NOT EXISTS skills TEXT[] NOT NULL DEFAULT '{}';
  `),
  down: (queryInterface) => queryInterface.sequelize.query(`
    ALTER TABLE lawyer_profiles DROP COLUMN IF EXISTS skills;
  `),
};

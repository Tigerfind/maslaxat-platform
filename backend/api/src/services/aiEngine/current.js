// Нынешний движок: законы и модель на Mac Studio, Claude запасным (services/legalAi.js). Поведение не меняется.
module.exports = { ask: (input) => require('../legalAi').ask(input) };

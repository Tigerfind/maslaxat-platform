const { AiUnavailableError } = require('../legalAi');

/**
 * Elex (движок FarmonX). Подключается здесь и только здесь: адрес и ключ — ELEX_URL и ELEX_KEY из переменных сервера,
 * в браузер они не попадают. Ответ привести к { reply, category, sources, blocks? }; Elex пишет текстом —
 * тогда blocks не нужны, ячейки достанет фронт (frontend/src/pages/AI/answerBlocks.js).
 */
module.exports = {
  ask: async () => { throw new AiUnavailableError('Движок Elex ещё не подключён.'); },
};

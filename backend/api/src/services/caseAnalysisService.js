const fs = require('fs');
const { sequelize, ClientCase, Document } = require('../models');
const logger = require('../config/logger');
const legalAi = require('./legalAi');
const aiProgress = require('./aiProgress');
const lawBase = require('./lawBase');
const { costNote } = require('./costForecast');
const { createNotification } = require('./notificationService');
const { foldSheets, keepIds } = require('./caseKeep');
const { material } = require('./caseBoardAsk');

const MAX_DOCUMENTS = 10;
const STALE_MS = 15 * 60 * 1000; // дольше разбор не идёт: значит, сервер перезапускался

const documentsOf = (clientCase) => Document.findAll({
  where: { clientCaseId: clientCase.id, userId: clientCase.clientId, archivedAt: null }, order: [['createdAt', 'ASC']],
});

const filesOf = async (clientCase) => (await documentsOf(clientCase))
  .filter((d) => d.path && fs.existsSync(d.path)).slice(-MAX_DOCUMENTS).map((d) => ({ path: d.path, name: d.name }));

/** Дело целиком: все документы, описание и разбор. Дорого, поэтому только там, где нужен полный текст, — для черновика документа. */
const caseFull = async (clientCase) => {
  const { sources, words, ...analysis } = clientCase.analysis || {};
  return [
    ...await legalAi.filesToBlocks(await filesOf(clientCase), { skipBad: true }),
    { type: 'text', text: `Моё дело «${clientCase.title}»:\n${clientCase.description || ''}\n\nПрошлый разбор дела:\n${JSON.stringify(analysis)}\n\n${await costNote(clientCase)}` },
  ];
};

/**
 * Дело для вопроса в чат: сжатая выжимка (цепь, участники, что важного в каждом документе), а не все файлы заново.
 * Выжимку составляет сам разбор и хранит в analysis, поэтому она меняется только вместе с делом.
 * Целиком прикладываем лишь то, чего разбор ещё не читал; дело без разбора — как раньше, полностью.
 */
const caseBlocks = async (clientCase) => {
  const analysis = clientCase.analysis || {};
  if (!analysis.chain?.length || !analysis.docs) return caseFull(clientCase);
  const unread = await unreadOf(clientCase);
  const files = unread.filter((d) => d.path && fs.existsSync(d.path)).slice(-MAX_DOCUMENTS).map((d) => ({ path: d.path, name: d.name }));
  return [
    ...await legalAi.filesToBlocks(files, { skipBad: true }),
    { type: 'text', text: `Моё дело «${clientCase.title}» (выжимка по материалам):\n${(clientCase.description || '').slice(0, 1500)}\n\n${material(analysis, clientCase.board)}\n\n${await costNote(clientCase)}` },
  ];
};

/** Документы дела, которых прошлый разбор не видел. У старых дел списка прочитанного нет — считаем, что неизвестно, и не пересобираем сами. */
const unreadOf = async (clientCase) => {
  const read = clientCase.analysis?.docs;
  if (!read) return [];
  const ids = new Set(read.map((d) => d.id));
  return (await documentsOf(clientCase)).filter((d) => !ids.has(d.id));
};

/** То же состояние, но с документами: какие есть и какие ещё не легли на доску. */
const boardView = async (clientCase, lang) => {
  const list = await documentsOf(clientCase);
  const read = clientCase.analysis?.docs && new Set(clientCase.analysis.docs.map((d) => d.id));
  return {
    ...analysisView(clientCase),
    conversationId: clientCase.conversationId,
    documents: list.map((d) => ({ id: d.id, name: d.name })),
    words: clientCase.analysis?.words?.[lang] || {},
    waiting: read && list.length <= MAX_DOCUMENTS ? list.filter((d) => !read.has(d.id)).map((d) => d.name) : [],
  };
};

/** Состояние разбора для страницы дела. */
const analysisView = (clientCase) => {
  const { words, ...analysis } = clientCase.analysis || {}; // словари переводов отдаём отдельно и только на нужном языке
  const stuck = clientCase.analysisStatus === 'analyzing' && Date.now() - new Date(clientCase.analysisStartedAt) > STALE_MS;
  return {
    id: clientCase.id,
    title: clientCase.title,
    status: stuck ? 'failed' : clientCase.analysisStatus,
    error: stuck ? 'Разбор прервался. Запустите его ещё раз.' : clientCase.analysisError,
    startedAt: clientCase.analysisStartedAt,
    // этап разбора: read → search (found — сколько статей) → write (part — какая часть) → check
    progress: clientCase.analysisStatus === 'analyzing' ? aiProgress.get(clientCase.id) : null,
    analysis: clientCase.analysis ? analysis : null,
    doneSteps: clientCase.doneSteps,
    board: clientCase.board || {},
  };
};

/** Для списка дел: пара чисел вместо всего разбора с текстами законов. */
const caseSummary = (clientCase) => {
  const { status, analysis } = analysisView(clientCase);
  return status && {
    status,
    position: analysis?.position,
    highRisks: (analysis?.risks || []).filter((r) => r.level === 'high').length,
    steps: analysis?.steps?.length || 0,
    doneSteps: clientCase.doneSteps.length,
  };
};

/** Разбор идёт в фоне: страница опрашивает статус, человек может её закрыть. */
const runAnalysis = async (clientCase, refund = () => {}) => {
  // Дело без своего названия получает название от ИИ; введённое человеком не трогаем.
  const autoTitle = clientCase.title === titleFrom(clientCase.description);
  try {
    const onStage = aiProgress.tracker(clientCase.id);
    const docs = await documentsOf(clientCase);
    const { title, digests = [], ...made } = await legalAi.analyzeCase({
      description: clientCase.description, files: await filesOf(clientCase), onStage, before: clientCase.analysis?.chain || [],
    });
    const read = docs.map((d) => ({ id: d.id, name: d.name, facts: digests.find((x) => x.name === d.name)?.facts || [] }));
    // Доску за это время могли править: берём её свежей и под замком
    await sequelize.transaction(async (transaction) => {
      const now = await ClientCase.findByPk(clientCase.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!now) return;
      const { analysis, board } = foldSheets(keepIds(now.analysis, made, now.board, read), now.board);
      await now.update({
        analysisStatus: 'ready', analysisError: null, analysis: { ...analysis, docs: read, ...(now.analysis?.words && { words: now.analysis.words }) }, board, doneSteps: [],
        ...(autoTitle ? { title: title.slice(0, 200) } : {}),
      }, { transaction });
      clientCase.title = now.title;
    });
    await createNotification(clientCase.clientId, 'case_analyzed', 'Дело разобрано', clientCase.title, { caseId: clientCase.id });
  } catch (err) {
    refund();
    logger.error('Case analysis failed', { caseId: clientCase.id, message: err.message });
    // Прошлый разбор не затираем; если его нет, показываем хотя бы близкие статьи.
    const analysis = clientCase.analysis?.summary ? clientCase.analysis : {
      sources: await lawBase.searchStory(clientCase.description).catch(() => []),
    };
    await ClientCase.update({
      analysisStatus: 'failed', analysis,
      analysisError: err.status ? err.message.slice(0, 255) : 'Разбор не получился. Попробуйте ещё раз.',
    }, { where: { id: clientCase.id } });
  } finally {
    aiProgress.clear(clientCase.id);
  }
};

const titleFrom = (description) => (description || '').trim().split('\n')[0].slice(0, 70) || 'Новое дело';

module.exports = { MAX_DOCUMENTS, STALE_MS, analysisView, boardView, caseBlocks, caseFull, caseSummary, documentsOf, runAnalysis, titleFrom };

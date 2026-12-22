const fs = require('fs');
const { ClientCase, Document } = require('../models');
const logger = require('../config/logger');
const legalAi = require('./legalAi');
const lawBase = require('./lawBase');
const { costNote } = require('./costForecast');
const { createNotification } = require('./notificationService');

const MAX_DOCUMENTS = 10;
const STALE_MS = 15 * 60 * 1000; // дольше разбор не идёт: значит, сервер перезапускался

const documentsOf = (clientCase) => Document.findAll({
  where: { clientCaseId: clientCase.id, userId: clientCase.clientId, archivedAt: null }, order: [['createdAt', 'ASC']],
});

const filesOf = async (clientCase) => (await documentsOf(clientCase))
  .filter((d) => d.path && fs.existsSync(d.path)).slice(-MAX_DOCUMENTS).map((d) => ({ path: d.path, name: d.name }));

/** Материалы дела для чата: документы, описание и готовый разбор. */
const caseBlocks = async (clientCase) => {
  const { sources, ...analysis } = clientCase.analysis || {};
  return [
    ...await legalAi.filesToBlocks(await filesOf(clientCase)),
    { type: 'text', text: `Моё дело «${clientCase.title}»:\n${clientCase.description || ''}\n\nПрошлый разбор дела:\n${JSON.stringify(analysis)}\n\n${await costNote(clientCase)}` },
  ];
};

// shortcut: ход разбора в памяти процесса — на Railway одна копия сервера; станет несколько — перенести в Redis
const progress = new Map();

/** Состояние разбора для страницы дела. */
const analysisView = (clientCase) => {
  const stuck = clientCase.analysisStatus === 'analyzing' && Date.now() - new Date(clientCase.analysisStartedAt) > STALE_MS;
  return {
    id: clientCase.id,
    title: clientCase.title,
    status: stuck ? 'failed' : clientCase.analysisStatus,
    error: stuck ? 'Разбор прервался. Запустите его ещё раз.' : clientCase.analysisError,
    startedAt: clientCase.analysisStartedAt,
    // этап разбора: read → search (found — сколько статей) → write (part — какая часть) → check
    progress: clientCase.analysisStatus === 'analyzing' ? progress.get(clientCase.id) || null : null,
    analysis: clientCase.analysis,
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
    const onStage = (stage, data = {}) => {
      const was = progress.get(clientCase.id) || {};
      progress.set(clientCase.id, {
        stage, at: Date.now(), found: data.found ?? was.found ?? null, part: data.part ?? (stage === 'write' ? was.part : null) ?? null,
      });
    };
    const { title, ...analysis } = await legalAi.analyzeCase({
      description: clientCase.description, files: await filesOf(clientCase), onStage,
    });
    await clientCase.update({
      analysisStatus: 'ready', analysisError: null, analysis, doneSteps: [], ...(autoTitle ? { title: title.slice(0, 200) } : {}),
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
    progress.delete(clientCase.id);
  }
};

const titleFrom = (description) => (description || '').trim().split('\n')[0].slice(0, 70) || 'Новое дело';

module.exports = { MAX_DOCUMENTS, STALE_MS, analysisView, caseBlocks, caseSummary, documentsOf, runAnalysis, titleFrom };

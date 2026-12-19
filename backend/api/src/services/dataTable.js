const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { sequelize } = require('../models');
const logger = require('../config/logger');

const dataPath = (file) => path.join(__dirname, '../../data', file);
const hasData = (file) => fs.existsSync(dataPath(file));

/**
 * Загружает data/<file>.jsonl.gz в таблицу Postgres, если его версия ещё не загружена.
 * Таблица производная: при новом файле или новой структуре пересобирается целиком,
 * поэтому живёт без модели и миграции. Версия хранится в комментарии к таблице.
 */
const ensureTable = async ({ file, table, fields, search, indexes = [] }) => {
  // Файла может не быть (законы без разрешения lex.uz не выкладываем): таблица останется пустой
  const data = hasData(file) ? fs.readFileSync(dataPath(file)) : zlib.gzipSync('');
  const version = crypto.createHash('sha256').update(data).update(JSON.stringify([fields, search, indexes])).digest('hex').slice(0, 16);
  const names = Object.keys(fields).join(', ');
  return sequelize.transaction(async (transaction) => {
    const run = (sql, replacements) => sequelize.query(sql, { transaction, replacements });
    // Один загрузчик на все инстансы: остальные дождутся и увидят готовую версию.
    await run('SELECT pg_advisory_xact_lock(718281828)');
    const [[have]] = await run('SELECT obj_description(to_regclass(:table)) AS version', { table });
    if (have.version === version) return { version, loaded: 0 };

    const items = zlib.gunzipSync(data).toString('utf8').split('\n').filter(Boolean);
    await run(`DROP TABLE IF EXISTS ${table}`);
    await run(`CREATE TABLE ${table} (id serial PRIMARY KEY, ${Object.entries(fields).map(([k, type]) => `${k} ${type} NOT NULL`).join(', ')},
      tsv tsvector GENERATED ALWAYS AS (${
  Object.entries(search).map(([weight, column]) => `setweight(to_tsvector('russian', left(${column}, 200000)), '${weight}')`).join(' || ')}) STORED)`);
    for (let i = 0; i < items.length; i += 500) {
      await run(`INSERT INTO ${table} (${names}) SELECT ${names} FROM json_populate_recordset(null::${table}, :batch)`,
        { batch: `[${items.slice(i, i + 500).join(',')}]` });
    }
    await run(`CREATE INDEX ON ${table} USING gin (tsv)`);
    for (const columns of indexes) await run(`CREATE INDEX ON ${table} (${columns})`);
    await run(`COMMENT ON TABLE ${table} IS '${version}'`);
    logger.info('Data table loaded', { table, rows: items.length, version });
    return { version, loaded: items.length };
  });
};

module.exports = { ensureTable, hasData };

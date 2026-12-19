const { sequelize } = require('../models');
const { ensureTable } = require('./dataTable');

/**
 * Методики практик (библиотека Farmonix: Golden Brain и 33 практики): как юрист ведёт такое дело,
 * что обычно упускают, чек-листы, образцы документов. Файл собирает tools/lawbase/methods.py.
 */
const PRACTICES = {
  '01-mezhdunarodnoe': 'Международное право бизнеса',
  '02-korporativnoe-ma': 'Корпоративное право и M&A',
  '03-dogovornoe': 'Договорное и коммерческое право',
  '04-ekonomicheskie-spory': 'Споры в экономических судах',
  '05-nalogi': 'Налоги',
  '06-trudovoe': 'Трудовое право',
  '07-ugolovnaya-zashchita': 'Уголовная защита',
  '08-grazhdanskiy-process-ispolnenie': 'Гражданский процесс, взыскание с граждан и исполнение',
  '09-nedvizhimost-zemlya-stroitelstvo': 'Земля, недвижимость, стройка',
  '10-intellektualnaya-sobstvennost': 'Интеллектуальная собственность',
  '11-banki-finansy-rynok-kapitala': 'Банки, кредиты, финансы',
  '12-personalnye-dannye-it': 'Персональные данные и IT',
  '13-goszakupki-gchp': 'Госзакупки и ГЧП',
  '14-bankrotstvo': 'Банкротство',
  '15-spory-s-gosorganami': 'Споры с госорганами, лицензии, проверки',
  '16-semya-nasledstvo': 'Семья и наследство',
  '17-zhilishnoe-zhkh': 'Жилищное право и ЖКХ',
  '18-tamozhennoe': 'Таможенное право',
  '19-konkurentsiya-reklama': 'Конкуренция и реклама',
  '20-zashchita-potrebiteley': 'Защита прав потребителей',
  '21-komplaens-aml-sanktsii': 'Комплаенс, антикоррупция, санкции',
  '22-kripto-fintech': 'Крипто и финтех',
  '23-strakhovanie': 'Страхование',
  '24-energetika-nedra': 'Энергетика и недропользование',
  '25-ekologiya': 'Экологическое право',
  '26-meditsina-farma': 'Медицина и фарма',
  '27-transport-logistika': 'Транспорт и перевозки',
  '28-migratsiya': 'Миграция и гражданство',
  '29-media-reputatsiya': 'Медиа, честь и деловая репутация',
  '30-sotsialnoe-pensii': 'Пенсии и пособия',
  '31-konstitutsionnoe-prava-cheloveka': 'Конституционное право и права человека',
  '32-adm-pravonarusheniya': 'Административные правонарушения и штрафы',
  '33-agro': 'Сельское хозяйство',
};

const ensureLoaded = () => ensureTable({
  file: 'methods.jsonl.gz', table: 'law_methods',
  fields: { practice: 'text', file: 'text', section: 'text', text: 'text' },
  search: { A: 'section', D: 'text' }, indexes: ['practice, file'],
});

const rows = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });

/** Ядро практики (SKILL.md): роль, порядок анализа, главные сроки и ловушки. */
const core = async (practice) =>
  (await rows("SELECT text FROM law_methods WHERE practice = :practice AND file = 'SKILL.md'", { practice }))[0]?.text || '';

/** Разделы практики и общего слоя, ближе всего к вопросу: сумма «редкость слова × вес в разделе». */
const search = (practice, query, limit = 5) => rows(`
  WITH scope AS (
    SELECT * FROM law_methods WHERE file <> 'SKILL.md'
      AND (practice IN (:practice, 'common', 'golden-brain') OR (practice = 'contract-review' AND :practice = '03-dogovornoe'))
  ),
  rare AS (
    SELECT tq, ln(1 + (SELECT count(*) FROM scope)::float / count(s.id)) AS idf
    FROM (SELECT quote_literal(lexeme)::tsquery AS tq FROM unnest(to_tsvector('russian', :query))) w
    JOIN scope s ON s.tsv @@ w.tq GROUP BY tq
  )
  SELECT s.practice, s.file, s.section, s.text
  FROM rare JOIN scope s ON s.tsv @@ rare.tq
  GROUP BY s.id, s.practice, s.file, s.section, s.text
  ORDER BY sum(rare.idf * ts_rank('{0.2,0.3,0.5,1.0}', s.tsv, rare.tq, 1)) * count(*) * CASE WHEN s.practice = :practice THEN 1.5 ELSE 1 END DESC
  LIMIT :limit`, { practice, query: String(query || '').slice(0, 2000), limit });

module.exports = { PRACTICES, core, ensureLoaded, search };

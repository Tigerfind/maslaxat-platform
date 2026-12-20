// Грузит .env (для DB_USER/DB_PASSWORD), затем ПРИНУДИТЕЛЬНО переключает на тестовую БД.
// Прямое присваивание после dotenv гарантирует override (dotenv не перезаписывает уже заданное).
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'emaslaxat_test'; // своя база, если рядом гоняет тесты другая копия проекта
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-for-jest';
process.env.PAYME_MERCHANT_ID = process.env.PAYME_MERCHANT_ID || 'test-merchant-id';
// В тестах Redis не поднимаем — код работает без него (fail-open на лимитах).
delete process.env.REDIS_URL;
// Тесты никогда не вызывают настоящий Claude; пустая строка не даёт dotenv вернуть ключ из .env.
process.env.ANTHROPIC_API_KEY = '';
// и не ходят на Mac Studio и в AI Gate
for (const key of ['AI_BASE_URL', 'AI_API_KEY', 'LEXBASE_URL', 'LEXBASE_API_KEY', 'ELEX_URL', 'ELEX_KEY']) process.env[key] = '';
// Платёжный ключ из .env не должен переключать денежные тесты с локального симулятора.
process.env.PAYME_KEY = '';
// Набор сценариев в одном файле шлёт больше запросов, чем человек за 15 минут
process.env.RATE_LIMIT_MAX = '100000';

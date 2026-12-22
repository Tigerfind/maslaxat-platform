// Перевод и сжатие: сначала шлюз AXELION (ключ elex), при отказе — Studio, как было
const legalAi = require('../src/services/legalAi');
const studio = require('../src/services/studio');

describe('plainChat через шлюз', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

  test('шлюз ответил — Studio не зовём; модель без temperature', async () => {
    Object.assign(process.env, { ELEX_URL: 'https://gate.test/v1', ELEX_KEY: 'k1', ANTHROPIC_API_KEY: '' });
    const calls = [];
    global.fetch = jest.fn(async (url, opts) => { calls.push([url, JSON.parse(opts.body)]); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: ' Got it. ' }, finish_reason: 'stop' }] }) }; });
    const viaStudio = jest.spyOn(studio, 'chat');
    expect(await legalAi.plainChat({ system: 's', messages: [{ role: 'user', content: 'Понял.' }] })).toBe('Got it.');
    expect(calls[0][0]).toBe('https://gate.test/v1/chat/completions');
    expect(calls[0][1].model).toBe('gpt-5.6-sol');
    expect(calls[0][1].temperature).toBeUndefined();
    expect(viaStudio).not.toHaveBeenCalled();
  });

  test('шлюз не пустил к модели (403) — Studio, и шлюз больше не дёргаем', async () => {
    Object.assign(process.env, { ELEX_URL: 'https://gate.test', ELEX_KEY: 'k1', ANTHROPIC_API_KEY: '' });
    global.fetch = jest.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }));
    jest.spyOn(studio, 'chat').mockResolvedValue('Studio text');
    expect(await legalAi.plainChat({ system: 's', messages: [{ role: 'user', content: 'x' }] })).toBe('Studio text');
    expect(await legalAi.plainChat({ system: 's', messages: [{ role: 'user', content: 'x' }] })).toBe('Studio text');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

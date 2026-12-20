const { withLinks, fetchText, pick, inner } = require('../src/services/linkText');

const page = (body, type = 'text/html; charset=utf-8', status = 200, headers = {}) => async () => new Response(body, { status, headers: { 'content-type': type, ...headers } });

test('внутренние адреса закрыты, внешние открыты', async () => {
  ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd12::1', 'fe80::1', '::ffff:10.0.0.1'].forEach((ip) => expect(inner(ip)).toBe(true));
  ['8.8.8.8', '172.32.0.1', '2606:4700::1111'].forEach((ip) => expect(inner(ip)).toBe(false));
  let called = 0;
  const spy = async () => { called += 1; return new Response('x'); };
  for (const link of ['http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'ftp://8.8.8.8/', 'http://8.8.8.8:6379/', 'http://user:pass@8.8.8.8/']) expect(await fetchText(link, spy)).toBeNull();
  expect(called).toBe(0);
});

test('страница превращается в текст без скриптов и тегов; переход на внутренний адрес не выполняется', async () => {
  const html = '<html><head><style>p{}</style><script>alert(1)</script></head><body><nav>Меню</nav><h1>Оферта</h1><p>Данные хранятся&nbsp;в&nbsp;Ташкенте &laquo;на серверах&raquo;.</p></body></html>';
  expect(await fetchText('http://8.8.8.8/oferta', page(html))).toBe('Оферта\nДанные хранятся в Ташкенте «на серверах».');
  expect(await fetchText('http://8.8.8.8/a', page('', 'text/html', 302, { location: 'http://10.0.0.5/admin' }))).toBeNull();
  expect(await fetchText('http://8.8.8.8/a.zip', page('PK', 'application/zip'))).toBeNull();
  expect(await fetchText('http://8.8.8.8/a', page('нет', 'text/html', 404))).toBeNull();
});

test('длинная страница сжимается до абзацев по словам вопроса, порядок сохраняется', () => {
  const text = ['Общие положения сервиса.', 'x'.repeat(300), 'Персональные данные хранятся на серверах в Ташкенте.', 'y'.repeat(300), 'Срок хранения данных — пять лет.'].join('\n');
  expect(pick(text, 'где хранятся мои данные и какой срок хранения', 200)).toBe('Персональные данные хранятся на серверах в Ташкенте.\nСрок хранения данных — пять лет.');
});

test('вопрос без ссылки не меняется; с ссылкой получает текст, с закрытой — честную пометку', async () => {
  expect(await withLinks('Можно ли уволить без приказа?')).toBe('Можно ли уволить без приказа?');
  const notes = [];
  const ok = await withLinks('Посмотри оферту http://8.8.8.8/oferta.', { fetcher: page('<p>Текст оферты</p>'), onNote: (n) => notes.push(n) });
  expect(ok).toContain('Текст страницы http://8.8.8.8/oferta (прочитан автоматически):\nТекст оферты');
  expect(notes).toEqual(['Читаю страницу 8.8.8.8']);
  expect(await withLinks('Смотри http://127.0.0.1/secret')).toContain('открыть не удалось');
});

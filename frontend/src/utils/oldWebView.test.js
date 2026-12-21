import fs from 'fs';
import path from 'path';

// Android 12 без обновлений Play держит WebView 91: там нет .at(), findLast, structuredClone, Object.hasOwn — экран падает в «Что-то пошло не так».
const BANNED = /\.at\(|\.findLast(Index)?\(|structuredClone\(|Object\.hasOwn\(|\.toSorted\(|\.toReversed\(/;
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return files(p);
  return /\.jsx?$/.test(e.name) && !/\.test\.jsx?$/.test(e.name) ? [p] : [];
});

test('нет методов, которых нет в WebView 91', () => {
  const found = files(path.join(__dirname, '..')).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
    .map((line, i) => (BANNED.test(line.replace(/\/\/.*$/, '')) ? `${path.relative(path.join(__dirname, '..'), f)}:${i + 1}` : null)).filter(Boolean));
  expect(found).toEqual([]);
});

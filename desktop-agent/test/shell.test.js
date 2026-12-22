const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translator } = require('../strings');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('значок в Dock: сборка и запуск его не прячут', () => {
  assert.ok(!JSON.stringify(require('../package.json')).includes('LSUIElement'));
  assert.ok(!/setActivationPolicy|dock\.hide/.test(read('main.js')));
});

test('у каждой кнопки окна есть действие в программе, у закрытия — подпись на трёх языках', () => {
  const main = read('main.js');
  const actions = main.slice(main.indexOf('const actions = {'), main.indexOf('const showPrivacy'));
  const names = [...read('renderer/index.html').matchAll(/data-do="(\w+)"/g)].map((m) => m[1]);
  assert.ok(names.includes('close'));
  for (const name of names) assert.match(actions, new RegExp(`\\b${name}\\b`), name);
  assert.equal(new Set(['ru', 'uz', 'en'].map((lang) => translator(lang)('close'))).size, 3);
});

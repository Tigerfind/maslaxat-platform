// supertest слушает случайный порт на всех адресах, а обращается к 127.0.0.1. macOS выдаёт такой порт, даже если на 127.0.0.1
// его уже держит другая программа (Claude, VS Code), и тогда отвечает она: 401 или 404 вместо нас. Слушаем тот адрес, к которому идём.
const net = require('net');
const { Test } = require('supertest');

Test.prototype.serverAddress = function serverAddress(app, path) {
  if (!app.address()) this._server = app.listen({ _handle: net._createServerHandle('127.0.0.1', 0, 4) }); // готовый handle: listen с адресом асинхронный, а порт нужен сразу
  return `http://127.0.0.1:${app.address().port}${path}`;
};

// Закрываем соединение с БД после всех тестов в файле, чтобы jest не висел.
const { sequelize } = require('../src/models');

afterAll(async () => {
  await sequelize.close();
});

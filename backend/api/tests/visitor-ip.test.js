const express = require('express');
const rateLimit = require('express-rate-limit');
const request = require('supertest');
const visitorIp = require('../src/middleware/visitorIp');

const env = process.env.NODE_ENV;
afterEach(() => { process.env.NODE_ENV = env; });
const app = () => {
  const a = express();
  a.set('trust proxy', 1);
  a.use(visitorIp, rateLimit({ windowMs: 60000, max: 2, validate: false }));
  a.get('/', (req, res) => res.json({ ip: req.ip }));
  return a;
};
const hit = (a, real, hop) => request(a).get('/').set('X-Real-IP', real).set('X-Forwarded-For', hop);

test('на бою лимит держится за посетителя, хотя промежуточный адрес каждый раз новый', async () => {
  process.env.NODE_ENV = 'production';
  const a = app();
  expect((await hit(a, '203.0.113.5', '10.0.0.1')).body.ip).toBe('203.0.113.5');
  expect((await hit(a, '203.0.113.5', '10.0.0.2')).status).toBe(200);
  expect((await hit(a, '203.0.113.5', '10.0.0.3')).status).toBe(429);
  expect((await hit(a, '203.0.113.6', '10.0.0.3')).status).toBe(200);
});

test('мусор в заголовке и не бой — обычный адрес', async () => {
  expect((await hit(app(), '203.0.113.5', '10.0.0.1')).body.ip).toBe('10.0.0.1');
  process.env.NODE_ENV = 'production';
  expect((await hit(app(), 'не адрес'.replace(/[^ -~]/g, 'x'), '10.0.0.1')).body.ip).toBe('10.0.0.1');
});

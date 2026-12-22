const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { RevokedToken } = require('../models');

const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** Токен входа. jti делает каждый вход отдельным: выход на одном устройстве не трогает другие. */
const signAccessToken = (user) => {
  const sv = user.passwordChangedAt ? new Date(user.passwordChangedAt).getTime() : undefined;
  return jwt.sign(
    { id: user.id, role: user.role, jti: crypto.randomUUID(), ...(sv ? { sv } : {}) },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' },
  );
};

const isRevoked = async (token) => Boolean(await RevokedToken.findByPk(hashOf(token), { attributes: ['tokenHash'] }));

/** Завершить один вход. Храним отпечаток до конца срока токена, потом он и так недействителен. */
const revoke = async (token, exp) => {
  const expiresAt = exp ? new Date(exp * 1000) : new Date('9999-01-01');
  await RevokedToken.bulkCreate([{ tokenHash: hashOf(token), expiresAt }], { ignoreDuplicates: true });
  await RevokedToken.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
};

module.exports = { hashOf, isRevoked, revoke, signAccessToken };

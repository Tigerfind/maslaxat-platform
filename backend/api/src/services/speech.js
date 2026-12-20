/** Распознавание речи: наша служба на Whisper (звук кусками → задание → опрос). Без STT_URL и STT_KEY записи разговоров в продукте нет. */
const PIECE = 15 * 1024 * 1024; // служба берёт до 16 МБ за раз
const WAIT_MS = 60 * 60 * 1000;

const configured = () => Boolean(process.env.STT_URL && process.env.STT_KEY);

const call = async (method, path, body, type) => {
  const res = await fetch(`${process.env.STT_URL.replace(/\/$/, '')}/v1/jobs${path}`, {
    method, body, headers: { Authorization: `Bearer ${process.env.STT_KEY}`, ...(type ? { 'Content-Type': type } : {}) }, signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`Распознавание речи: ${method} ${path.replace(/[0-9a-f-]{16,}/i, '…')} — ${res.status}`);
  return res.json().catch(() => ({}));
};

/** Звук целиком → [{ start, end, text }] в секундах от начала записи. */
const transcribe = async (audio, language = 'ru') => {
  const { id } = await call('POST', `?language=${language}`, '{}', 'application/json');
  try {
    for (let n = 0; n * PIECE < audio.length; n += 1) await call('PUT', `/${id}/pieces/${n}`, audio.subarray(n * PIECE, (n + 1) * PIECE), 'application/octet-stream');
    await call('POST', `/${id}/run`);
    const until = Date.now() + WAIT_MS;
    while (Date.now() < until) {
      const job = await call('GET', `/${id}`);
      if (job.status === 'done') return job.segments || [];
      if (job.status === 'failed') throw new Error(`Распознавание речи: ${job.error}`);
      await new Promise((r) => setTimeout(r, Number(process.env.STT_POLL_MS) || 3000));
    }
    throw new Error('Распознавание речи: не дождались ответа');
  } finally {
    await call('DELETE', `/${id}`).catch(() => {}); // чужой звук там не оставляем
  }
};

module.exports = { configured, transcribe };

// Ответ ИИ может идти потоком строк JSON: сначала этапы работы ({stage, found}), последней строкой итог ({done, status, body}).
// Сервер, который отвечает по-старому одним JSON, тоже годится: этапов просто не будет.
export const linesOf = (text) => String(text || '').split('\n').map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);

export const lastStage = (text) => linesOf(text).filter((x) => x.stage).pop() || null;

export const resultOf = (data) => {
  if (typeof data !== 'string') return data;
  const end = linesOf(data).find((x) => x.done);
  if (!end) throw new Error('AI stream cut');
  // ошибка внутри потока выглядит для страницы так же, как обычный отказ сервера
  if (end.status >= 400) throw Object.assign(new Error(end.body?.error || 'AI error'), { response: { status: end.status, data: end.body } });
  return end.body;
};

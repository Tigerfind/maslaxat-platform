import React, { useRef } from 'react';
import AnswerSheet from '../AI/AnswerSheet';
import ChatStyles from '../AI/ChatStyles';
import Thinking, { growLog } from '../AI/Thinking';
import { accent, langOf, shapeAnswer } from '../AI/aiFormat';
import { blocksOf } from '../AI/answerBlocks';
import LawSources from '../../components/LawSources';
import MarkdownMessage from '../../components/MarkdownMessage';
import Icon from '../../components/UI/Icon';
import { useTranslation } from '../../i18n';
import '../AI/desk.css';

/** Разбор ИИ для гостя: пока пишет — ход работы и растущий черновик, потом ответ тем же листом, что в кабинете. */
export default function GuestAnswer({ stage, answer, onSave, saveLabel, replyLabel }) {
  const { t } = useTranslation();
  const log = useRef([]);
  if (stage) log.current = growLog(log.current, stage, Date.now());
  const text = answer?.message || stage?.draft || '';
  const lang = langOf(text);
  // порция может оборваться посреди слова — недописанное придерживаем до следующей
  const shaped = shapeAnswer(answer ? text : text.replace(/[\p{L}\p{N}]+$/u, ''), answer?.sources || []);
  const blocks = blocksOf(shaped, answer?.blocks);
  const asks = answer?.blocks?.clarify; // ИИ спросил в ответ: второго вопроса у гостя нет, отвечают уже в кабинете
  return (
    <>
      <ChatStyles />
      {!answer && <Thinking compact={Boolean(text)} stage={stage?.stage} found={stage?.found} log={log.current} sources={stage?.sources} />}
      {shaped.trim() && (
        <div className="ai-answer" style={{ fontSize: 16, lineHeight: 1.6, wordBreak: 'break-word' }}>
          {blocks.verdict ? <AnswerSheet blocks={blocks} md={{ cites: [] }} lang={lang} /> : <MarkdownMessage text={accent(shaped)} cites={[]} />}
          {!answer && <p className="ai-draft-note">{t('ai.draftNote')}</p>}
        </div>
      )}
      {answer && <>
        {asks?.questions?.length > 0 && <ul className="home-asks">{asks.questions.map((q) => <li key={q.question}>{q.question}</li>)}</ul>}
        {answer.sources?.length > 0 && (
          <details className="ai-fold" style={{ marginTop: 14 }}>
            <summary>{t('ai.lawsCount', { n: answer.sources.length }, lang)}</summary>
            <LawSources sources={answer.sources} lang={lang} />
          </details>
        )}
        <p className="home-note">{t('ai.cautionText', {}, lang)}</p>
        <button type="button" className="home-go" onClick={onSave}>{asks ? replyLabel : saveLabel} <Icon name="forward" /></button>
      </>}
    </>
  );
}

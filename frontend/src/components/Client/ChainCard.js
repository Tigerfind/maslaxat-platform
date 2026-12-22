import React from 'react';
import { useTranslation } from '../../i18n';

/** Карточка на доске строками «что — значение», как запись в реестре. Пустая строка не показывается. rows: [ключ, подпись, значение] */
export const Facts = ({ rows }) => (
  <dl className="chain-facts">
    {rows.filter(([, , value]) => value && (!Array.isArray(value) || value.length)).map(([key, label, value]) => <div key={key} data-fact={key}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
);

/**
 * Карточка нити — как запись о переводе в блокчейне: кто → кому, что сделал, когда, чем подтверждено и одна строка итога.
 * Всё берётся из разбора, без вопроса к ИИ. link: { from, to, why, sure, drawn, ok }, item(id) — лист или участник.
 */
const ThreadCard = ({ link, item, go, proofOf, whoOf, next, actions }) => {
  const { t } = useTranslation();
  const a = item(link.from); const b = item(link.to);
  const party = (x) => Boolean(x.name);
  const name = (x) => x.name || x.title;
  const to = (x) => <button type="button" className="chain-link" onClick={() => go(x.id)}>{name(x)}</button>;
  const people = party(b) ? [] : whoOf(b);
  const list = (all) => all.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}{to(p)}</React.Fragment>);
  const duty = b.duty && [b.duty.who, b.duty.to].filter(Boolean).join(' → ');
  const who = party(a) ? to(a) : duty || (people.length ? list(people) : null);
  const did = party(a) ? [link.why || t('cases.whoTied'), !party(b) && b.title].filter(Boolean).join(': ') : b.title;
  const backed = [a, b].filter((x) => !party(x));
  const after = party(b) ? [] : next(b.id);
  const state = b.duty && t(`cases.duty_${b.duty.state}`);
  return (
    <>
      <div className="chain-title chain-tx">{to(a)}<span aria-hidden="true">→</span><span className="sr-only">{t('cases.txTo')}</span>{to(b)}</div>
      <p className="chain-verdict" data-sure={link.sure}><i aria-hidden="true" />{t(`cases.tx_${link.sure}`)}</p>
      <Facts rows={[
        ['who', t('cases.txWho'), who],
        ['did', t(!party(a) && b.duty ? 'cases.txDuty' : 'cases.txDid'), did],
        ['why', t('cases.txWhy'), !party(a) && link.why],
        ['when', t('cases.txWhen'), [!party(b) && b.date, b.duty?.due && t('cases.dutyDue', { due: b.duty.due })].filter(Boolean).join(' · ')],
        ['amount', t('cases.factAmount'), b.amount],
        ['proof', t('cases.txProof'), backed.map((x) => <div key={x.id} className="chain-backed">{backed.length > 1 && <small>{x.title}</small>}{proofOf(x)}{x.quote && <blockquote>«{x.quote}»</blockquote>}</div>)],
        ['sum', t('cases.txSum'), [state && t('cases.txState', { state }), after.length ? <React.Fragment key="n">{t('cases.leadsTo')} {list(after)}</React.Fragment> : !party(b) && t('cases.txEnd')].filter(Boolean).map((x, i) => <React.Fragment key={i}>{i > 0 && '. '}{x}</React.Fragment>)],
      ]} />
      {actions}
    </>
  );
};

export default ThreadCard;

import React from 'react';
import './camel.css';

/** Верблюжонок elex: sit — сидит на поле в пустом чате, read — листает бумаги, пока elex думает. Для читалки его нет. */
export default function Camel({ pose }) {
  return <span className={`camel camel-${pose}`} aria-hidden="true" />;
}

import React from 'react';
import p from '../Brand/logoPaths';
import './callSign.css';

const HOLE = 'M-50 -20.7L-20.7 -50H20.7L50 -20.7V20.7L20.7 50H-20.7L-50 20.7Z'; // окно внутри обеих линий знака
const whole = { maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 256, height: 256 };
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');

/** Знак eMaslaXat — рамка вокруг собеседника. Пока идёт вызов, нити с каждым гудком делают оборот; still — сплетены и стоят. */
const CallSign = ({ name, photo, still }) => (
  <svg className={`call-sign${still ? ' still' : ''}`} viewBox="34 34 188 188" fill="none" aria-hidden="true">
    <mask id="callOurs" {...whole}><path fill="#fff" d="M0 0H256V256H0Z" /><path className="cut" d={p.cutG} stroke="#000" /></mask>
    <mask id="callTheirs" {...whole}><path fill="#fff" d="M0 0H256V256H0Z" /><path className="cut" d={p.cutB} stroke="#000" /></mask>
    <clipPath id="callHole"><path transform="translate(128 128)" d={HOLE} /></clipPath>
    {photo ? <image href={photo} x="78" y="78" width="100" height="100" preserveAspectRatio="xMidYMid slice" clipPath="url(#callHole)" />
      : <text x="128" y="129">{initials(name)}</text>}
    <g mask="url(#callOurs)"><path className="ours" d={p.shape} /></g>
    <g mask="url(#callTheirs)"><g transform={p.turn}><path className="theirs" d={p.shape} /></g></g>
  </svg>
);

export default CallSign;

import React from 'react';
import { SvgIcon } from '@mui/material';


/**
 * Свои значки (манера «Срез с ромбом», выбрана владельцем 19.12.2026): сетка 24, линия 1,5, углы срезаны под 45°,
 * в значке одна деталь — бронзовый ромб из знака. Меньше 20 px ромб сливается в точку, поэтому там его нет.
 * Новый значок рисовать по тем же правилам; там, где действие понятнее словом, значок не нужен.
 */
const oct = (cx, cy, r) => {
  const k = r * 0.4142;
  return `M${cx - k} ${cy - r}L${cx + k} ${cy - r}L${cx + r} ${cy - k}L${cx + r} ${cy + k}L${cx + k} ${cy + r}L${cx - k} ${cy + r}L${cx - r} ${cy + k}L${cx - r} ${cy - k}Z`;
};

// имя: [контур, ромб [x, y, полуразмер] или null, контур для размера без ромба (если отличается)]
export const ICONS = {
  search: [`${oct(10.5, 10.5, 6)}M15.2 15.2L20 20`, [10.5, 10.5, 1.6]],
  menu: ['M4 7H20M4 12H20M4 17H12.5', [16.5, 17, 1.8], 'M4 7H20M4 12H20M4 17H14'],
  close: ['M6 6L18 18M18 6L6 18', null],
  bell: ['M4.5 17H19.5M7 17V10.5L10 6H14L17 10.5V17', [12, 20, 1.7], 'M4.5 17H19.5M7 17V10.5L10 6H14L17 10.5V17M10.5 20H13.5'],
  document: ['M6 3.5H14L18 7.5V20.5H6ZM12.5 12H15M9 16H13', [9.6, 12, 1.5], 'M6 3.5H14L18 7.5V20.5H6ZM9 12H15M9 16H13'],
  upload: ['M12 15V4.5M7.5 9L12 4.5L16.5 9M5 15.5V19.5H19V15.5', null],
  download: ['M12 4V14M7.5 9.5L12 14L16.5 9.5M5 16V19.5H19V16', null],
  heart: ['M12 20L4.5 12.5V8.5L7.5 5.5H9.5L12 8L14.5 5.5H16.5L19.5 8.5V12.5Z', null],
  chat: ['M4.5 5.5H19.5V16.5H11L7 20V16.5H4.5Z', [12, 11, 1.8]],
  video: ['M3.5 7H15V17H3.5ZM15 10.5L20.5 7.5V16.5L15 13.5', [9.2, 12, 1.7]],
  calendar: ['M4.5 6H19.5V19.5H4.5ZM4.5 10H19.5M8.5 3.5V7M15.5 3.5V7', [12, 15, 1.8]],
  clock: [`${oct(12, 12, 8)}M12 7.5V12`, [14.6, 13.8, 1.6], `${oct(12, 12, 8)}M12 7.5V12L15 14`],
  moon: ['M19 14.5A7.5 7.5 0 1 1 9.5 5A6 6 0 0 0 19 14.5Z', null],
  sun: [`${oct(12, 12, 3.6)}M12 3V5M12 19V21M3 12H5M19 12H21M5.6 5.6L7 7M17 17L18.4 18.4M5.6 18.4L7 17M17 7L18.4 5.6`, null],
  globe: [`${oct(12, 12, 8)}M4 12H20M12 4L9 8V16L12 20M12 4L15 8V16L12 20`, null],
  help: [`${oct(12, 12, 8)}M9.5 9.5L11 8H13L14.5 9.5V11L12 13V14`, [12, 16.8, 1.3], `${oct(12, 12, 8)}M9.5 9.5L11 8H13L14.5 9.5V11L12 13V14M12 16.3V17.3`],
  more: ['M4.5 12H6.5M17.5 12H19.5', [12, 12, 1.6], 'M4.5 12H6.5M11 12H13M17.5 12H19.5'],
  eye: ['M2.5 12L7 7H17L21.5 12L17 17H7Z', [12, 12, 2.2], 'M2.5 12L7 7H17L21.5 12L17 17H7ZM11 12H13'],
  trash: ['M5 7H19M9.5 7V4.5H14.5V7M7 7V20H17V7M10.5 11V16M13.5 11V16', null],
  folder: ['M3.5 6H9.5L11.5 8.5H20.5V18.5H3.5Z', null],
  link: ['M10 14L14 10M8.5 11L6 13.5V16L8 18H10.5L13 15.5M15.5 13L18 10.5V8L16 6H13.5L11 8.5', null],
  phone: ['M5 4.5H9L10.5 9L8.5 10.5L13.5 15.5L15 13.5L19.5 15V19L17.5 19.5L10 16.5L5.5 9Z', null],
  check: ['M5 12.5L10 17.5L19 7', null],
  plus: ['M12 5V19M5 12H19', null],
  edit: ['M5 19V15.5L15.5 5L19 8.5L8.5 19ZM13 7.5L16.5 11', null],
  chevron: ['M6 9.5L12 15.5L18 9.5', null],
  clip: ['M16 8V16L13.5 18.5H10.5L8 16V7L10 5H12.5L14 6.5V15L12.5 16L11 15V8', null],
  mic: ['M9.5 5L11 3.5H13L14.5 5V12L13 13.5H11L9.5 12ZM6.5 11V12.5L9.5 16H14.5L17.5 12.5V11M12 16V20', null],
  send: ['M4 12L20 4.5L16 19.5L11.5 13.5ZM11.5 13.5L20 4.5', null],
  star: ['M12 3.5L14.5 9L20.5 9.8L16 14L17.2 20L12 17L6.8 20L8 14L3.5 9.8L9.5 9Z', null],
  settings: ['M4 8H7M11 8H20M4 16H13M17 16H20M7.5 8L9 6.5L10.5 8L9 9.5ZM13.5 16L15 14.5L16.5 16L15 17.5Z', null],
  user: [`${oct(12, 8.5, 4)}M4.5 20V18L8 15H16L19.5 18V20`, null],
  archive: ['M4 5H20V9H4ZM5.5 9V19.5H18.5V9M10 13H14', null],
  refresh: ['M19 12L16.5 17L12 19L7.5 17L5 12L7.5 7L12 5L16 6.5M16.5 3V7H12.5', null],
  back: ['M19 12H5M11 6L5 12L11 18', null],
  up: ['M12 19V5M6 11L12 5L18 11', null],
  down: ['M12 5V19M6 13L12 19L18 13', null],
  stop: ['M7 7H17V17H7Z', null],
  gavel: ['M12 3L15 6L9 12L6 9ZM12.5 8.5L20 16L18 18L10.5 10.5M4 20.5H13', null],
  lock: ['M6 11H18V20H6ZM8.5 11V7.5L10.5 5H13.5L15.5 7.5V11', [12, 15.5, 1.5], 'M6 11H18V20H6ZM8.5 11V7.5L10.5 5H13.5L15.5 7.5V11M12 14.5V16.5'],
  pin: ['M12 21L6 13V8.5L9 5H15L18 8.5V13Z', [12, 10, 1.8], 'M12 21L6 13V8.5L9 5H15L18 8.5V13ZM11 10H13'],
  warning: ['M12 4L21 19.5H3ZM12 10V14.5M12 16.8V17.6', null],
  mail: ['M3.5 6H20.5V18H3.5ZM3.5 6.5L12 13L20.5 6.5', null],
  camera: ['M3.5 8H7.5L9.5 5.5H14.5L16.5 8H20.5V18.5H3.5Z', [12, 13, 2.4], `M3.5 8H7.5L9.5 5.5H14.5L16.5 8H20.5V18.5H3.5Z${oct(12, 13, 2.6)}`],
  gift: ['M4 9H20V12.5H4ZM5.5 12.5V20H18.5V12.5M12 9V20M12 9L9 5.5H7.5L7 7L9 9M12 9L15 5.5H16.5L17 7L15 9', null],
  thumbUp: ['M4.5 11H8V20H4.5ZM8 11L11.5 4H13.5V9.5H19.5V14L17.5 20H8', null],
  thumbDown: ['M19.5 13H16V4H19.5ZM16 13L12.5 20H10.5V14.5H4.5V10L6.5 4H16', null],
  print: ['M7 9V4H17V9M7 16H4V9H20V16H17M7 13H17V20H7Z', null],
  image: ['M4 5H20V19H4ZM4 16L9 11L13 15L16 12L20 16', [15.5, 8.8, 1.4]],
  copy: ['M8 8H19V20H8ZM5 16V4H16', null],
  callEnd: ['M3.5 13.5L6 10.5H18L20.5 13.5L18.5 16L15.5 14.5V12.5H8.5V14.5L5.5 16Z', null],
  screen: ['M3.5 5H20.5V16.5H3.5ZM8 20H16M12 13.5V8.5M9.5 10.5L12 8.5L14.5 10.5', null],
  screenOff: ['M3.5 5H20.5V16.5H3.5ZM8 20H16M9.5 8.5L14.5 13.5M14.5 8.5L9.5 13.5', null],
  fullscreen: ['M4.5 9V4.5H9M15 4.5H19.5V9M19.5 15V19.5H15M9 19.5H4.5V15', null],
  fullscreenExit: ['M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15H19.5M4.5 15H9V19.5', null],
  clockPlus: [`${oct(11, 13, 7)}M11 9V13L13.5 14.5M19 2.5V7.5M16.5 5H21.5`, null],
  pip: ['M3.5 5H20.5V19H3.5ZM12 12H18V16.5H12Z', null],
  keyboard: ['M3 6.5H21V17.5H3ZM6.5 10H7.5M10 10H11M13.5 10H14.5M17 10H18M8 14H16', null],
  moreVert: ['M12 5.2V6.8M12 11.2V12.8M12 17.2V18.8', null],
  play: ['M8 5L19 12L8 19Z', null],
  pause: ['M8.5 5.5V18.5M15.5 5.5V18.5', null],
  spark: ['M12 3L14 10L21 12L14 14L12 21L10 14L3 12L10 10Z', null],
  award: [`${oct(12, 9, 5.5)}M9 14V21L12 19L15 21V14`, [12, 9, 1.8], `${oct(12, 9, 5.5)}M9 14V21L12 19L15 21V14M11 9H13`],
  verified: [`${oct(12, 12, 8)}M8.5 12L11 14.5L15.5 9.5`, null],
  receipt: ['M6 3.5H18V20.5L15 18.5L12 20.5L9 18.5L6 20.5ZM9 8H15M9 12H15', null],
  logout: ['M10 4.5H4.5V19.5H10M9 12H20M16 8L20 12L16 16', null],
  people: [`${oct(9, 8.5, 3.5)}M3 19.5V17.5L6 15H12L15 17.5V19.5M15.5 5.5L17.5 7.5V9.5L15.5 11.5M17 15L20.5 17.5V19.5`, null],
  card: ['M3.5 6.5H20.5V17.5H3.5ZM3.5 10H20.5M6.5 14H10', null],
  chain: ['M3 4.5H10V14.5H3ZM14 9.5H21V19.5H14ZM10 9H12V15H14', null],
  layers: ['M4 8L12 4.5L20 8L12 11.5ZM4 12L12 15.5L20 12M4 16L12 19.5L20 16', null],
  briefcase: ['M3.5 8H20.5V19H3.5ZM9 8V5H15V8M3.5 13H20.5', null],
  left: ['M14.5 6L8.5 12L14.5 18', null],
  right: ['M9.5 6L15.5 12L9.5 18', null],
  external: ['M13 4.5H19.5V11M19.5 4.5L11 13M17 14V19.5H4.5V7H10', null],
  share: ['M12 15V4M8 8L12 4L16 8M6 11.5V19.5H18V11.5', null],
  error: [`${oct(12, 12, 8)}M12 7.5V13M12 15.5V16.5`, null],
  shield: ['M12 3.5L19 6.5V12.5L16 17.5L12 20.5L8 17.5L5 12.5V6.5Z', [12, 11.5, 2], 'M12 3.5L19 6.5V12.5L16 17.5L12 20.5L8 17.5L5 12.5V6.5ZM11 11.5H13'],
  trend: ['M3.5 17L9.5 11L13.5 15L20.5 8M15.5 8H20.5V13', null],
  forward: ['M5 12H19M13 6L19 12L13 18', null],
  hourglass: ['M7 4H17V7L13 12L17 17V20H7V17L11 12L7 7Z', null],
  power: ['M12 3.5V11M7.5 6.5L5 10V14L8 18.5H16L19 14V10L16.5 6.5', null],
  block: ['M8.5 4H15.5L20 8.5V15.5L15.5 20H8.5L4 15.5V8.5ZM6.5 6.5L17.5 17.5', null],
  unlock: ['M6 11H18V20H6ZM8.5 11V7.5L10.5 5H13.5L15.5 7.5', [12, 15.5, 1.5], 'M6 11H18V20H6ZM8.5 11V7.5L10.5 5H13.5L15.5 7.5M12 14.5V16.5'],
  grid: ['M4 4H10.5V10.5H4ZM13.5 4H20V10.5H13.5ZM4 13.5H10.5V20H4ZM13.5 13.5H17.5L20 16V20H13.5Z', null],
  save: ['M5 4.5H16L19.5 8V19.5H5ZM8.5 4.5V9H14.5V4.5M8.5 19.5V14H15.5V19.5', null],
  school: ['M2.5 9L12 4.5L21.5 9L12 13.5ZM6.5 11.5V16L12 19L17.5 16V11.5', null],
  headset: ['M5 14V11L8 6H16L19 11V14M5 13H8V18H5ZM16 13H19V18H16ZM19 18L17 20.5H13', null],
  bulb: [`${oct(12, 10, 6)}M9.5 19H14.5M10.5 21.5H13.5M12 16V13`, null],
  text: ['M4 7V5H14V7M9 5V19M7 19H11M14 12V11H20V12M17 11V19M15.5 19H18.5', null],
  unarchive: ['M4 5H20V9H4ZM5.5 9V19.5H18.5V9M12 17V12M10 14L12 12L14 14', null],
  calendarCheck: ['M4.5 6H19.5V19.5H4.5ZM4.5 10H19.5M8.5 3.5V7M15.5 3.5V7M9 15L11 17L15 13', null],
  calendarMove: ['M4.5 6H19.5V19.5H4.5ZM4.5 10H19.5M8.5 3.5V7M15.5 3.5V7M8.5 15H15.5M13 12.5L15.5 15L13 17.5', null],
  bolt: ['M13 3L5 13.5H11L10 21L19 10H13Z', null],
};
ICONS.eyeOff = [`${ICONS.eye[2]}M4 4L20 20`, null];
ICONS.micOff = [`${ICONS.mic[0]}M4 4L20 20`, null];
ICONS.videoOff = [`${ICONS.video[0]}M4 4L20 20`, null];
ICONS.heartFull = ICONS.heart;
ICONS.starFull = ICONS.star;

const paths = (name, withAcc) => {
  const [withAccent, acc, plain] = ICONS[name] || ICONS.more;
  const showAcc = acc && withAcc;
  return (
    <>
      <path fill={name.endsWith('Full') ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter" d={showAcc ? withAccent : (plain || withAccent)} />
      {showAcc && <path className="icon-acc" d={`M${acc[0]} ${acc[1] - acc[2]}L${acc[0] + acc[2]} ${acc[1]}L${acc[0]} ${acc[1] + acc[2]}L${acc[0] - acc[2]} ${acc[1]}Z`} />}
    </>
  );
};

const Icon = ({ name, size = 20, style, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0, ...style }} {...rest}>
    {paths(name, size >= 20)}
  </svg>
);

// Замена значка Material на том же месте: те же sx, fontSize и color. Набор имён — в iconSet.js.
export const svgIcon = (name) => {
  const C = React.forwardRef(({ sx, fontSize, ...rest }, ref) => {
    const px = typeof sx?.fontSize === 'number' ? sx.fontSize : fontSize === 'small' ? 18 : 24;
    return <SvgIcon ref={ref} sx={sx} fontSize={fontSize} {...rest}>{paths(name, px >= 20)}</SvgIcon>;
  });
  C.displayName = `Icon(${name})`;
  C.muiName = 'SvgIcon';
  return C;
};

export default Icon;

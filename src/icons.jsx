import React from 'react';

const paths = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  people: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  chart: 'M3 21h18M6 17v-5M12 17V7M18 17V3',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  wallet: 'M20 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h15V8H5a3 3 0 0 1 0-6M20 12h-5a2 2 0 0 0 0 4h5M16 14h.1',
  plus: 'M12 5v14M5 12h14',
  income: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  purchase: 'M3 8h18l-2 13H5zM8 8V6a4 4 0 0 1 8 0v2',
  receive: 'M4 12h15m-6-6 6 6-6 6',
  pay: 'M20 12H5m6-6-6 6 6 6',
  briefcase: 'M3 8h18v13H3zM8 8V4h8v4M3 13h18M10 13v2h4v-2',
  house: 'M3 10 12 3l9 7M5 9v12h14V9M9 21v-7h6v7',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  bank: 'M2 8 12 3l10 5zM5 10v8M10 10v8M14 10v8M19 10v8M3 21h18',
  search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14m5-2 6 6',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'm9 18 6-6-6-6',
  down: 'm6 9 6 6 6-6',
  logout: 'M9 4H4v16h5M13 8l4 4-4 4M8 12h9',
  download: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
  edit: 'm4 16 12-12 4 4L8 20H4zM13 7l4 4',
  shield: 'M12 2 3 6v6c0 5 4 8 9 10 5-2 9-5 9-10V6z',
  swap: 'M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4',
};
export function Icon({ name, size = 22, className = '' }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name] || paths.grid} />
  </svg>;
}
export function Brand() {
  return <div className="brand"><span className="brand-mark"><span>₹</span></span><span>Hisab Kitab<small>Finance manager</small></span></div>;
}

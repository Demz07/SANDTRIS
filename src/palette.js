export const SAND_COLORS = [
  null,
  {
    id: 1,
    name: 'Ruby',
    hex: '#e84556',
    shades: ['#ff7a85', '#e84556', '#c92a42', '#9e1b34'],
    glow: '#ffb3ba',
  },
  {
    id: 2,
    name: 'Amber',
    hex: '#f5b638',
    shades: ['#ffe07d', '#f5b638', '#d98f1e', '#b06910'],
    glow: '#fff0b3',
  },
  {
    id: 3,
    name: 'Jade',
    hex: '#38c97e',
    shades: ['#7ff0ad', '#38c97e', '#1fa362', '#127a49'],
    glow: '#b8ffd6',
  },
  {
    id: 4,
    name: 'Cobalt',
    hex: '#4290f5',
    shades: ['#82c0ff', '#4290f5', '#266cd4', '#184ca3'],
    glow: '#bfe0ff',
  },
  {
    id: 5,
    name: 'Amethyst',
    hex: '#c754f5',
    shades: ['#f0a3ff', '#c754f5', '#9c2fd4', '#701ba3'],
    glow: '#f7ccff',
  },
];

export const UI_THEME = {
  bgDeep: '#100d1c',
  bgMid: '#1a152e',
  bgPanel: '#241e3d',
  bgPanelDark: '#161229',
  wellBg: '#0c0a17',
  wellGrid: '#16132b',
  borderDark: '#090712',
  borderLight: '#5a4e8c',
  borderHighlight: '#8b7cc7',
  borderShadow: '#161129',
  textPrimary: '#f7f2e8',
  textMuted: '#a69cc9',
  accentGold: '#f5b638',
  danger: '#ff4757',
};

export function hexToAbgr(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

export const SAND_ABGR = SAND_COLORS.map((entry) =>
  entry ? entry.shades.map(hexToAbgr) : null
);

export const FLASH_ABGR = [
  hexToAbgr('#ffffff'),
  hexToAbgr('#fff4b8'),
  hexToAbgr('#ffe07d'),
];

export const WELL_BG_ABGR = hexToAbgr(UI_THEME.wellBg);
export const WELL_GRID_ABGR = hexToAbgr(UI_THEME.wellGrid);
export const WELL_STRIPE_ABGR = hexToAbgr('#0f0c1d');

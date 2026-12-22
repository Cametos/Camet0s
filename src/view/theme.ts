import type { Level } from '../core/types';

/** Места, где стоит остановка. Меняются каждые пять уровней. */
export interface Theme { grass: string; spot: string; edge: string; leaves: string[]; flowers: string[]; lot: string; seam: string }

const THEMES: Theme[] = [
  // Парк
  { grass: '#a5d47a', spot: '#94c868', edge: '#7fb257', leaves: ['#4fa345', '#62b850', '#3f9152'], flowers: ['#ffffff', '#ff9fc0', '#ffe169'], lot: '#cdd4e0', seam: '#bcc4d3' },
  // Сакура
  { grass: '#f9ccd3', spot: '#f3bbc6', edge: '#dd9fb0', leaves: ['#ff9dbd', '#ffb3cb', '#f581a8'], flowers: ['#ffffff', '#ff7fa8', '#fff0a8'], lot: '#d5d3e2', seam: '#c4c1d6' },
  // Набережная
  { grass: '#a6dfe0', spot: '#93d3d6', edge: '#74b7bd', leaves: ['#2f9d83', '#43b592', '#268a78'], flowers: ['#ffffff', '#ffd45e', '#ff9b7d'], lot: '#d3dae0', seam: '#c1cad3' },
  // Зима
  { grass: '#e3edf7', spot: '#d5e3f1', edge: '#b5c8dd', leaves: ['#f7fbff', '#7fb7a6', '#5a9c8c'], flowers: ['#ffffff', '#c9dcf0', '#f2f7fd'], lot: '#c3cbdb', seam: '#b2bcd0' },
];

export const themeOf = (level: Level): Theme => THEMES[Math.floor((level.id - 1) / 5) % THEMES.length];

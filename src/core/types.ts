export type ShapeName = 'circle' | 'heart' | 'diamond' | 'camera' | 'car' | 'bus' | 'square';

/** 0 малолитражка, 1 минивэн, 2 пикап, 3 микроавтобус, 4 автобус */
export type Kind = 0 | 1 | 2 | 3 | 4;

export interface Vehicle {
  x: number;
  y: number;
  /** Направление, шаг 45 градусов: 0 вправо, 2 вниз, 4 влево, 6 вверх */
  dir: number;
  kind: Kind;
  color: number;
}

export interface Level {
  id: number;
  lot: ShapeName;
  /** Половина стороны квадрата, в который вписана парковка */
  lotSize: number;
  stops: number;
  vehicles: Vehicle[];
  /** Фигура, по которой ходит толпа */
  figure: ShapeName;
  /** Сколько дорог приводит людей на фигуру */
  roads: number;
  /** Сколько рядов помещается на фигуре */
  capacity: number;
  /** Цвета рядов в порядке входа. Ряд i приходит по дороге i % roads. */
  rows: number[];
  /** Порядок машин, при котором уровень пройден */
  solution: number[];
  /** Доля побед программы, которая играет осторожно, но не идеально */
  winRate: number;
  /** Сколько минут занимает прохождение без единой ошибки */
  minutes: number;
}

/** Людей в ряду. Ряд всегда одного цвета и садится в машину целиком. */
export const ABREAST = 4;
/** Сколько рядов вмещает машина */
export const ROWS: Record<Kind, number> = { 0: 3, 1: 4, 2: 5, 3: 7, 4: 10 };
export const LENGTH: Record<Kind, number> = { 0: 1.5, 1: 1.9, 2: 2.2, 3: 2.6, 4: 3.4 };
export const WIDTH = 1;
export const KINDS: Kind[] = [0, 1, 2, 3, 4];

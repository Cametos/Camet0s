export type ShapeName = 'circle' | 'heart' | 'diamond' | 'camera' | 'car' | 'bus' | 'square';

/** 0 = маленькая машина, 1 = минивэн, 2 = автобус */
export type Kind = 0 | 1 | 2;

export interface Vehicle {
  x: number;
  y: number;
  /** Направление, шаг 45 градусов: 0 вправо, 2 вниз, 4 влево, 6 вверх */
  dir: number;
  kind: Kind;
  color: number;
}

export interface Road {
  shape: ShapeName;
  /** Сколько людей одновременно помещается на фигуре */
  capacity: number;
  /** Цвета людей в порядке входа на дорогу */
  people: number[];
}

export interface Level {
  id: number;
  lot: ShapeName;
  /** Половина стороны квадрата, в который вписана парковка */
  lotSize: number;
  stops: number;
  vehicles: Vehicle[];
  roads: Road[];
  /** Порядок машин, при котором уровень пройден */
  solution: number[];
  /** Доля побед программы, которая играет осторожно, но не идеально */
  winRate: number;
}

export const SEATS: Record<Kind, number> = { 0: 4, 1: 6, 2: 10 };
export const LENGTH: Record<Kind, number> = { 0: 1.6, 1: 2.2, 2: 3.4 };
export const WIDTH = 1;

import { FIGURE, type Figure } from './figure';
import { boarded, type Game, type State } from './rules';
import { ROWS } from './types';

/** Сколько ряд бежит от выхода с фигуры до машины, секунд */
export const RUN = 0.75;
const LEAVE_PAUSE = 0.32, CLEAR_STOP = 0.25;

export interface Slot { row: number; color: number; since: number }
export interface Bus {
  vehicle: number; color: number; stop: number; left: number;
  /** По часам машин */
  sentAt: number; arriveAt: number; leaveAt: number;
  /** По часам людей: когда сел последний ряд и когда все уже внутри */
  lastBoard: number; fullAt: number;
}
export type SimEvent =
  | { type: 'join'; row: number; slot: number; road: number }
  | { type: 'board'; row: number; slot: number; bus: Bus; color: number };

/** Живая партия: толпа идёт по фигуре, ряды садятся, проходя мимо выхода. Не зависит от графики. */
export class Sim {
  /** Часы людей. Их ускоряет переключатель скорости. */
  time = 0;
  /** Часы машин: всегда идут в обычном темпе */
  clock = 0;
  slots: (Slot | null)[];
  buses: Bus[] = [];
  /** Следующий ряд на каждой дороге */
  next: number[];
  boarded: number;
  private lap: number;

  constructor(readonly game: Game, state: State, readonly figure: Figure, private drive: (vehicle: number, stop: number) => number) {
    const { rows, capacity, roads } = game.level;
    this.lap = figure.length / FIGURE.speed;
    this.next = Array.from({ length: roads }, (_, r) => state.entered + ((r - (state.entered % roads) + roads) % roads));
    this.boarded = boarded(state);
    // На фигуре остаются последние из вошедших рядов каждого цвета
    const keep = state.onFigure.slice();
    const on: number[] = [];
    for (let i = state.entered - 1; i >= 0; i--) if (keep[rows[i]] > 0) { keep[rows[i]]--; on.push(i); }
    this.slots = Array.from({ length: capacity }, (_, i) => (i < on.length ? { row: on[i], color: rows[on[i]], since: -9 } : null));
    this.buses = state.parked.map((p, stop) => ({
      ...p, stop, sentAt: -9, arriveAt: -9, leaveAt: Infinity, lastBoard: -9, fullAt: Infinity,
    }));
  }

  position(slot: number, time = this.time) { return slot / this.slots.length + time / this.lap; }

  freeStops(): number[] {
    const busy = new Set(this.buses.filter((b) => this.clock < b.leaveAt + CLEAR_STOP).map((b) => b.stop));
    return Array.from({ length: this.game.level.stops }, (_, i) => i).filter((i) => !busy.has(i));
  }

  send(vehicle: number, stop: number): Bus {
    const { kind, color } = this.game.level.vehicles[vehicle];
    const bus: Bus = {
      vehicle, color, stop, left: ROWS[kind], sentAt: this.clock,
      arriveAt: this.clock + this.drive(vehicle, stop), leaveAt: Infinity, lastBoard: -9, fullAt: Infinity,
    };
    this.buses.push(bus);
    return bus;
  }

  /** Все уехали */
  get empty() { return this.buses.every((b) => this.clock > b.leaveAt + CLEAR_STOP); }

  /** `dt` проходит у людей, `carDt` у машин */
  step(dt: number, carDt = dt): SimEvent[] {
    const events: SimEvent[] = [], { rows, capacity } = this.game.level, { gate, entries } = this.figure;
    const before = this.time;
    this.time += dt;
    this.clock += carDt;
    for (const b of this.buses) if (b.leaveAt === Infinity && this.time >= b.fullAt) b.leaveAt = this.clock;
    const passes = (slot: number, at: number) => Math.floor(this.position(slot, before) - at) !== Math.floor(this.position(slot) - at);
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot && passes(i, gate)) {
        // Только машина, отправленная раньше других того же цвета, даже если она ещё едет
        const bus = this.buses.find((b) => b.color === slot.color && b.left > 0);
        if (bus && bus.arriveAt <= this.clock) {
          bus.left--;
          bus.lastBoard = this.time;
          if (!bus.left) bus.fullAt = this.time + RUN + LEAVE_PAUSE;
          this.slots[i] = null;
          this.boarded++;
          events.push({ type: 'board', row: slot.row, slot: i, bus, color: slot.color });
        }
      }
      // Все ряды до этого номера войдут при любом порядке, поэтому дороги не ждут друг друга:
      // свободное место занимает первая дорога, мимо которой оно проходит
      const limit = Math.min(rows.length, this.boarded + capacity);
      for (let r = 0; r < this.next.length && !this.slots[i]; r++) {
        const row = this.next[r];
        if (row >= limit || !passes(i, entries[r])) continue;
        this.next[r] += this.next.length;
        this.slots[i] = { row, color: rows[row], since: this.time };
        events.push({ type: 'join', row, slot: i, road: r });
      }
    }
    return events;
  }
}

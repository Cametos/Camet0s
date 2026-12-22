import * as THREE from 'three';
import { angleOf, collision } from '../core/geometry';
import { activeBlockers, boarded, canLeave, createGame, send, start, status, type Game, type State } from '../core/rules';
import { RUN, Sim, type Bus } from '../core/sim';
import { ABREAST, LENGTH, WIDTH, type Level } from '../core/types';
import { Effects } from './effects';
import { paintGround } from './ground';
import { driveIn, driveOut, figurePoint, layoutOf, STOP_SCALE, Track, type Layout, type Pose } from './layout';
import { Crowd, Fleet } from './models';

const SPEED = 13, SHOULDER = 0.33, JOIN = 0.3, STAGGER = 0.05;

interface Drive { bus: Bus; into: Track; out: Track; puffAt: number; cheered: boolean }
interface Bump { car: number; other: number; distance: number; at: number; hitAt: number; hit: boolean }
interface Runner { from: Pose; bus: Bus; color: number; at: number }

export type TapResult = 'sent' | 'blocked' | 'full' | 'none';
export interface Label { key: string; text: string; x: number; z: number }

/** Показывает живую партию: толпу, машины и эффекты. Исход считают правила и Sim. */
export class Board {
  readonly scene = new THREE.Group();
  readonly game: Game;
  readonly layout: Layout;
  readonly sim: Sim;
  state: State;
  private drives = new Map<number, Drive>();
  private bumps: Bump[] = [];
  private runners: Runner[] = [];
  private flash = new Map<number, number>();
  /** На сколько рядов каждая очередь ещё не подтянулась */
  private lag: number[];
  private fleet: Fleet;
  private crowd = new Crowd(700);
  private effects = new Effects();
  private ground: THREE.Mesh;

  constructor(readonly level: Level, wide: boolean, readonly taps: number[] = []) {
    this.game = createGame(level);
    this.state = taps.reduce((s, v) => send(this.game, s, v), start(this.game));
    this.layout = layoutOf(level, wide);
    this.lag = Array(level.roads).fill(0);
    this.sim = new Sim(this.game, this.state, this.layout.figure, (v, stop) => this.trackIn(v, stop).length / SPEED + 0.15);
    this.ground = paintGround(level, this.layout);
    this.fleet = new Fleet(level.vehicles);
    this.scene.add(this.ground, this.fleet.group, this.crowd.mesh, this.effects.mesh);
    for (const bus of this.sim.buses) this.addDrive(bus);
    level.vehicles.forEach((_, i) => { if (this.state.inLot[i]) this.home(i); else if (!this.drives.has(i)) this.fleet.hide(i); });
  }

  get status() { return status(this.game, this.state); }
  get carsLeft() { return this.state.inLot.filter(Boolean).length; }
  get peopleLeft() { return (this.level.rows.length - this.sim.boarded) * ABREAST; }
  /** Живая сцена догнала правила: больше никто не может сесть */
  get settled() {
    return this.sim.boarded === boarded(this.state) && !this.runners.length && (this.status !== 'won' || this.sim.empty);
  }

  position(i: number) {
    const { lot } = this.layout, v = this.level.vehicles[i];
    return { x: lot.x + v.x * lot.scale, y: lot.z + v.y * lot.scale };
  }

  tap(x: number, z: number): TapResult {
    const { lot } = this.layout;
    let best = -1, near = 0.55;
    this.level.vehicles.forEach((v, i) => {
      if (!this.state.inLot[i]) return;
      const dx = (x - lot.x) / lot.scale - v.x, dy = (z - lot.z) / lot.scale - v.y;
      const c = Math.cos(angleOf(v.dir)), s = Math.sin(angleOf(v.dir));
      const d = Math.max(Math.abs(dx * c + dy * s) - LENGTH[v.kind] / 2, Math.abs(dy * c - dx * s) - WIDTH / 2);
      if (d < near) { near = d; best = i; }
    });
    return best < 0 ? 'none' : this.sendCar(best);
  }

  sendCar(i: number): TapResult {
    if (!canLeave(this.game, this.state, i)) {
      if (this.bumps.some((b) => b.car === i)) return 'blocked';
      const { distance, other } = collision(this.level.vehicles, i, activeBlockers(this.game, this.state, i));
      const d = Math.max(distance, 0.05) * this.layout.lot.scale, at = this.sim.time;
      this.bumps.push({ car: i, other, distance: d, at, hitAt: at + 0.09 + d / 11, hit: false });
      return 'blocked';
    }
    const stops = this.sim.freeStops();
    if (!stops.length) { this.flash.set(i, this.sim.time); return 'full'; }
    this.state = send(this.game, this.state, i);
    this.taps.push(i);
    const stop = stops.reduce((a, b) => (Math.abs(b - (this.level.stops - 1) / 2) < Math.abs(a - (this.level.stops - 1) / 2) ? b : a));
    this.addDrive(this.sim.send(i, stop));
    this.flash.delete(i);
    this.fleet.paint(i, 0);
    return 'sent';
  }

  private trackIn(vehicle: number, stop: number) {
    return new Track(driveIn(this.layout, this.position(vehicle), this.level.vehicles[vehicle].dir, stop));
  }

  private addDrive(bus: Bus) {
    this.drives.set(bus.vehicle, { bus, into: this.trackIn(bus.vehicle, bus.stop), out: new Track(driveOut(this.layout, bus.stop)), puffAt: 0, cheered: false });
  }

  private home(i: number, ahead = 0, side = 0) {
    const p = this.position(i), a = angleOf(this.level.vehicles[i].dir);
    this.fleet.place(i, p.x + Math.cos(a) * ahead - Math.sin(a) * side, p.y + Math.sin(a) * ahead + Math.cos(a) * side, a, this.layout.lot.scale);
  }

  update(dt: number) {
    for (const e of this.sim.step(dt)) {
      if (e.type === 'join') this.lag[e.road] += 1;
      else this.runners.push({ from: this.slotPose(e.slot), bus: e.bus, color: e.color, at: this.sim.time });
    }
    for (const d of this.drives.values()) this.moveBus(d);
    this.moveBumps();
    this.moveFlash();
    this.moveCrowd(dt);
    this.effects.update(dt);
  }

  private slotPose(slot: number): Pose { return figurePoint(this.layout.figure, this.layout.center, this.sim.position(slot)); }

  private moveBus(d: Drive) {
    const t = this.sim.time, { bus } = d, i = bus.vehicle, v = this.level.vehicles[i], { scale } = this.layout.lot;
    const trail = (p: Pose) => {
      if (t < d.puffAt) return;
      d.puffAt = t + 0.035;
      this.effects.puff(p.x - Math.cos(p.angle) * 0.8, p.y - Math.sin(p.angle) * 0.8);
    };
    if (t >= bus.leaveAt) {
      if (!d.cheered) { d.cheered = true; const s = this.layout.stops[bus.stop]; this.effects.cheer(s.x, s.y); }
      const way = 7 * (t - bus.leaveAt) ** 1.7 + 0.01;
      if (way > d.out.length - 0.5) { this.fleet.hide(i); this.drives.delete(i); return; }
      const p = d.out.pose(way);
      this.fleet.place(i, p.x, p.y, p.angle, STOP_SCALE);
      trail(p);
    } else if (t < bus.arriveAt) {
      const f = Math.max(0, (t - bus.sentAt) / (bus.arriveAt - bus.sentAt));
      // Разгон в начале и торможение в конце
      const p = d.into.pose((f + 0.1 * Math.sin(2 * Math.PI * (f - 0.5))) * d.into.length);
      if (f < 0.02) p.angle = angleOf(v.dir);
      this.fleet.place(i, p.x, p.y, p.angle, scale + (STOP_SCALE - scale) * f);
      if (f < 0.93) trail(p);
    } else {
      const s = this.layout.stops[bus.stop], b = t - bus.lastBoard - RUN * 0.9;
      this.fleet.place(i, s.x, s.y, -Math.PI / 2, STOP_SCALE, b > 0 && b < 0.18 ? 1 + 0.1 * Math.sin((b / 0.18) * Math.PI) : 1);
    }
  }

  /** Столкновение: разгон до касания, искры, помеха вздрагивает, машина откатывается назад */
  private moveBumps() {
    const t = this.sim.time;
    this.bumps = this.bumps.filter((b) => {
      const v = this.level.vehicles[b.car], a = angleOf(v.dir), after = t - b.hitAt, w = this.level.vehicles[b.other];
      if (after < 0) { this.home(b.car, b.distance * ((t - b.at) / (b.hitAt - b.at)) ** 1.6); return true; }
      if (!b.hit) {
        b.hit = true;
        const p = this.position(b.car), nose = b.distance + (LENGTH[v.kind] / 2) * this.layout.lot.scale;
        this.effects.crash(p.x + Math.cos(a) * nose, p.y + Math.sin(a) * nose, a);
      }
      const back = Math.min(1, Math.max(0, (after - 0.07) / (0.3 + b.distance * 0.06)));
      this.home(b.car, b.distance * (1 - back) ** 2 * (1 + 2 * back), Math.sin(after * 55) * 0.05 * Math.max(0, 1 - after / 0.25));
      const shake = Math.max(0, 1 - after / 0.4) * 0.11 * Math.sin(after * 32);
      if (this.state.inLot[b.other]) {
        const d = a - angleOf(w.dir);
        this.home(b.other, Math.cos(d) * shake, Math.sin(d) * shake);
        this.fleet.paint(b.other, Math.max(0, 1 - after / 0.4) * 0.6);
      }
      if (back < 1 || after < 0.4) return true;
      this.home(b.car);
      if (this.state.inLot[b.other]) { this.home(b.other); this.fleet.paint(b.other, 0); }
      return false;
    });
  }

  private moveFlash() {
    for (const [i, at] of this.flash) {
      const f = (this.sim.time - at) / 0.35;
      if (this.state.inLot[i]) this.home(i, 0, f < 1 ? Math.sin(f * Math.PI * 4) * 0.06 : 0);
      if (f >= 1) this.flash.delete(i);
    }
  }

  private moveCrowd(dt: number) {
    const { crowd, sim, layout, level } = this, t = sim.time, n = level.roads;
    crowd.begin();
    const row = (p: Pose, color: number, id: number) => {
      const nx = -Math.sin(p.angle), nz = Math.cos(p.angle);
      for (let j = 0; j < ABREAST; j++) {
        const o = (j - (ABREAST - 1) / 2) * SHOULDER;
        crowd.add(p.x + nx * o, Math.abs(Math.sin(t * 8 + id * 0.9 + j * 0.4)) * 0.05, p.y + nz * o, 1, color);
      }
    };
    sim.slots.forEach((slot, i) => {
      if (!slot) return;
      const p = this.slotPose(i), f = (t - slot.since) / JOIN;
      if (f < 1) {
        const q = layout.roads[slot.row % n][0];
        p.x = q.x + (p.x - q.x) * f; p.y = q.y + (p.y - q.y) * f;
        p.angle = q.angle + Math.atan2(Math.sin(p.angle - q.angle), Math.cos(p.angle - q.angle)) * f;
      }
      row(p, slot.color, slot.row);
    });
    layout.roads.forEach((road, r) => {
      this.lag[r] = Math.max(0, this.lag[r] - dt * Math.max(3.5, this.lag[r] * 4));
      const first = sim.next + ((r - (sim.next % n) + n) % n);
      for (let k = 0; k < road.length - 1; k++) {
        const id = first + k * n;
        if (id >= level.rows.length) break;
        const at = Math.min(road.length - 1.001, k + this.lag[r]), i = Math.floor(at), f = at - i, a = road[i], b = road[i + 1];
        row({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: a.angle }, level.rows[id], id);
      }
    });
    this.runners = this.runners.filter((r) => t < r.at + RUN + STAGGER * ABREAST);
    for (const r of this.runners) {
      const to = layout.stops[r.bus.stop], nx = -Math.sin(r.from.angle), nz = Math.cos(r.from.angle);
      for (let j = 0; j < ABREAST; j++) {
        const f = (t - r.at - j * STAGGER) / RUN, o = (j - (ABREAST - 1) / 2) * SHOULDER;
        if (f >= 1) continue;
        const k = Math.max(0, f), x = r.from.x + nx * o, z = r.from.y + nz * o, tz = to.y - 0.7;
        // Сначала выходят через проход вниз, затем бегут к своей машине
        const side = k * k * (3 - 2 * k);
        crowd.add(x + (to.x - x) * side, Math.abs(Math.sin(k * 14)) * 0.08 + Math.max(0, k - 0.75) * 2.2, z + (tz - z) * k, 1 - 0.5 * Math.max(0, k - 0.7) / 0.3, r.color);
      }
    }
    crowd.end();
  }

  /** Сколько людей ещё нужно каждой машине на остановке */
  labels(): Label[] {
    return this.sim.buses.filter((b) => this.sim.time >= b.arriveAt && this.sim.time < b.leaveAt).map((b) => ({
      key: `s${b.stop}`, text: String(b.left * ABREAST), x: this.layout.stops[b.stop].x, z: this.layout.stops[b.stop].y + 1.42,
    }));
  }

  dispose() {
    this.ground.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      material.map?.dispose(); material.dispose(); geometry.dispose();
    });
    this.fleet.dispose(); this.crowd.dispose(); this.effects.dispose();
  }
}


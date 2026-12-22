import * as THREE from 'three';
import { angleOf, collision } from '../core/geometry';
import { activeBlockers, boarded, canLeave, createGame, send, start, status, type Game, type State } from '../core/rules';
import { RUN, Sim, type Bus } from '../core/sim';
import { ABREAST, LENGTH, ROWS, WIDTH, type Level } from '../core/types';
import { Effects } from './effects';
import { paintGround } from './ground';
import { driveIn, driveOut, figurePoint, layoutOf, Track, type Layout, type Pose } from './layout';
import { COLORS, Fleet } from './models';
import { Crowd } from './people';
import { Scenery } from './scenery';
import type { SoundName } from './sound';
import { themeOf } from './theme';

/** До остановки не дольше секунды, даже из дальнего ряда */
const SPEED = 24, LONGEST = 1, SHORTEST = 0.6, SHOULDER = 0.35, JOIN = 0.45, STAGGER = 0.07;

interface Drive { bus: Bus; into: Track; out: Track; puffAt: number; stopped: boolean; cheered: boolean }
interface Bump { car: number; other: number; distance: number; at: number; hitAt: number; hit: boolean }
interface Runner { from: Pose; bus: Bus; color: number; at: number; seated: number }

export type TapResult = 'sent' | 'blocked' | 'full' | 'none';
/** Число под машиной: скольких людей ей ещё не хватает */
export interface Label { key: string; missing: number; color: number; x: number; z: number }
const ease = (t: number) => t * t * (3 - 2 * t);
/** Трогается с места без рывка, тормозит дольше, чем разгоняется */
const glide = (t: number) => ease(1 - (1 - t) ** 1.35);

/** Показывает живую партию: толпу, машины и эффекты. Исход считают правила и Sim. */
export class Board {
  readonly scene = new THREE.Group();
  readonly game: Game;
  readonly layout: Layout;
  readonly sim: Sim;
  state: State;
  /** Сообщает, что пора прозвучать. По умолчанию тихо. */
  onSound: (name: SoundName, value?: number) => void = () => {};
  private drives = new Map<number, Drive>();
  private bumps: Bump[] = [];
  private runners: Runner[] = [];
  private flash = new Map<number, number>();
  /** На сколько рядов каждая очередь ещё не подтянулась */
  private lag: number[];
  /** 1, пока очередь подтягивается, 0, когда стоит */
  private stride: number[];
  private walk = 0;
  /** Выше этой линии экран закончился, людей там можно не рисовать */
  horizon = -Infinity;
  private fleet: Fleet;
  private crowd = new Crowd(700);
  private effects = new Effects();
  private ground: THREE.Mesh;
  private scenery: Scenery;
  /** Цветные площадки под машинами: видно, какой цвет сейчас забирают */
  private pads: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];

  constructor(readonly level: Level, readonly taps: number[] = []) {
    this.game = createGame(level);
    this.state = taps.reduce((s, v) => send(this.game, s, v), start(this.game));
    this.layout = layoutOf(level);
    this.lag = Array(level.roads).fill(0);
    this.stride = Array(level.roads).fill(0);
    this.sim = new Sim(this.game, this.state, this.layout.figure, (v, stop) => Math.min(LONGEST, Math.max(SHORTEST, this.trackIn(v, stop).length / SPEED)));
    const theme = themeOf(level);
    this.scenery = new Scenery(level, this.layout, theme);
    this.ground = paintGround(level, this.layout, theme, this.scenery.paintShadows);
    this.pads = this.layout.stops.map((p) => {
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.84), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false }));
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(p.x, 0.02, p.y);
      return pad;
    });
    this.fleet = new Fleet(level.vehicles);
    this.scene.add(this.ground, this.scenery.group, ...this.pads, this.fleet.group, this.crowd.shadow, this.crowd.mesh, this.effects.mesh);
    for (const bus of this.sim.buses) this.addDrive(bus);
    level.vehicles.forEach((_, i) => { if (this.state.inLot[i]) this.home(i); else if (!this.drives.has(i)) this.fleet.hide(i); });
  }

  get status() { return status(this.game, this.state); }
  get carsLeft() { return this.state.inLot.filter(Boolean).length; }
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
      // Кузов уже, чем его место на парковке, поэтому до чужого борта ехать чуть дальше
      const side = Math.abs(Math.sin(angleOf(this.level.vehicles[i].dir) - angleOf(this.level.vehicles[other].dir)));
      const d = Math.max(distance + side * 0.12, 0.05) * this.layout.lot.scale, at = this.sim.clock;
      this.bumps.push({ car: i, other, distance: d, at, hitAt: at + 0.07 + d / 17, hit: false });
      return 'blocked';
    }
    const stops = this.sim.freeStops();
    if (!stops.length) { this.flash.set(i, this.sim.clock); this.onSound('busy'); return 'full'; }
    this.state = send(this.game, this.state, i);
    this.taps.push(i);
    const stop = stops.reduce((a, b) => (Math.abs(b - (this.level.stops - 1) / 2) < Math.abs(a - (this.level.stops - 1) / 2) ? b : a));
    this.addDrive(this.sim.send(i, stop));
    this.flash.delete(i);
    this.fleet.paint(i, 0);
    this.onSound('start', this.level.vehicles[i].kind / 4);
    return 'sent';
  }

  private trackIn(vehicle: number, stop: number) {
    return new Track(driveIn(this.layout, this.position(vehicle), this.level.vehicles[vehicle].dir, stop));
  }

  private addDrive(bus: Bus) {
    this.drives.set(bus.vehicle, { bus, into: this.trackIn(bus.vehicle, bus.stop), out: new Track(driveOut(this.layout, bus.stop)), puffAt: 0, stopped: this.sim.clock >= bus.arriveAt, cheered: false });
  }

  private home(i: number, ahead = 0, side = 0) {
    const p = this.position(i), a = angleOf(this.level.vehicles[i].dir);
    this.fleet.place(i, p.x + Math.cos(a) * ahead - Math.sin(a) * side, p.y + Math.sin(a) * ahead + Math.cos(a) * side, a, this.layout.lot.scale);
  }

  /** Все машины отправлены: осталось только дождаться, пока люди рассядутся */
  get finale() { return !this.state.inLot.some(Boolean); }

  /** `speed` ускоряет только людей: машины, столкновения и эффекты идут в обычном темпе */
  update(real: number, speed = 1) {
    const dt = real * speed;
    this.walk += real * Math.min(speed, 1.25);
    const steps = Math.ceil(dt * 30 - 1e-6);
    for (let k = 0; k < steps; k++) for (const e of this.sim.step(dt / steps, real / steps)) {
      if (e.type === 'join') this.lag[e.road] += 1;
      else this.runners.push({ from: this.slotPose(e.slot), bus: e.bus, color: e.color, at: this.sim.time, seated: 0 });
    }
    for (const d of this.drives.values()) this.moveBus(d);
    this.moveBumps();
    this.moveFlash();
    this.moveCrowd(dt);
    this.movePads(real);
    this.effects.update(real);
  }

  private slotPose(slot: number): Pose { return figurePoint(this.layout.figure, this.layout.center, this.sim.position(slot)); }

  private moveBus(d: Drive) {
    const t = this.sim.clock, { bus } = d, i = bus.vehicle, v = this.level.vehicles[i], { scale } = this.layout.lot;
    const trail = (p: Pose) => {
      if (t < d.puffAt) return;
      d.puffAt = t + 0.011;
      this.effects.puff(p.x - Math.cos(p.angle) * 0.8, p.y - Math.sin(p.angle) * 0.8);
    };
    if (t >= bus.leaveAt) {
      if (!d.cheered) { d.cheered = true; const s = this.layout.stops[bus.stop]; this.effects.cheer(s.x, s.y); this.onSound('full'); this.onSound('start', v.kind / 4); }
      // Мягкий разгон, затем ровная скорость
      const go = t - bus.leaveAt, way = 0.01 + (go < 1 ? 8.5 * go ** 2.2 : 8.5 + 18.7 * (go - 1));
      if (way > d.out.length - 0.5) { this.fleet.hide(i); this.drives.delete(i); return; }
      const p = d.out.pose(way);
      this.fleet.place(i, p.x, p.y, p.angle, scale);
      trail(p);
    } else if (t < bus.arriveAt) {
      const f = Math.max(0, (t - bus.sentAt) / (bus.arriveAt - bus.sentAt));
      // Плавный разгон и плавная остановка; на старте кузов слегка приседает
      const p = d.into.pose(glide(f) * d.into.length), go = (t - bus.sentAt) / 0.35;
      if (f < 0.02) p.angle = angleOf(v.dir);
      this.fleet.place(i, p.x, p.y, p.angle, scale, go < 1 ? 1 - 0.035 * Math.sin(go * Math.PI) : 1);
      if (f < 0.93) trail(p);
    } else {
      if (!d.stopped) { d.stopped = true; this.onSound('stop'); }
      const s = this.layout.stops[bus.stop], b = this.sim.time - bus.lastBoard - RUN * 0.9;
      // После остановки кузов мягко качается и затихает, на каждый севший ряд чуть приседает
      const rest = t - bus.arriveAt, sway = rest < 0.7 ? Math.sin(rest * 11) * 0.025 * (1 - rest / 0.7) ** 2 : 0;
      this.fleet.place(i, s.x, s.y, -Math.PI / 2, scale, 1 - sway + (b > 0 && b < 0.3 ? 0.05 * Math.sin((b / 0.3) * Math.PI) : 0));
    }
  }

  /** Столкновение: разгон до касания, искры, помеха вздрагивает, машина откатывается назад */
  private moveBumps() {
    const t = this.sim.clock;
    this.bumps = this.bumps.filter((b) => {
      const v = this.level.vehicles[b.car], a = angleOf(v.dir), after = t - b.hitAt, w = this.level.vehicles[b.other];
      if (after < 0) { this.home(b.car, b.distance * ((t - b.at) / (b.hitAt - b.at)) ** 1.6); return true; }
      if (!b.hit) {
        b.hit = true;
        this.onSound('bump');
        const p = this.position(b.car), nose = b.distance + (LENGTH[v.kind] / 2) * this.layout.lot.scale;
        this.effects.crash(p.x + Math.cos(a) * nose, p.y + Math.sin(a) * nose, a);
      }
      const back = Math.min(1, Math.max(0, (after - 0.03) / (0.24 + b.distance * 0.04)));
      this.home(b.car, b.distance * (1 - back) ** 2 * (1 + 2 * back), Math.sin(after * 40) * 0.02 * Math.max(0, 1 - after / 0.16));
      const shake = Math.max(0, 1 - after / 0.25) * 0.07 * Math.sin(after * 26);
      if (this.state.inLot[b.other]) {
        const d = a - angleOf(w.dir);
        this.home(b.other, Math.cos(d) * shake, Math.sin(d) * shake);
        this.fleet.paint(b.other, Math.max(0, 1 - after / 0.25) * 0.35);
      }
      if (back < 1 || after < 0.25) return true;
      this.home(b.car);
      if (this.state.inLot[b.other]) { this.home(b.other); this.fleet.paint(b.other, 0); }
      return false;
    });
  }

  private moveFlash() {
    for (const [i, at] of this.flash) {
      const f = (this.sim.clock - at) / 0.3;
      if (this.state.inLot[i]) this.home(i, 0, f < 1 ? Math.sin(f * Math.PI * 4) * 0.06 : 0);
      if (f >= 1) this.flash.delete(i);
    }
  }

  private moveCrowd(dt: number) {
    const { crowd, sim, layout, level } = this, t = sim.time, n = level.roads, walk = this.walk;
    crowd.begin();
    const row = (p: Pose, color: number, id: number, stride: number) => {
      if (p.y < this.horizon) return;
      const nx = -Math.sin(p.angle), nz = Math.cos(p.angle);
      for (let j = 0; j < ABREAST; j++) {
        const o = (j - (ABREAST - 1) / 2) * SHOULDER;
        crowd.add(p.x + nx * o, p.y + nz * o, 0, p.angle, walk * 8 + id * 0.8 + j * 0.35, stride, walk * 2.6 + id * 1.7 + j * 2.1, 1, color);
      }
    };
    sim.slots.forEach((slot, i) => {
      if (!slot) return;
      const p = this.slotPose(i), f = ease(Math.min(1, (t - slot.since) / JOIN));
      if (f < 1) {
        const q = layout.roads[slot.row % n][0];
        p.x = q.x + (p.x - q.x) * f; p.y = q.y + (p.y - q.y) * f;
        p.angle = q.angle + Math.atan2(Math.sin(p.angle - q.angle), Math.cos(p.angle - q.angle)) * f;
      }
      row(p, slot.color, slot.row, 1);
    });
    layout.roads.forEach((road, r) => {
      this.lag[r] = Math.max(0, this.lag[r] - dt * Math.max(1.6, this.lag[r] * 3));
      this.stride[r] += ((this.lag[r] > 0.02 ? 1 : 0) - this.stride[r]) * Math.min(1, dt * 9);
      const first = sim.next[r];
      for (let k = 0; k < road.length - 1; k++) {
        const id = first + k * n;
        if (id >= level.rows.length) break;
        const at = Math.min(road.length - 1.001, k + this.lag[r]), i = Math.floor(at), f = at - i, a = road[i], b = road[i + 1];
        row({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: a.angle }, level.rows[id], id, this.stride[r]);
      }
    });
    for (const r of this.runners) {
      while (r.seated < ABREAST && t >= r.at + RUN + STAGGER * r.seated) {
        r.seated++;
        this.onSound('pop', 1 - this.missing(r.bus) / (ROWS[level.vehicles[r.bus.vehicle].kind] * ABREAST));
      }
    }
    this.runners = this.runners.filter((r) => r.seated < ABREAST);
    for (const r of this.runners) {
      const to = layout.stops[r.bus.stop], nx = -Math.sin(r.from.angle), nz = Math.cos(r.from.angle);
      for (let j = 0; j < ABREAST; j++) {
        const f = (t - r.at - j * STAGGER) / RUN, o = (j - (ABREAST - 1) / 2) * SHOULDER;
        if (f >= 1) continue;
        const k = Math.max(0, f), x = r.from.x + nx * o, z = r.from.y + nz * o, tz = to.y - 0.9;
        // Сначала выходят по зебре вниз, затем сворачивают к своей машине
        const side = ease(k), turn = Math.atan2(tz - z, (to.x - x) * 6 * k * (1 - k));
        crowd.add(x + (to.x - x) * side, z + (tz - z) * k, Math.sin(Math.min(1, k * 1.15) * Math.PI) * 0.1 + Math.max(0, k - 0.75) * 1.6, turn, walk * 13 + j, 1, 0, 1 - 0.5 * ease(Math.max(0, k - 0.7) / 0.3), r.color);
      }
    }
    crowd.end();
  }

  /** Сколько людей ещё не село, считая тех, кто уже бежит */
  private missing(bus: Bus) {
    return this.runners.reduce((n, r) => (r.bus === bus ? n + ABREAST - r.seated : n), bus.left * ABREAST);
  }

  labels(): Label[] {
    return this.sim.buses.filter((b) => this.sim.clock >= b.arriveAt && this.sim.clock < b.leaveAt).map((b) => ({
      key: `s${b.stop}`, missing: this.missing(b), color: b.color, x: this.layout.stops[b.stop].x, z: this.layout.stops[b.stop].y + 1.84,
    })).filter((l) => l.missing > 0);
  }

  private movePads(dt: number) {
    this.pads.forEach((pad, i) => {
      const bus = this.sim.buses.find((b) => b.stop === i && this.sim.clock < b.leaveAt), m = pad.material;
      if (bus) m.color.set(COLORS[bus.color]);
      m.opacity += ((bus ? 0.6 : 0) - m.opacity) * Math.min(1, dt * 7);
    });
  }

  dispose() {
    this.ground.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      material.map?.dispose(); material.dispose(); geometry.dispose();
    });
    this.fleet.dispose(); this.crowd.dispose(); this.effects.dispose(); this.scenery.dispose();
    for (const pad of this.pads) { pad.geometry.dispose(); pad.material.dispose(); }
  }
}


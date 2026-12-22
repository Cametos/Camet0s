import * as THREE from 'three';
import { angleOf } from '../core/geometry';
import { activeBlockers, createGame, send, start, status, type Game, type GameEvent, type State } from '../core/rules';
import { LENGTH, SEATS, WIDTH, type Level } from '../core/types';
import { driveIn, driveOut, layoutOf, QUEUE_STEP, roadPoint, STOP_SCALE, STOP_Z, Track, type Layout } from './layout';
import { paintGround } from './ground';
import { buildVehicle, Crowd } from './models';

const SPEED = 15, LAP = 16, BOARD_GAP = 0.065, HOP = 0.34, ENTER = 0.4;

interface Person { color: number; road: number; index: number; slot: number; enterAt: number; readyAt: number; boardAt: number; stop: number; qz: number }
interface Car {
  group: THREE.Group; paint: THREE.MeshLambertMaterial; home: { x: number; y: number };
  into?: Track; startAt: number; arriveAt: number; stop: number; clock: number; boarded: number[];
  out?: Track; leaveAt: number; bumpAt: number; flashAt: number;
}

export type TapResult = 'sent' | 'blocked' | 'full' | 'none';

/** Показывает партию. Правила уже посчитали итог хода, здесь только расписание движений. */
export class Board {
  readonly scene = new THREE.Group();
  readonly game: Game;
  readonly layout: Layout;
  state: State;
  /** Когда закончатся все начатые движения */
  busyUntil = 0;
  private now = 0;
  private cars: Car[];
  private people: Person[][];
  private freeAt: number[];
  private crowd: Crowd;
  private ground: THREE.Mesh;

  constructor(readonly level: Level) {
    this.game = createGame(level);
    this.state = start(this.game);
    this.layout = layoutOf(level);
    this.freeAt = this.layout.stops.map(() => 0);
    this.ground = paintGround(level, this.layout);
    this.crowd = new Crowd(level.roads.reduce((n, r) => n + r.people.length, 0));
    this.scene.add(this.ground, this.crowd.group);
    const { lot } = this.layout;
    this.cars = level.vehicles.map((v) => {
      const { group, paint } = buildVehicle(v.kind, v.color);
      const home = { x: lot.x + v.x * lot.scale, y: lot.z + v.y * lot.scale };
      group.position.set(home.x, 0, home.y);
      group.rotation.y = -angleOf(v.dir);
      group.scale.setScalar(lot.scale);
      this.scene.add(group);
      return { group, paint, home, startAt: Infinity, arriveAt: Infinity, stop: -1, clock: 0, boarded: [], leaveAt: Infinity, bumpAt: -9, flashAt: -9 };
    });
    this.people = level.roads.map((r, road) => r.people.map((color, index) => ({
      color, road, index, slot: index, stop: -1, boardAt: Infinity, qz: NaN,
      enterAt: index < r.capacity ? -1 : Infinity, readyAt: index < r.capacity ? 0 : Infinity,
    })));
  }

  get status() { return status(this.game, this.state); }
  get carsLeft() { return this.state.inLot.filter(Boolean).length; }
  get settled() { return this.now >= this.busyUntil; }

  tap(x: number, z: number): TapResult {
    const { lot } = this.layout;
    let best = -1, near = 0.4;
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
    const v = this.level.vehicles[i], car = this.cars[i];
    const blockers = activeBlockers(this.game, this.state, i);
    if (blockers.length) {
      const a = angleOf(v.dir);
      const ahead = (j: number) => (this.level.vehicles[j].x - v.x) * Math.cos(a) + (this.level.vehicles[j].y - v.y) * Math.sin(a);
      const first = blockers.reduce((p, q) => (ahead(q) < ahead(p) ? q : p));
      car.bumpAt = this.now;
      this.cars[first].flashAt = this.now;
      return 'blocked';
    }
    const open = this.state.stops.flatMap((p, k) => (p ? [] : [k]));
    if (!open.length) { car.bumpAt = this.now; return 'full'; }
    const stop = open.reduce((p, q) => (this.freeAt[q] < this.freeAt[p] ? q : p));
    const events: GameEvent[] = [];
    this.state = send(this.game, this.state, i, stop, events);
    this.schedule(events);
    return 'sent';
  }

  private schedule(events: GameEvent[]) {
    let freed = { slot: 0, at: 0 };
    for (const e of events) {
      if (e.type === 'park') {
        const car = this.cars[e.vehicle];
        car.into = new Track(driveIn(this.layout, car.home, this.level.vehicles[e.vehicle].dir, e.stop));
        const time = car.into.length / SPEED + 0.15;
        car.startAt = Math.max(this.now, this.freeAt[e.stop] - time * 0.7);
        car.arriveAt = car.clock = car.startAt + time;
        car.stop = e.stop;
        this.busyUntil = Math.max(this.busyUntil, car.arriveAt);
      } else if (e.type === 'board') {
        const car = this.cars[e.vehicle];
        const p = this.people[e.road]
          .filter((q) => q.color === e.color && q.boardAt === Infinity && q.enterAt < Infinity)
          .reduce((a, b) => (b.readyAt < a.readyAt ? b : a));
        p.boardAt = Math.max(car.clock, p.readyAt);
        p.stop = car.stop;
        car.clock = p.boardAt + BOARD_GAP;
        car.boarded.push(p.boardAt + HOP);
        freed = { slot: p.slot, at: p.boardAt };
        this.busyUntil = Math.max(this.busyUntil, p.boardAt + HOP);
      } else if (e.type === 'enter') {
        const p = this.people[e.road][e.person];
        p.slot = freed.slot;
        p.enterAt = freed.at;
        p.readyAt = freed.at + ENTER;
      } else {
        const car = this.cars[e.vehicle];
        car.leaveAt = Math.max(...car.boarded) + 0.12;
        car.out = new Track(driveOut(this.layout, e.stop));
        this.freeAt[e.stop] = car.leaveAt + 0.3;
        this.busyUntil = Math.max(this.busyUntil, car.leaveAt + 0.5);
      }
    }
  }

  update(dt: number) {
    this.now += dt;
    this.cars.forEach((car, i) => this.moveCar(car, i));
    this.crowd.begin();
    this.people.forEach((line, r) => this.moveLine(line, r, dt));
    this.crowd.end();
  }

  private moveCar(car: Car, i: number) {
    const { group } = car, t = this.now, v = this.level.vehicles[i], { scale } = this.layout.lot;
    if (car.out && t >= car.leaveAt) {
      const d = 9 * (t - car.leaveAt) ** 1.6 + 0.01;
      group.visible = d < car.out.length - 0.5;
      if (group.visible) this.place(group, car.out.pose(d), STOP_SCALE);
    } else if (car.into && t >= car.startAt) {
      const f = Math.min(1, (t - car.startAt) / (car.arriveAt - car.startAt));
      const ease = f < 0.5 ? f * (1 + f * 0.6) : 1 - (1 - f) * (1 + (1 - f) * 0.6) ;
      const pose = car.into.pose(ease * car.into.length);
      if (f < 0.02) pose.angle = angleOf(v.dir);
      if (f === 1) { pose.x = this.layout.stops[car.stop].x; pose.y = STOP_Z; pose.angle = -Math.PI / 2; }
      this.place(group, pose, scale + (STOP_SCALE - scale) * f);
      const last = car.boarded.filter((b) => b <= t).pop();
      if (last !== undefined && t - last < 0.12) group.scale.y = STOP_SCALE * (1 + 0.1 * Math.sin(((t - last) / 0.12) * Math.PI));
    } else {
      const b = t - car.bumpAt, a = angleOf(v.dir);
      const push = b < 0.3 ? Math.sin((b / 0.3) * Math.PI) * 0.16 : 0;
      group.position.set(car.home.x + Math.cos(a) * push, 0, car.home.y + Math.sin(a) * push);
    }
    const f = t - car.flashAt;
    car.paint.emissive.setScalar(f < 0.7 ? 0.45 * Math.abs(Math.sin((f / 0.7) * Math.PI * 2)) : 0);
  }

  private place(g: THREE.Group, p: { x: number; y: number; angle: number }, scale: number) {
    g.position.set(p.x, 0, p.y);
    g.rotation.y = -p.angle;
    g.scale.setScalar(scale);
  }

  private moveLine(line: Person[], r: number, dt: number) {
    const road = this.layout.roads[r], { capacity } = this.level.roads[r], t = this.now;
    const waiting = line.findIndex((p) => p.enterAt > t);
    for (const p of line) {
      if (t >= p.boardAt + HOP) continue;
      const step = Math.abs(Math.sin(t * 9 + p.index * 1.7)) * 0.05;
      if (p.enterAt > t) {
        const k = p.index - waiting;
        if (k >= road.queue.length) break;
        const goal = road.queue[k];
        if (Number.isNaN(p.qz)) p.qz = goal.y - (t > 0.1 ? QUEUE_STEP : 0);
        p.qz += (goal.y - p.qz) * Math.min(1, dt * 12);
        this.crowd.add(goal.x, 0, p.qz, 1, p.color, p.index);
        continue;
      }
      const on = roadPoint(road, p.slot / capacity + Math.min(t, p.boardAt) / LAP);
      if (t >= p.boardAt) {
        const f = (t - p.boardAt) / HOP, to = this.layout.stops[p.stop];
        this.crowd.add(on.x + (to.x - on.x) * f, Math.sin(f * Math.PI) * 1.1 + f * 0.3, on.y + (STOP_Z - 0.5 - on.y) * f, 1 - 0.45 * f * f, p.color, p.index);
      } else if (t < p.readyAt) {
        const f = Math.max(0, (t - p.enterAt) / (p.readyAt - p.enterAt)), q = road.queue[0];
        this.crowd.add(q.x + (on.x - q.x) * f, step, q.y + (on.y - q.y) * f, 1, p.color, p.index);
      } else this.crowd.add(on.x, step, on.y, 1, p.color, p.index);
    }
  }

  /** Подписи поверх сцены: сколько мест осталось в машинах и сколько людей ждёт за краем очереди */
  labels(): { key: string; kind: 'seats' | 'queue'; text: string; x: number; z: number }[] {
    const t = this.now, out: ReturnType<Board['labels']> = [];
    this.cars.forEach((car, i) => {
      if (t < car.arriveAt || t >= car.leaveAt) return;
      const left = SEATS[this.level.vehicles[i].kind] - car.boarded.filter((b) => b <= t).length;
      out.push({ key: `s${car.stop}`, kind: 'seats', text: String(left), x: this.layout.stops[car.stop].x, z: STOP_Z + 1.12 });
    });
    this.people.forEach((line, r) => {
      const { queue } = this.layout.roads[r], hidden = line.filter((p) => p.enterAt > t).length - queue.length;
      if (hidden > 0) out.push({ key: `q${r}`, kind: 'queue', text: `+${hidden}`, x: queue[0].x, z: queue[queue.length - 1].y - 0.95 });
    });
    return out;
  }

  dispose() {
    for (const car of this.cars) car.paint.dispose();
    this.ground.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      material.map?.dispose(); material.dispose(); geometry.dispose();
    });
    this.crowd.dispose();
  }
}

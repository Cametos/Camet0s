import * as THREE from 'three';
import type { Outfit } from '../pass';
import { angleOf, collision } from '../core/geometry';
import { apply, harmless, pulled, repaint, replay, canLift, type Position, type Step } from '../core/bonus';
import { activeBlockers, boarded, canLeave, status, type Game, type State } from '../core/rules';
import { RUN, Sim, type Bus } from '../core/sim';
import { ABREAST, LENGTH, ROWS, WIDTH, type Level } from '../core/types';
import { RoofNumber } from './digits';
import { Effects } from './effects';
import { openedStop, paintGround } from './ground';
import { alongStop, driveIn, driveOut, figurePoint, layoutOf, STOP_ANGLE, TILT, Track, type Layout, type Pose } from './layout';
import { COLORS, Fleet, HEIGHT as HEIGHTS, ROOF } from './models';
import { Crowd } from './people';
import { Scenery } from './scenery';
import { Barrier, Gull, Roller } from './stunts';
import type { SoundName } from './sound';
import { themeOf } from './theme';

/** До остановки не дольше секунды, даже из дальнего ряда */
const SPEED = 24, LONGEST = 1, SHORTEST = 0.6, SHOULDER = 0.56, JOIN = 0.6, STAGGER = 0.07;

interface Drive { bus: Bus; into: Track; out: Track; puffAt: number; stopped: boolean; cheered: boolean }
interface Bump { car: number; other: number; distance: number; at: number; hitAt: number; hit: boolean }
/** `run`: сколько секунд ряд бежит до машины. `path`: обход фигуры стороной, если ряд бежит прямо из очереди. */
interface Runner { from: Pose; bus: Bus; color: number; at: number; seated: number; run: number; path?: Track }
/** Чайка несёт машину: подлёт, подъём, перенос, спуск. Секунды от начала. */
const GRAB = 0.95, DROP = 2.75, AWAY = 1.1;
/** Валик прокатывается по парковке за это время */
const ROLL = 1.5;

export type TapResult = 'sent' | 'blocked' | 'full' | 'none';
const ease = (t: number) => t * t * (3 - 2 * t);
/** Трогается с места без рывка, тормозит дольше, чем разгоняется */
const glide = (t: number) => ease(1 - (1 - t) ** 1.35);

/** Показывает живую партию: толпу, машины и эффекты. Исход считают правила и Sim. */
export class Board {
  readonly scene = new THREE.Group();
  game: Game;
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
  /** Шлагбаумы показывают, какая очередь сейчас заходит */
  private barriers: Barrier[] = [];
  private effects = new Effects();
  private ground: THREE.Mesh;
  private scenery: Scenery;
  /** Цветные площадки под машинами: видно, какой цвет сейчас забирают */
  private pads: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];

  /** Числа на крышах: скольких людей машине ещё не хватает */
  private numbers: RoofNumber[];

  private gull: { model: Gull; car: number; at: number } | null = null;
  private roller: { model: Roller; colors: number[]; at: number; done: Set<number> } | null = null;
  private newStop: ReturnType<typeof openedStop> | null = null;
  private stopAt = -9;
  /** Когда очередь перестроилась: люди в ней подпрыгивают на новые места */
  private mixedAt = -9;
  private hinted = -1;

  constructor(readonly origin: Level, readonly taps: Step[] = []) {
    const last = replay(origin, taps).at(-1)!, { level } = last.game;
    this.game = last.game;
    this.state = last.state;
    this.layout = layoutOf(level);
    this.lag = Array(level.roads).fill(0);
    this.stride = Array(level.roads).fill(0);
    this.sim = new Sim(this.game, this.state, this.layout.figure, (v, stop) => stop === this.sim.liftStop ? DROP : Math.min(LONGEST, Math.max(SHORTEST, this.trackIn(v, stop).length / SPEED)));
    const theme = themeOf(level);
    this.scenery = new Scenery(level, this.layout, theme);
    this.ground = paintGround(level, this.layout, theme, this.scenery.paintShadows);
    this.pads = this.layout.stops.map((p) => {
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.84), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false }));
      pad.rotation.set(-Math.PI / 2, 0, TILT);
      pad.position.set(p.x, 0.02, p.y);
      return pad;
    });
    this.numbers = this.pads.map(() => new RoofNumber());
    for (const n of this.numbers) this.scene.add(n.mesh);
    this.fleet = new Fleet(level.vehicles);
    this.scene.add(this.ground, this.scenery.group, ...this.pads, this.fleet.group, this.crowd.shadow, this.crowd.mesh, this.effects.mesh);
    if (level.roads > 1) this.barriers = this.layout.roads.map((road) => new Barrier(road[0]));
    for (const b of this.barriers) this.scene.add(b.group);
    if (this.state.extra) this.showStop();
    for (const bus of this.sim.buses) this.addDrive(bus);
    level.vehicles.forEach((_, i) => { if (this.state.inLot[i]) this.home(i); else if (!this.drives.has(i)) this.fleet.hide(i); });
  }

  /** Уровень с учётом бонусов: они меняют очередь и цвета машин */
  get level() { return this.game.level; }
  get at(): Position { return { game: this.game, state: this.state }; }
  /** Номера рядов, которые ещё стоят на каждой дороге */
  private queues(): number[][] {
    const { road, level } = this.game, out: number[][] = Array.from({ length: level.roads }, () => []);
    for (let i = this.sim.entered; i < road.length; i++) out[road[i]].push(i);
    return out;
  }

  /** Идёт показ бонуса, нажатия подождут */
  get busy() { return !!this.roller; }
  /** Все, кто мог, вошли и сели, машины доехали: можно перестраивать очередь */
  get calm() {
    return this.settled && !this.busy && !this.gull && this.sim.buses.every((b) => b.arriveAt <= this.sim.clock) && this.sim.entered >= this.state.entered;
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

  wear(kind?: Outfit) { this.crowd.wear(kind); }

  /** Закрытая остановка под пальцем */
  spotAt(x: number, z: number): 'stop' | null {
    const n = this.level.stops, near = (i: number) => {
      const p = this.layout.stops[i], dz = z - p.y;
      return Math.abs(x - p.x - dz * Math.tan(TILT)) < 0.95 && Math.abs(dz) < 1.7;
    };
    return near(n + 1) && !this.state.extra ? 'stop' : null;
  }

  tap(x: number, z: number): TapResult {
    const i = this.carAt(x, z);
    return i < 0 ? 'none' : this.sendCar(i);
  }

  /** Машина на парковке под пальцем или -1 */
  carAt(x: number, z: number): number {
    const { lot } = this.layout;
    let best = -1, near = 0.55;
    this.level.vehicles.forEach((v, i) => {
      if (!this.state.inLot[i]) return;
      const dx = (x - lot.x) / lot.scale - v.x, dy = (z - lot.z) / lot.scale - v.y;
      const c = Math.cos(angleOf(v.dir)), s = Math.sin(angleOf(v.dir));
      const d = Math.max(Math.abs(dx * c + dy * s) - LENGTH[v.kind] / 2, Math.abs(dy * c - dx * s) - WIDTH / 2);
      if (d < near) { near = d; best = i; }
    });
    return best;
  }

  // Бонусы. 'useless': он ничего не даст, 'harmful': после него уровень уже не пройти.
  useStop(): boolean {
    if (this.state.extra) return false;
    this.commit({ bonus: 'stop' });
    this.sim.extra = 1;
    this.stopAt = this.sim.clock;
    this.showStop();
    this.onSound('magic');
    const s = this.layout.stops[this.level.stops + 1];
    this.effects.cheer(s.x, s.y);
    return true;
  }

  useGull(car: number): 'ok' | 'harmful' | 'taken' {
    const { liftStop } = this.sim;
    if (this.gull || !canLift(this.at, car) || !this.sim.isFree(liftStop)) return 'taken';
    if (!harmless(apply(this.at, { bonus: 'gull', car }))) return 'harmful';
    this.commit({ bonus: 'gull', car });
    this.bumps = this.bumps.filter((b) => b.car !== car);
    this.flash.delete(car);
    this.unhint();
    this.addDrive(this.sim.send(car, liftStop));
    this.gull = { model: new Gull(), car, at: this.sim.clock };
    this.scene.add(this.gull.model.group);
    this.onSound('gull');
    return 'ok';
  }

  /** Вызывать, когда `calm` */
  useSort(): 'ok' | 'harmful' | 'useless' {
    const taken = pulled(this.at), queue = this.queues();
    if (!taken.length) return 'useless';
    if (!harmless(apply(this.at, { bonus: 'sort' }))) return 'harmful';
    const t = this.sim.time;
    taken.forEach(({ row, vehicle }, k) => {
      const bus = this.sim.buses.find((b) => b.vehicle === vehicle)!, road = this.layout.roads[this.game.road[row]];
      const from = road[Math.min(road.length - 1, queue[this.game.road[row]].indexOf(row))], to = this.layout.stops[bus.stop];
      const side = Math.sign(Math.abs(from.x) > 1 ? from.x : to.x) || 1, { center } = this.layout;
      const path = new Track([from, { x: side * 5.9, y: Math.max(from.y, center.y - 2.2) }, { x: side * 5.9, y: center.y + 1.6 }, { x: side * 4.2, y: this.layout.outZ - 0.4 }, alongStop(to, 0.9)]);
      const at = t + k * 0.12, run = RUN + path.length * 0.09;
      this.runners.push({ from, bus, color: bus.color, at, seated: 0, run, path });
      bus.left = 0;
      bus.lastBoard = at + run - RUN;
      bus.fullAt = Math.max(bus.fullAt === Infinity ? 0 : bus.fullAt, at + run + 0.35);
    });
    this.commit({ bonus: 'sort' });
    this.sim.requeue(this.game, this.state);
    this.mixedAt = this.sim.clock;
    this.onSound('magic');
    return 'ok';
  }

  usePaint(): 'ok' | 'useless' {
    const colors = repaint(this.at, Math.random);
    if (!colors) return 'useless';
    this.commit({ bonus: 'paint', colors });
    this.unhint();
    this.roller = { model: new Roller(), colors, at: this.sim.clock, done: new Set() };
    this.scene.add(this.roller.model.group);
    this.onSound('roll');
    return 'ok';
  }

  /** Подсвеченная машина мигает, пока её не отправят */
  hint(car: number) { this.unhint(); this.hinted = car; }
  get hintedCar() { return this.hinted; }
  private unhint() {
    if (this.hinted >= 0 && this.state.inLot[this.hinted]) { this.home(this.hinted); this.fleet.paint(this.hinted, 0); }
    this.hinted = -1;
  }

  private commit(step: Step) {
    const next = apply(this.at, step);
    this.game = next.game;
    this.state = next.state;
    this.taps.push(step);
    this.sim.game = next.game;
  }

  private showStop() {
    this.newStop = openedStop(this.layout.stops[this.level.stops + 1]);
    this.scene.add(this.newStop);
  }

  sendCar(i: number): TapResult {
    if (this.busy) return 'none';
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
    this.unhint();
    this.state = apply(this.at, i).state;
    this.taps.push(i);
    const place = this.layout.stops, stop = stops.reduce((a, b) => (Math.abs(place[b].x) < Math.abs(place[a].x) ? b : a));
    this.addDrive(this.sim.send(i, stop));
    this.flash.delete(i);
    this.fleet.paint(i, 0);
    this.onSound('start', this.level.vehicles[i].kind / 3);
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
      else this.runners.push({ from: this.slotPose(e.slot), bus: e.bus, color: e.color, at: this.sim.time, seated: 0, run: RUN });
    }
    for (const d of this.drives.values()) this.moveBus(d);
    this.moveBumps();
    this.moveFlash();
    this.moveStunts();
    this.moveCrowd(dt);
    this.movePads(real);
    this.moveNumbers(real);
    this.effects.update(real);
  }

  private slotPose(slot: number): Pose { return figurePoint(this.layout.figure, this.layout.center, this.sim.position(slot)); }

  /** Чайка, валик, подсказка и новая остановка */
  private moveStunts() {
    const t = this.sim.clock, { scale } = this.layout.lot;
    if (this.gull) {
      const { model, car, at } = this.gull, f = t - at, from = this.position(car), to = this.layout.stops[this.sim.liftStop];
      const over = (HEIGHTS[this.level.vehicles[car].kind] + 0.35) * scale;
      if (f < GRAB) {
        const k = 1 - (1 - f / GRAB) ** 2;
        model.pose(from.x + 9 * (1 - k), over + 7 * (1 - k), from.y - 7 * (1 - k), Math.PI - 0.6 * (1 - k), t, 0.5 + 0.5 * k);
      } else if (f < DROP) {
        const p = this.carried(car, f);
        model.pose(p.x, p.y + over, p.z, Math.atan2(to.y - from.y, to.x - from.x), t, 1);
      } else if (f < DROP + AWAY) {
        const k = ((f - DROP) / AWAY) ** 1.6;
        model.pose(to.x - 9 * k, over + 7 * k, to.y - 9 * k, -2.3, t, 0.8);
      } else { this.scene.remove(model.group); model.dispose(); this.gull = null; }
    }
    if (this.roller) {
      const { model, colors, at, done } = this.roller, f = (t - at) / ROLL, z0 = this.layout.lot.z - 7.4, z = z0 + 15.5 * f;
      model.pose(this.layout.lot.x, z);
      this.level.vehicles.forEach((_, i) => {
        if (done.has(i) || !this.state.inLot[i]) return;
        const p = this.position(i), since = (z - p.y) / 15.5 * ROLL;
        if (since < 0) return;
        if (!this.painted.has(i)) { this.painted.add(i); this.fleet.recolor(i, colors[i]); this.effects.splash(p.x, p.y, colors[i]); }
        const k = Math.min(1, since / 0.3);
        this.fleet.paint(i, (1 - k) * 0.7);
        this.fleet.place(i, p.x, p.y, angleOf(this.level.vehicles[i].dir), scale, 1 - 0.22 * Math.sin(k * Math.PI) * (1 - k * 0.4));
        if (k === 1) done.add(i);
      });
      if (f > 1.25) { this.scene.remove(model.group); model.dispose(); this.roller = null; this.painted.clear(); }
    }
    if (this.hinted >= 0 && !this.bumps.some((b) => b.car === this.hinted || b.other === this.hinted)) {
      const p = this.position(this.hinted), k = 0.5 - 0.5 * Math.cos(t * 5);
      this.fleet.paint(this.hinted, k * 0.4);
      this.fleet.place(this.hinted, p.x, p.y, angleOf(this.level.vehicles[this.hinted].dir), scale * (1 + 0.05 * k));
    }
    if (this.newStop) {
      const f = Math.min(1, (t - this.stopAt) / 0.45), k = 1 + 2.7 * (f - 1) ** 3 + 1.7 * (f - 1) ** 2;
      this.newStop.scale.setScalar(Math.max(0.01, k));
    }
  }
  private painted = new Set<number>();

  /** Где машина, пока её несёт чайка */
  private carried(car: number, f: number) {
    const from = this.position(car), to = this.layout.stops[this.sim.liftStop], k = Math.min(1, Math.max(0, (f - GRAB) / (DROP - GRAB)));
    const go = ease(Math.min(1, Math.max(0, (k - 0.12) / 0.76))), up = ease(Math.min(1, k / 0.3)) * ease(Math.min(1, (1 - k) / 0.3));
    return { x: from.x + (to.x - from.x) * go, z: from.y + (to.y - from.y) * go, y: up * 3, go, swing: Math.sin(f * 7) * 0.08 * up };
  }

  private moveBus(d: Drive) {
    const t = this.sim.clock, { bus } = d, i = bus.vehicle, v = this.level.vehicles[i], { scale } = this.layout.lot;
    const trail = (p: Pose) => {
      if (t < d.puffAt) return;
      d.puffAt = t + 0.011;
      this.effects.puff(p.x - Math.cos(p.angle) * 0.8, p.y - Math.sin(p.angle) * 0.8);
    };
    if (t >= bus.leaveAt) {
      if (!d.cheered) { d.cheered = true; const s = this.layout.stops[bus.stop]; this.effects.cheer(s.x, s.y); this.onSound('full'); this.onSound('start', v.kind / 3); }
      // Мягкий разгон, затем ровная скорость
      const go = t - bus.leaveAt, way = 0.01 + (go < 1 ? 8.5 * go ** 2.2 : 8.5 + 18.7 * (go - 1));
      if (way > d.out.length - 0.5) { this.fleet.hide(i); this.drives.delete(i); return; }
      const p = d.out.pose(way);
      this.fleet.place(i, p.x, p.y, p.angle, scale, 1, 0, Math.max(0, 1 - go / 0.6));
      trail(p);
    } else if (t < bus.arriveAt && bus.stop === this.sim.liftStop) {
      const p = this.carried(i, t - bus.sentAt), a = angleOf(v.dir), turn = Math.atan2(Math.sin(STOP_ANGLE - a), Math.cos(STOP_ANGLE - a));
      this.fleet.place(i, p.x, p.z, a + turn * p.go + p.swing, scale * (1 + p.y * 0.035), 1, p.y, ease(Math.max(0, p.go - 0.6) / 0.4));
    } else if (t < bus.arriveAt) {
      const f = Math.max(0, (t - bus.sentAt) / (bus.arriveAt - bus.sentAt));
      // Плавный разгон и плавная остановка; на старте кузов слегка приседает
      const p = d.into.pose(glide(f) * d.into.length), go = (t - bus.sentAt) / 0.35;
      if (f < 0.02) p.angle = angleOf(v.dir);
      this.fleet.place(i, p.x, p.y, p.angle, scale, go < 1 ? 1 - 0.035 * Math.sin(go * Math.PI) : 1, 0, ease(Math.max(0, f - 0.6) / 0.4));
      if (f < 0.93) trail(p);
    } else {
      if (!d.stopped) { d.stopped = true; this.onSound('stop'); }
      const s = this.layout.stops[bus.stop], b = this.sim.time - bus.lastBoard - RUN * 0.9;
      // После остановки кузов мягко качается и затихает, на каждый севший ряд чуть приседает
      const rest = t - bus.arriveAt, sway = rest < 0.7 ? Math.sin(rest * 11) * 0.025 * (1 - rest / 0.7) ** 2 : 0;
      this.fleet.place(i, s.x, s.y, STOP_ANGLE, scale, 1 - sway + (b > 0 && b < 0.3 ? 0.05 * Math.sin((b / 0.3) * Math.PI) : 0), 0, 1);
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
    const mixed = Math.min(1, (this.sim.clock - this.mixedAt) / 0.4), pop = mixed < 1 ? 0.2 + 0.8 * Math.sin((mixed * Math.PI) / 2) + 0.18 * Math.sin(mixed * Math.PI) : 1;
    const { crowd, sim, layout, level } = this, t = sim.time, walk = this.walk, queues = this.queues(), next = this.game.road[sim.entered];
    crowd.begin();
    const row = (p: Pose, color: number, id: number, stride: number, size = 1) => {
      if (p.y < this.horizon) return;
      const nx = -Math.sin(p.angle), nz = Math.cos(p.angle);
      for (let j = 0; j < ABREAST; j++) {
        const o = (j - (ABREAST - 1) / 2) * SHOULDER;
        crowd.add(p.x + nx * o, p.y + nz * o, 0, p.angle, walk * 8 + id * 0.8 + j * 0.35, stride, walk * 2.6 + id * 1.7 + j * 2.1, size, color);
      }
    };
    sim.slots.forEach((slot, i) => {
      if (!slot) return;
      const p = this.slotPose(i), f = ease(Math.min(1, (t - slot.since) / JOIN));
      if (f < 1) {
        const q = layout.roads[this.game.road[slot.row]][0];
        p.x = q.x + (p.x - q.x) * f; p.y = q.y + (p.y - q.y) * f;
        p.angle = q.angle + Math.atan2(Math.sin(p.angle - q.angle), Math.cos(p.angle - q.angle)) * f;
      }
      row(p, slot.color, slot.row, 1);
    });
    layout.roads.forEach((road, r) => {
      this.lag[r] = Math.max(0, this.lag[r] - dt * Math.max(1.6, this.lag[r] * 3));
      this.stride[r] += ((this.lag[r] > 0.02 ? 1 : 0) - this.stride[r]) * Math.min(1, dt * 9);
      this.barriers[r]?.open(r === next, dt);
      for (let k = 0; k < Math.min(road.length - 1, queues[r].length); k++) {
        const id = queues[r][k];
        const at = Math.min(road.length - 1.001, k + this.lag[r]), i = Math.floor(at), f = at - i, a = road[i], b = road[i + 1];
        row({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: a.angle }, level.rows[id], id, this.stride[r], pop);
      }
    });
    for (const r of this.runners) {
      while (r.seated < ABREAST && t >= r.at + r.run + STAGGER * r.seated) {
        r.seated++;
        this.onSound('pop', 1 - this.missing(r.bus) / (ROWS[level.vehicles[r.bus.vehicle].kind] * ABREAST));
      }
    }
    this.runners = this.runners.filter((r) => r.seated < ABREAST);
    for (const r of this.runners) {
      const to = alongStop(layout.stops[r.bus.stop], 0.9), nx = -Math.sin(r.from.angle), nz = Math.cos(r.from.angle);
      for (let j = 0; j < ABREAST; j++) {
        const f = (t - r.at - j * STAGGER) / r.run, o = (j - (ABREAST - 1) / 2) * SHOULDER;
        if (f >= 1) continue;
        const k = Math.max(0, f), x = r.from.x + nx * o, z = r.from.y + nz * o, tz = to.y;
        if (r.path) {
          const p = r.path.pose(ease(k) * r.path.length), w = o * (1 - 0.6 * Math.sin(k * Math.PI));
          crowd.add(p.x - Math.sin(p.angle) * w, p.y + Math.cos(p.angle) * w, Math.max(0, k - 0.85) * 2.2, p.angle, walk * 13 + j, 1, 0, 1 - 0.5 * ease(Math.max(0, k - 0.8) / 0.2), r.color);
          continue;
        }
        // Сначала выходят по зебре вниз, затем сворачивают к своей машине
        const side = ease(k), turn = Math.atan2(tz - z, (to.x - x) * 6 * k * (1 - k));
        crowd.add(x + (to.x - x) * side, z + (tz - z) * k, Math.sin(Math.min(1, k * 1.15) * Math.PI) * 0.1 + Math.max(0, k - 0.75) * 1.4, turn, walk * 13 + j, 1, 0, 1 - 0.5 * ease(Math.max(0, k - 0.7) / 0.3), r.color);
      }
    }
    crowd.end();
  }

  /** Сколько людей ещё не село, считая тех, кто уже бежит */
  private missing(bus: Bus) {
    return this.runners.reduce((n, r) => (r.bus === bus ? n + ABREAST - r.seated : n), bus.left * ABREAST);
  }

  private moveNumbers(dt: number) {
    const { scale } = this.layout.lot, t = this.sim.clock;
    this.numbers.forEach((number, stop) => {
      const b = this.sim.buses.find((q) => q.stop === stop && t >= q.arriveAt && t < q.leaveAt);
      if (!b) { number.hide(); return; }
      const { kind } = this.level.vehicles[b.vehicle], { x, y } = alongStop(this.layout.stops[stop], ROOF[kind] * scale);
      number.show(this.missing(b), x, (HEIGHTS[kind] + 0.03) * scale, y, TILT, 1.42 * scale, dt);
    });
  }

  private movePads(dt: number) {
    this.pads.forEach((pad, i) => {
      const bus = this.sim.buses.find((b) => b.stop === i && this.sim.clock < b.leaveAt), m = pad.material;
      if (bus) m.color.set(COLORS[bus.color]);
      m.opacity += ((bus ? 0.32 : 0) - m.opacity) * Math.min(1, dt * 7);
    });
  }

  dispose() {
    this.ground.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      material.map?.dispose(); material.dispose(); geometry.dispose();
    });
    for (const s of [this.gull, this.roller]) s?.model.dispose();
    for (const b of [...this.barriers, ...this.numbers]) b.dispose();
    if (this.newStop) { this.newStop.geometry.dispose(); this.newStop.material.map?.dispose(); this.newStop.material.dispose(); }
    this.fleet.dispose(); this.crowd.dispose(); this.effects.dispose(); this.scenery.dispose();
    for (const pad of this.pads) { pad.geometry.dispose(); pad.material.dispose(); }
  }
}


import './style.css';
import * as THREE from 'three';
import data from './levels.json';
import { createGame, send, start } from './core/rules';
import { solve } from './core/solver';
import type { Level } from './core/types';
import { Board } from './view/board';
import { COLORS, darkText } from './view/models';
import { Pace } from './view/pace';
import { Sound } from './view/sound';
import { Ticker } from './view/ticker';
import { themeOf } from './view/theme';

const levels = data as unknown as Level[];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const all = (selector: string) => document.querySelectorAll<HTMLElement>(selector);

// Сохранение: уровни длинные, поэтому запоминаются и сделанные ходы. Без хранилища игра работает так же.
const KEY = 'bus-game-3';
const saved: { level: number; done: number[]; taps: number[]; sound: boolean } = { level: 1, done: [], taps: [], sound: true };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* хранилище недоступно */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* хранилище недоступно */ } };

/** Видна в меню уровней: по ней понятно, не открыта ли старая копия */
const VERSION = 10;

const canvas = $<HTMLCanvasElement>('scene');
// На телефонах аппаратное сглаживание почти бесплатно. Встроенной графике компьютера оно стоит
// втрое больше самой сцены, поэтому там картинка рисуется чуть крупнее и сжимается.
const PHONE = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: PHONE, stencil: true, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
const sky = new THREE.Color();
scene.background = sky;

const TILT = (32 * Math.PI) / 180, COS = Math.cos(TILT), SIN = Math.sin(TILT);
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 140);
scene.add(new THREE.HemisphereLight('#ffffff', '#d3dae8', 2.65));
const sun = new THREE.DirectionalLight('#fff4dd', 1.7);
sun.position.set(-9, 26, -6);
scene.add(sun);
let board: Board;
const sound = new Sound(saved.sound);
let shown = false, solverTimer = 0, speed = 1, boost = 1;
/** Обычный шаг людей: столько раз быстрее, чем в расчётах правил */
const WALK = 2;
/** Когда все машины отправлены, ждать нечего: люди сами ускоряются */
const FINALE = 4;

/** Приближение: зум и сдвиг в долях от полного вида */
const view = { zoom: 1, x: 0, y: 0 };
const BAR = 58;
/** Размер игрового поля на странице: на компьютере это вертикальная колонка 9:16 */
const box = { w: 1, h: 1 };

function frameField() {
  const { field: f } = board.layout, w = box.w = canvas.clientWidth, h = box.h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const unit = Math.min(w / f.w, (h - BAR) / (f.h * COS + 0.7)) * view.zoom;
  const halfW = w / 2 / unit, halfH = h / 2 / unit;
  // Сдвиг ограничен, чтобы поле не терялось
  const mx = Math.max(0, f.w / 2 - halfW), my = Math.max(0, (f.h * COS) / 2 + BAR / unit - halfH);
  view.x = Math.min(mx, Math.max(-mx, view.x));
  view.y = Math.min(my, Math.max(-my, view.y));
  const lift = BAR / 2 / unit;
  Object.assign(camera, { left: view.x - halfW, right: view.x + halfW, top: view.y + halfH + lift, bottom: view.y - halfH + lift });
  camera.position.set(f.x, 60 * COS, f.z + 60 * SIN);
  camera.lookAt(f.x, 0, f.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  board.horizon = f.z - camera.top / COS - 0.5;
}

const pace = new Pace(renderer, PHONE ? 1 : 1.3, () => { if (board) frameField(); });

function openLevel(id: number, taps: number[] = []) {
  if (board) {
    if (board.level.id !== id) view.zoom = 1;
    scene.remove(board.scene);
    board.dispose();
  }
  try { board = new Board(levels[id - 1], taps); } catch { board = new Board(levels[id - 1]); }
  scene.add(board.scene);
  board.onSound = (name, value) => sound.play(name, value);
  pace.restart();
  sky.set(themeOf(board.level).grass);
  Object.assign(saved, { level: id, taps: board.taps });
  save();
  shown = false;
  boost = 1;
  clearTimeout(solverTimer);
  $('dead-end').hidden = true;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  frameField();
  if (id === 1 && !board.taps.length) hint('Нажмите на машину, перед которой свободно');
}

/** Вернуться к последней позиции, из которой точно можно выиграть */
function goBack() {
  const { level, taps } = board, game = createGame(level);
  const states = [start(game)];
  for (const v of taps) states.push(send(game, states[states.length - 1], v));
  let k = taps.length - 1;
  while (k > 0 && solve(game, states[k], 600).result !== 'solved') k--;
  openLevel(level.id, taps.slice(0, Math.max(0, k)));
  hint('Ход возвращён');
}

let hintTimer = 0;
let warned = false;
function hint(text: string, time = 2200) {
  $('hint').textContent = text;
  $('hint').classList.add('on');
  clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => $('hint').classList.remove('on'), time);
}

function act(x: number, y: number) {
  const p = toFloor(x, y);
  const result = p && board.tap(p.x, p.z);
  if (result === 'full') hint('Все остановки заняты');
  if (result !== 'sent') return;
  save();
  $('hint').classList.remove('on');
  clearTimeout(solverTimer);
  // Честно предупреждаем, если выиграть уже нельзя, даже когда ходы ещё есть
  const { game, state } = board;
  solverTimer = window.setTimeout(() => {
    $('dead-end').hidden = board.status !== 'play' || solve(game, state, 150).result !== 'impossible';
  }, 80);
}

const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3);
function toFloor(x: number, y: number) {
  ray.setFromCamera(new THREE.Vector2((x / box.w) * 2 - 1, 1 - (y / box.h) * 2), camera);
  return ray.ray.intersectPlane(floor, new THREE.Vector3());
}

function zoomAt(x: number, y: number, factor: number) {
  const zoom = Math.min(4, Math.max(1, view.zoom * factor));
  const before = (camera.right - camera.left) / box.w, after = (before * view.zoom) / zoom;
  view.x += (x - box.w / 2) * (before - after);
  view.y -= (y - (box.h + BAR) / 2) * (before - after);
  view.zoom = zoom;
  frameField();
}

// Короткое касание отправляет машину, протягивание двигает поле, два пальца или колесо приближают
const fingers = new Map<number, { x: number; y: number; x0: number; y0: number; moved: boolean }>();
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY, moved: false });
  if (fingers.size > 1) for (const f of fingers.values()) f.moved = true;
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.offsetX - f.x, dy = e.offsetY - f.y;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.offsetX - other.x, e.offsetY - other.y);
    zoomAt((e.offsetX + other.x) / 2, (e.offsetY + other.y) / 2, now / Math.max(1, was));
  }
  if (Math.hypot(e.offsetX - f.x0, e.offsetY - f.y0) > 9) f.moved = true;
  if (f.moved && view.zoom > 1) {
    const u = (camera.right - camera.left) / box.w / fingers.size;
    view.x -= dx * u; view.y += dy * u;
    frameField();
  }
  f.x = e.offsetX; f.y = e.offsetY;
});
canvas.addEventListener('pointerup', (e) => {
  sound.unlock();
  const f = fingers.get(e.pointerId);
  fingers.delete(e.pointerId);
  if (f && !f.moved) act(e.offsetX, e.offsetY);
});
canvas.addEventListener('pointercancel', (e) => fingers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

$('open-levels').addEventListener('click', () => {
  $('level-list').replaceChildren(...levels.map((l) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(l.id);
    b.className = saved.done.includes(l.id) ? 'done' : '';
    b.ariaLabel = `Уровень ${l.id}${b.className ? ', пройден' : ''}`;
    if (l.id === board.level.id) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => (l.id === board.level.id ? $<HTMLDialogElement>('levels').close() : openLevel(l.id)));
    return b;
  }));
  setText($('about'), `Версия ${VERSION}. Звук: ${sound.state}.`);
  $<HTMLDialogElement>('levels').showModal();
});
$('restart').addEventListener('click', () => (board.taps.length > 5 ? $<HTMLDialogElement>('again').showModal() : openLevel(board.level.id)));
all('[data-restart]').forEach((b) => b.addEventListener('click', () => openLevel(board.level.id)));
all('[data-back]').forEach((b) => b.addEventListener('click', goBack));
all('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog')!.close()));
$('next').addEventListener('click', () => openLevel((board.level.id % levels.length) + 1));
function showSound() {
  $('sound').setAttribute('aria-pressed', String(sound.on));
  $('sound').ariaLabel = sound.on ? 'Выключить звук' : 'Включить звук';
}
showSound();
$('sound').addEventListener('click', () => {
  sound.on = saved.sound = !sound.on;
  save();
  sound.unlock();
  sound.play('full');
  showSound();
});
document.addEventListener('visibilitychange', () => sound.pause(document.hidden));
// Щелчок по любой кнопке тоже открывает звук; на айфоне касание внутри страницы ещё и снимает её замедление
document.addEventListener('click', () => sound.unlock());
// Айфон разрешает звук только в touchend и click
document.addEventListener('touchend', () => sound.unlock(), { passive: true });
$('fast').addEventListener('click', () => { speed = (speed % 4) + 1; $('fast').textContent = `×${speed}`; $('fast').ariaLabel = `Скорость ×${speed}, нажмите, чтобы сменить`; $('fast').classList.toggle('on', speed > 1); });
$<HTMLInputElement>('show-fps').addEventListener('change', (e) => { $('fps').hidden = !(e.target as HTMLInputElement).checked; });

function showEnd() {
  shown = true;
  $('dead-end').hidden = true;
  const won = board.status === 'won', { id } = board.level;
  if (won) {
    sound.play('win');
    if (!saved.done.includes(id)) saved.done.push(id);
    saved.taps = [];
    save();
    const last = id === levels.length;
    $('won-text').textContent = last ? 'Это был последний уровень. Можно пройти всё ещё раз.' : 'Все уехали, парковка пуста.';
    $('next').textContent = last ? 'К первому уровню' : 'Дальше';
  }
  $<HTMLDialogElement>(won ? 'won' : 'stuck').showModal();
}

const tags = new Map<string, HTMLDivElement>(), spot = new THREE.Vector3();
const toScreen = (x: number, y: number, z: number) => {
  spot.set(x, y, z).project(camera);
  return { x: ((spot.x + 1) / 2) * box.w, y: ((1 - spot.y) / 2) * box.h };
};
function setText(el: HTMLElement, text: string) { if (el.textContent !== text) el.textContent = text; }
function drawLabels() {
  const live = new Set<string>();
  for (const l of board.labels()) {
    let el = tags.get(l.key);
    if (!el) { el = document.createElement('div'); tags.set(l.key, el); $('labels').append(el); }
    live.add(l.key);
    setText(el, String(l.missing));
    el.style.background = COLORS[l.color];
    el.style.color = darkText(l.color) ? '#27304a' : '#ffffff';
    const p = toScreen(l.x, 0, l.z);
    el.hidden = false;
    el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
  }
  for (const [k, el] of tags) if (!live.has(k)) el.hidden = true;
  setText($('level-name'), `Уровень ${board.level.id}`);
}

let last = performance.now();
function frame(time: number) {
  const dt = Math.max(0, (time - last) / 1000);
  last = time;
  const draw = pace.tick(time);
  if (draw) {
    const step = pace.smooth(dt);
    boost += ((board.finale ? FINALE : 1) - boost) * Math.min(1, step * 2.5);
    const rate = Math.max(speed, boost);
    board.update(step, rate * WALK);
    renderer.render(scene, camera);
    drawLabels();
  }
  if (!shown && board.status !== 'play' && board.settled) showEnd();
  // Телефон отдаёт 30: пробуем второй источник кадров и меряем предел заново
  if (PHONE && pace.measured && pace.limit <= 40 && ticker.boost()) pace.restart();
  if (pace.fps) {
    setText($('fps'), `${Math.round(pace.fps)} из ${Math.round(pace.limit)} к/с`);
    $('slow-device').hidden = pace.limit > 40;
    // Один раз говорим прямо в игре, если кадры ограничил сам телефон
    if (PHONE && !warned && pace.limit <= 40 && board.taps.length > 2) {
      warned = true;
      hint('Телефон даёт только 30 кадров: выключите энергосбережение', 6000);
    }
  }
}

addEventListener('resize', () => {
  pace.apply();
});
openLevel(Math.min(Math.max(1, saved.level), levels.length), saved.taps);
const ticker = new Ticker(frame);

// Для автотестов: состояние партии и место машины на экране
Object.assign(window, {
  busGame: {
    get board() { return board; },
    open: openLevel,
    pace, sound,
    stats: () => ({ ...renderer.info.render }),
    screenOf(i: number) { const p = board.position(i); const at = toScreen(p.x, 0.3, p.y), page = canvas.getBoundingClientRect(); return { x: at.x + page.left, y: at.y + page.top }; },
  },
});

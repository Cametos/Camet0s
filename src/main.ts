import './style.css';
import * as THREE from 'three';
import data from './levels.json';
import type { Level } from './core/types';
import { solve } from './core/solver';
import { Board } from './view/board';
import { FIELD } from './view/layout';
import { GROUND } from './view/ground';

const levels = data as unknown as Level[];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Сохранение: только удобство, без него игра работает так же.
const KEY = 'bus-game';
const saved: { level: number; done: number[] } = { level: 1, done: [] };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* хранилище недоступно */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* хранилище недоступно */ } };

const canvas = $<HTMLCanvasElement>('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(GROUND);

const TILT = (32 * Math.PI) / 180, MIDDLE = FIELD.height / 2;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100);
camera.position.set(0, 40 * Math.cos(TILT), MIDDLE + 40 * Math.sin(TILT));
camera.lookAt(0, 0, MIDDLE);

scene.add(new THREE.HemisphereLight('#ffffff', '#d8b48c', 2.1));
const sun = new THREE.DirectionalLight('#fff4dd', 2);
sun.position.set(-7, 20, MIDDLE - 4);
sun.target.position.set(0, 0, MIDDLE);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 2048);
Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 13, bottom: -13, near: 1, far: 40 });
sun.shadow.bias = -0.002;
scene.add(sun, sun.target);
const shade = new THREE.Mesh(new THREE.PlaneGeometry(14, 26), new THREE.ShadowMaterial({ color: '#3a1f33', opacity: 0.28 }));
shade.rotation.x = -Math.PI / 2;
shade.position.set(0, 0.01, MIDDLE);
shade.receiveShadow = true;
scene.add(shade);

let board: Board;
let shown = false;
let solverTimer = 0;

function resize() {
  const w = innerWidth, h = innerHeight, bar = 58;
  renderer.setSize(w, h, false);
  const needH = FIELD.height * Math.cos(TILT) + 0.8;
  const unit = Math.min(w / FIELD.width, (h - bar) / needH);
  camera.left = -w / 2 / unit; camera.right = w / 2 / unit;
  // Поле центрируется в части экрана под кнопками
  camera.top = (h + bar) / 2 / unit; camera.bottom = camera.top - h / unit;
  camera.updateProjectionMatrix();
}

function openLevel(id: number) {
  if (board) { scene.remove(board.scene); board.dispose(); }
  board = new Board(levels[id - 1]);
  scene.add(board.scene);
  saved.level = id;
  save();
  shown = false;
  clearTimeout(solverTimer);
  $('dead-end').hidden = true;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  refresh();
  if (id === 1) hint('Нажмите на машину, перед которой свободно');
}

function refresh() {
  $('level-name').textContent = `Уровень ${board.level.id}`;
  $('cars-left').textContent = `машин: ${board.carsLeft}`;
}

let hintTimer = 0;
function hint(text: string) {
  $('hint').textContent = text;
  $('hint').classList.add('on');
  clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => $('hint').classList.remove('on'), 2200);
}

function afterMove() {
  refresh();
  $('hint').classList.remove('on');
  clearTimeout(solverTimer);
  // Честно предупреждаем, если выиграть уже нельзя, даже когда ходы ещё есть.
  const { game, state } = board;
  solverTimer = window.setTimeout(() => {
    if (board.status === 'play') $('dead-end').hidden = solve(game, state, 1500).result !== 'impossible';
  }, 60);
}

const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.4), hit = new THREE.Vector3();
canvas.addEventListener('pointerdown', (e) => {
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  if (!ray.ray.intersectPlane(floor, hit)) return;
  const result = board.tap(hit.x, hit.z);
  if (result === 'sent') afterMove();
  if (result === 'blocked') hint('Путь закрыт: мешает машина, которая мигает');
  if (result === 'full') hint('Все остановки заняты');
});

$('open-levels').addEventListener('click', () => {
  $('level-list').replaceChildren(...levels.map((l) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(l.id);
    b.className = saved.done.includes(l.id) ? 'done' : '';
    b.ariaLabel = `Уровень ${l.id}${b.className ? ', пройден' : ''}`;
    if (l.id === board.level.id) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => openLevel(l.id));
    return b;
  }));
  $<HTMLDialogElement>('levels').showModal();
});
$('close-levels').addEventListener('click', () => $<HTMLDialogElement>('levels').close());
for (const b of [$('restart'), ...document.querySelectorAll<HTMLElement>('[data-restart]')]) b.addEventListener('click', () => openLevel(board.level.id));
$('next').addEventListener('click', () => openLevel((board.level.id % levels.length) + 1));
$<HTMLInputElement>('show-fps').addEventListener('change', (e) => { $('fps').hidden = !(e.target as HTMLInputElement).checked; });

function showEnd() {
  shown = true;
  $('dead-end').hidden = true;
  const won = board.status === 'won', { id } = board.level;
  if (won) {
    if (!saved.done.includes(id)) saved.done.push(id);
    save();
    const last = id === levels.length;
    $('won-text').textContent = last ? 'Это был последний уровень прототипа.' : 'Все уехали, парковка пуста.';
    $('next').textContent = last ? 'К первому уровню' : 'Дальше';
  }
  $<HTMLDialogElement>(won ? 'won' : 'stuck').showModal();
}

const tags = new Map<string, HTMLDivElement>(), spot = new THREE.Vector3();
function drawLabels() {
  const live = new Set<string>();
  for (const l of board.labels()) {
    let el = tags.get(l.key);
    if (!el) { el = document.createElement('div'); el.className = l.kind; tags.set(l.key, el); $('labels').append(el); }
    live.add(l.key);
    if (el.textContent !== l.text) el.textContent = l.text;
    spot.set(l.x, 0, l.z).project(camera);
    el.hidden = false;
    el.style.transform = `translate(${((spot.x + 1) / 2) * innerWidth}px, ${((1 - spot.y) / 2) * innerHeight}px) translate(-50%, -50%)`;
  }
  for (const [k, el] of tags) if (!live.has(k)) el.hidden = true;
}

let last = performance.now(), frames = 0, since = last;
function frame(time: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (time - last) / 1000));
  last = time;
  board.update(dt);
  renderer.render(scene, camera);
  drawLabels();
  if (!shown && board.settled && board.status !== 'play') showEnd();
  frames++;
  if (time - since > 500) {
    $('fps').textContent = `${Math.round((frames * 1000) / (time - since))} к/с`;
    frames = 0;
    since = time;
  }
}

addEventListener('resize', resize);
resize();
openLevel(Math.min(Math.max(1, saved.level), levels.length));
requestAnimationFrame(frame);

// Для автотестов: где на экране находится машина
Object.assign(window, {
  busGame: {
    get board() { return board; },
    open: openLevel,
    stats: () => renderer.info.render,
    screenOf(i: number) {
      const v = board.level.vehicles[i], { lot } = board.layout;
      spot.set(lot.x + v.x * lot.scale, 0.4, lot.z + v.y * lot.scale).project(camera);
      return { x: ((spot.x + 1) / 2) * innerWidth, y: ((1 - spot.y) / 2) * innerHeight };
    },
  },
});

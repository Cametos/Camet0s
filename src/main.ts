import './style.css';
import * as THREE from 'three';
import data from './levels.json';
import { apply, BONUSES, harmless, pulled, replay, type BonusId, type Step } from './core/bonus';
import { solve } from './core/solver';
import type { Level } from './core/types';
import { buy, dayOf, GEM_COINS, giftReady, GIFTS, KIT_GEMS, newPlayer, open, Players, PRICE, takeGift, UNLOCK, win, type Player, type Prize } from './player';
import { buyGold, claim, daysLeft, earn, FREE, GOLD, GOLD_GEMS, passOf, STEP, stepOf, STEPS, TASK_STARS, tasksOf, waiting, type Outfit, type PassPrize, type TaskId } from './pass';
import { Board } from './view/board';
import { BONUS_TEXT, icon, OUTFIT_TEXT, type IconName } from './view/icons';
import { COLORS } from './view/models';
import { Pace } from './view/pace';
import { Sound } from './view/sound';
import { Ticker } from './view/ticker';
import { themeOf } from './view/theme';

const levels = data as unknown as Level[];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const all = (selector: string) => document.querySelectorAll<HTMLElement>(selector);

const storage = (() => { try { return localStorage; } catch { return null; } })();
const players = new Players(storage);
/** До знакомства играть нельзя, поэтому после первого окна игрок есть всегда */
let player: Player = players.current!;
const save = () => players.save();

/** Видна в меню уровней: по ней понятно, не открыта ли старая копия */
const VERSION = 15;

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
const sound = new Sound(players.sound);
let shown = false, solverTimer = 0, speed = 1, boost = 1;
/** Обычный шаг людей: столько раз быстрее, чем в расчётах правил */
const WALK = 2;
/** Когда все машины отправлены, ждать нечего: люди сами ускоряются */
const FINALE = 4;

/** Приближение: зум и сдвиг в долях от полного вида */
const view = { zoom: 1, x: 0, y: 0 };
const BAR = 48, BONUS_BAR = 84;
/** Размер игрового поля на странице: на компьютере это вертикальная колонка 9:16 */
const box = { w: 1, h: 1 };

function frameField() {
  const { field: f } = board.layout, w = box.w = canvas.clientWidth, h = box.h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const unit = Math.min(w / f.w, (h - BAR - BONUS_BAR) / (f.h * COS + 0.7)) * view.zoom;
  const halfW = w / 2 / unit, halfH = h / 2 / unit;
  // Сдвиг ограничен, чтобы поле не терялось
  const mx = Math.max(0, f.w / 2 - halfW), my = Math.max(0, (f.h * COS + (BAR + BONUS_BAR) / unit) / 2 - halfH);
  view.x = Math.min(mx, Math.max(-mx, view.x));
  view.y = Math.min(my, Math.max(-my, view.y));
  const lift = (BAR - BONUS_BAR) / 2 / unit;
  Object.assign(camera, { left: view.x - halfW, right: view.x + halfW, top: view.y + halfH + lift, bottom: view.y - halfH + lift });
  camera.position.set(f.x, 60 * COS, f.z + 60 * SIN);
  camera.lookAt(f.x, 0, f.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  board.horizon = f.z - camera.top / COS - 0.5;
}

const pace = new Pace(renderer, PHONE ? 1 : 1.3, () => { if (board) frameField(); });

function openLevel(id: number, taps: Step[] = []) {
  if (board) {
    if (board.level.id !== id) view.zoom = 1;
    scene.remove(board.scene);
    board.dispose();
  }
  try { board = new Board(levels[id - 1], taps); } catch (e) { console.warn('ходы не восстановились', e); board = new Board(levels[id - 1]); }
  scene.add(board.scene);
  board.wear(player.wears);
  board.onSound = (name, value) => sound.play(name, value);
  pace.restart();
  sky.set(themeOf(board.level).grass);
  Object.assign(player, { level: id, taps: board.taps });
  save();
  shown = false;
  boost = 1;
  picking = sorting = false;
  $('hint').classList.remove('on');
  clearTimeout(solverTimer);
  $('dead-end').hidden = true;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  frameField();
  drawBonuses();
  // Кнопки въезжают в начале каждого уровня
  $('game').classList.remove('enter');
  void $('game').offsetWidth;
  $('game').classList.add('enter');
  if (id === 1 && !board.taps.length) { board.hint(board.level.solution[0]); hint('Нажмите на машину, перед которой свободно'); }
}

/** Вернуться к последней позиции, из которой точно можно выиграть. Бонусы из отменённых ходов возвращаются. */
function goBack() {
  const { origin, taps } = board, line = replay(origin, taps);
  let k = taps.length - 1;
  while (k > 0 && solve(line[k].game, line[k].state, 600).result !== 'solved') k--;
  k = Math.max(0, k);
  for (const step of taps.slice(k)) if (typeof step !== 'number') player.bag[step.bonus]++;
  openLevel(origin.id, taps.slice(0, k));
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
  if (!p) return;
  if (picking) { liftCar(board.carAt(p.x, p.z)); return; }
  const spot = board.spotAt(p.x, p.z);
  if (spot) { useBonus(spot); return; }
  const result = board.tap(p.x, p.z);
  if (result === 'full') hint('Все остановки заняты');
  if (result !== 'sent') return;
  $('hint').classList.remove('on');
  afterMove();
}

function afterMove() {
  save();
  clearTimeout(solverTimer);
  // Честно предупреждаем, если выиграть уже нельзя, даже когда ходы ещё есть
  const { game, state } = board;
  solverTimer = window.setTimeout(() => {
    $('dead-end').hidden = board.status !== 'play' || solve(game, state, 150).result !== 'impossible';
  }, 80);
}

/** Бонус «Чайка»: игрок выбирает машину */
let picking = false;
/** Бонус «По местам» ждёт, пока сядут те, кто уже идёт */
let sorting = false;
const HARMFUL = 'Сейчас это запрёт уровень. Бонус остался у вас';

function spend(id: BonusId) {
  player.bag[id]--;
  drawBonuses();
  afterMove();
}

function useBonus(id: BonusId) {
  sound.unlock();
  if (picking) { picking = false; drawBonuses(); $('hint').classList.remove('on'); if (id === 'gull') return; }
  if (!player.opened.includes(id)) { hint(`«${BONUS_TEXT[id].name}» откроется на уровне ${UNLOCK[id]}`); return; }
  if (!player.bag[id]) { openShop(id); return; }
  if (board.busy || sorting) return;
  if (board.status === 'won' || (board.finale && id !== 'sort')) { hint('Все машины уже отправлены'); return; }
  const { at } = board;
  if (id === 'hint') {
    if (board.hintedCar >= 0) { hint('Нажмите на машину, которая мигает'); return; }
    const v = solve(at.game, at.state, 4000);
    if (v.result !== 'solved') { hint(v.result === 'impossible' ? 'Отсюда уже не выиграть, верните ход' : 'Верный ход не нашёлся, бонус остался у вас'); return; }
    board.hint(v.path[0]);
    sound.play('magic');
    spend(id);
  } else if (id === 'stop') {
    if (at.state.extra) hint('Дополнительная остановка уже открыта');
    else if (!harmless(apply(at, { bonus: 'stop' }))) hint('Остановка здесь не поможет, верните ход');
    else if (board.useStop()) spend(id);
  } else if (id === 'gull') {
    if (!board.sim.isFree(board.sim.liftStop) || at.state.parked.some((p) => p.lifted)) { hint('Место чайки занято, подождите'); return; }
    picking = true;
    drawBonuses();
    hint('Выберите любую машину, чайка её заберёт', 60000);
  } else if (id === 'sort') {
    if (!pulled(at).length) hint('Ни одна машина сейчас не ждёт людей');
    else { sorting = true; if (!board.calm) hint('Сейчас, люди дорассаживаются', 8000); }
  } else if (board.usePaint() === 'ok') spend(id);
  else hint('Лучше раскрасить не получится, бонус остался у вас');
}

function liftCar(car: number) {
  if (car < 0) { hint('Выберите машину на парковке', 60000); return; }
  const result = board.useGull(car);
  if (result === 'harmful') { hint('С этой машиной уровень не пройти, выберите другую', 60000); return; }
  picking = false;
  $('hint').classList.remove('on');
  if (result === 'ok') spend('gull'); else drawBonuses();
}

function sortNow() {
  sorting = false;
  $('hint').classList.remove('on');
  const result = board.useSort();
  if (result === 'ok') spend('sort');
  else hint(result === 'harmful' ? HARMFUL : 'Ни одна машина сейчас не ждёт людей');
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
  view.y -= (y - (box.h + BAR - BONUS_BAR) / 2) * (before - after);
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

function el(tag: string, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const dialog = (id: string) => $<HTMLDialogElement>(id);
/** Окно устроено как автобус: крыша с названием маршрута, салон с содержимым, бампер и колёса */
for (const d of document.querySelectorAll('dialog')) {
  const head = el('div', 'head'), body = el('div', 'body'), title = d.querySelector('h2')!, foot = d.querySelector('.foot');
  body.append(...d.childNodes);
  head.append(title);
  if (d.dataset.x !== undefined) {
    const x = el('button', 'x') as HTMLButtonElement;
    x.type = 'button';
    x.ariaLabel = 'Закрыть';
    x.dataset.close = '';
    if (d.id === 'hello') x.id = 'hello-close';
    head.append(x);
    // Касание мимо окна тоже закрывает его
    d.addEventListener('click', (e) => { if (e.target === d && !x.hidden) d.close(); });
  }
  d.append(head, body, ...(foot ? [foot] : []), el('i', 'wheel'), el('i', 'wheel right'));
}
const show = (id: string) => {
  const d = dialog(id);
  if (d.open) return;
  d.showModal();
  d.querySelector('.body')!.scrollTop = 0;
  // Строчки выезжают по очереди только при открытии, а не при каждом обновлении списка
  d.classList.add('fresh');
  window.setTimeout(() => d.classList.remove('fresh'), 1100);
};
/** Окна, из которых нельзя выйти клавишей Esc: в них нужно выбрать */
for (const id of ['won', 'stuck', 'hello']) dialog(id).addEventListener('cancel', (e) => { if (id !== 'hello' || !player) e.preventDefault(); });
all('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon as IconName); });
document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) sound.play('tap'); });


const CALM = matchMedia('(prefers-reduced-motion: reduce)');
/** Числа в кошельке докручиваются до новых, а не прыгают */
const purse = { coins: -1, gems: -1 };
let rolling = 0;
function drawMoney() {
  const from = { ...purse }, to = { coins: player.coins, gems: player.gems }, start = performance.now();
  const put = (coins: number, gems: number) => {
    Object.assign(purse, { coins, gems });
    all('[data-coins]').forEach((n) => setText(n, String(coins)));
    all('[data-gems]').forEach((n) => setText(n, String(gems)));
  };
  cancelAnimationFrame(rolling);
  if (from.coins < 0 || CALM.matches) put(to.coins, to.gems);
  else {
    const roll = () => {
      const f = Math.min(1, (performance.now() - start) / 600), k = 1 - (1 - f) ** 3;
      put(Math.round(from.coins + (to.coins - from.coins) * k), Math.round(from.gems + (to.gems - from.gems) * k));
      if (f < 1) rolling = requestAnimationFrame(roll);
    };
    roll();
  }
  $('wallet').ariaLabel = `Монеты: ${player.coins}, алмазы: ${player.gems}. Открыть магазин`;
}
function bumpMoney() {
  drawMoney();
  $('wallet').classList.remove('bump');
  void $('wallet').offsetWidth;
  $('wallet').classList.add('bump');
}
/** Монеты, алмазы и звёзды летят из середины экрана к своему счётчику */
function flyPrize(list: [IconName, number][]) {
  if (CALM.matches) return;
  const game = $('game').getBoundingClientRect(), x0 = game.width / 2, y0 = game.height * 0.45;
  let k = 0;
  for (const [name, n] of list) for (let i = 0; i < Math.min(8, n); i++) {
    const goal = $(name === 'star' ? 'pass-open' : 'wallet').getBoundingClientRect(), a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 50;
    const x1 = goal.left - game.left + (name === 'gem' ? goal.width * 0.6 : 22), y1 = goal.top - game.top + goal.height / 2, node = el('i', 'fly');
    node.innerHTML = icon(name);
    $('game').append(node);
    node.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(0)` },
      { transform: `translate(${x0 + Math.cos(a) * d}px, ${y0 + Math.sin(a) * d}px) scale(1.15)`, offset: 0.35, easing: 'cubic-bezier(.6, 0, .8, .5)' },
      { transform: `translate(${x1}px, ${y1}px) scale(.6)` },
    ], { duration: 850, delay: 45 * k++, easing: 'cubic-bezier(.2, .8, .4, 1)', fill: 'both' }).finished.then(() => node.remove(), () => node.remove());
  }
}

const bonusButtons = new Map(BONUSES.map((id) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.bonus = id;
  b.innerHTML = `${icon(id)}<span></span><b class="count"></b>`;
  b.addEventListener('click', () => useBonus(id));
  $('bonuses').append(b);
  return [id, b];
}));
function drawBonuses() {
  drawMoney();
  drawPassButton();
  for (const [id, b] of bonusButtons) {
    const has = player.opened.includes(id), n = player.bag[id], [text, count] = b.querySelectorAll<HTMLElement>('span, .count');
    b.className = !has ? 'locked' : id === 'gull' && picking ? 'picking' : n ? '' : 'empty';
    setText(text, has ? BONUS_TEXT[id].name : `Уровень ${UNLOCK[id]}`);
    count.hidden = !has;
    count.classList.toggle('more', !n);
    setText(count, n ? String(n) : '+');
    b.ariaLabel = `${BONUS_TEXT[id].name}. ${BONUS_TEXT[id].about}. ${has ? `Есть: ${n}` : `Откроется на уровне ${UNLOCK[id]}`}`;
  }
}

function prizeChips(prize: PassPrize) {
  const list: [IconName, number][] = [['coin', prize.coins ?? 0], ['gem', prize.gems ?? 0], ...BONUSES.map((id): [IconName, number] => [id, prize.bag?.[id] ?? 0])];
  if (prize.outfit) list.push([prize.outfit, 1]);
  return list.filter(([, n]) => n).map(([name, n]) => {
    const chip = el('span', 'chip');
    chip.innerHTML = icon(name);
    chip.append(`+${n}`);
    return chip;
  });
}

// Магазин
function good(name: IconName, title: string, about: string, price: number, coin: 'coin' | 'gem', item: Parameters<typeof buy>[1]) {
  const row = el('div', 'good'), art = el('i'), text = el('div'), b = document.createElement('button');
  art.innerHTML = icon(name);
  text.append(el('b', '', title), el('small', '', about));
  b.type = 'button';
  b.innerHTML = icon(coin);
  b.append(String(price));
  b.ariaLabel = `Купить: ${title}, цена ${price} ${coin === 'coin' ? 'монет' : 'алмазов'}`;
  b.classList.toggle('poor', (coin === 'coin' ? player.coins : player.gems) < price);
  b.addEventListener('click', () => {
    const lack = price - (coin === 'coin' ? player.coins : player.gems);
    if (buy(player, item)) { sound.play('coin'); save(); drawBonuses(); drawGoods(); bumpMoney(); } else setText($('shop-note'), `Не хватает: ${lack} ${coin === 'coin' ? 'монет' : 'алм.'}`);
  });
  row.append(art, text, b);
  return row;
}
function drawGoods(wanted?: BonusId) {
  setText($('shop-note'), '');
  $('goods').replaceChildren(
    ...BONUSES.filter((id) => player.opened.includes(id)).map((id) => {
      const row = good(id, `${BONUS_TEXT[id].name} · ${player.bag[id]}`, BONUS_TEXT[id].about, PRICE[id], 'coin', id);
      row.classList.toggle('wanted', id === wanted);
      return row;
    }),
    good('coin', `${GEM_COINS} монет`, 'Обменять алмаз на монеты', 1, 'gem', 'coins'),
    ...(player.opened.length === BONUSES.length ? [good('gift', 'Большой набор', 'По одному бонусу каждого вида', KIT_GEMS, 'gem', 'kit')] : []),
  );
}
function openShop(wanted?: BonusId) {
  drawMoney();
  drawGoods(wanted);
  show('shop');
}

// Подарок дня
function openGift() {
  const ready = giftReady(player, dayOf(new Date())), today = player.gifts % GIFTS.length, past = ready ? today : today || GIFTS.length;
  setText($('gift-text'), ready ? 'Заходите каждый день. Если пропустите, счёт не сбросится.' : 'Сегодняшний подарок уже у вас. Следующий будет завтра.');
  $('days').replaceChildren(...GIFTS.map((prize, i) => {
    const day = el('div', `day${i < past ? ' past' : ready && i === today ? ' today' : ''}`), row = el('div');
    day.append(el('span', '', i < past ? 'Получен' : `День ${i + 1}`), row);
    for (const name of [...(prize.coins ? ['coin'] : []), ...(prize.gems ? ['gem'] : []), ...Object.keys(prize.bag ?? {})] as IconName[]) row.insertAdjacentHTML('beforeend', icon(name));
    day.append(el('span', '', [prize.coins, prize.gems && `${prize.gems} алм.`, ...Object.keys(prize.bag ?? {}).map((id) => (prize.gems ? '' : BONUS_TEXT[id as BonusId].name))].filter(Boolean).join(' + ')));
    return day;
  }));
  setText($('gift-take'), ready ? 'Забрать' : 'Закрыть');
  show('gift');
}
$('gift-take').addEventListener('click', () => {
  const prize = takeGift(player, dayOf(new Date()));
  dialog('gift').close();
  if (!prize) return;
  sound.play('coin');
  save();
  drawBonuses();
  bumpMoney();
  flyPrize([['coin', prize.coins ?? 0], ['gem', prize.gems ?? 0]]);
});

// Battle Pass
const TASK_TEXT: Record<TaskId, (n: number) => string> = {
  wins: (n) => `Пройти уровни: ${n}`, cars: (n) => `Отправить машин: ${n}`, people: (n) => `Развезти человечков: ${n}`,
  bonus: () => 'Победить с помощью бонуса', fresh: () => 'Пройти новый уровень',
};
function drawPassButton() {
  const pass = passOf(player, new Date()), n = waiting(pass), count = $('pass-open').querySelector<HTMLElement>('.count')!;
  count.hidden = !n;
  setText(count, String(n));
  $('open-pass').classList.toggle('warm', n > 0);
  $('pass-open').ariaLabel = `Battle Pass, ступень ${stepOf(pass)} из ${STEPS}${n ? `, можно забрать наград: ${n}` : ''}`;
}
/** Полоса до следующей ступени */
function passMeter(at: HTMLElement) {
  const pass = passOf(player, new Date()), step = stepOf(pass), end = step === STEPS, inside = end ? STEP : pass.stars % STEP;
  const bar = el('span', 'bar'), fill = el('i'), star = el('i', 'art');
  star.innerHTML = icon('star');
  fill.style.width = `${(inside / STEP) * 100}%`;
  bar.append(fill, el('b', '', end ? 'Всё открыто!' : `${inside} из ${STEP}`));
  at.replaceChildren(star, bar, el('b', 'step', String(step)));
}
function prizeCell(prize: PassPrize, state: 'past' | 'ready' | 'next' | 'closed') {
  const cell = el('div', `cell ${state}`), [name, n] = prize.outfit ? [prize.outfit, 1] as const : prize.coins ? ['coin', prize.coins] as const
    : prize.gems ? ['gem', prize.gems] as const : Object.entries(prize.bag!)[0] as [BonusId, number];
  cell.innerHTML = icon(name);
  cell.append(el('b', '', name === 'cap' || name === 'crown' ? OUTFIT_TEXT[name] : n > 1 || name === 'coin' ? `×${n}` : ''));
  if (state === 'closed') cell.insertAdjacentHTML('beforeend', `<i class="lock">${icon('lock')}</i>`);
  const said = name === 'coin' ? 'Монеты' : name === 'gem' ? 'Алмазы' : name === 'cap' || name === 'crown' ? OUTFIT_TEXT[name] : BONUS_TEXT[name as BonusId].name;
  cell.role = 'img';
  cell.ariaLabel = `${said}: ${n}. ${{ past: 'Получено', ready: 'Можно забрать', next: 'Ещё не открыто', closed: 'Нужна золотая дорожка' }[state]}`;
  return cell;
}
function drawPass() {
  const now = new Date(), pass = passOf(player, now), step = stepOf(pass), n = waiting(pass), left = daysLeft(now);
  setText($('pass-season'), `Сезон ${pass.season}, ${left === 1 ? 'последний день' : `осталось дней: ${left}`}`);
  passMeter($('pass-meter'));
  $('tasks').replaceChildren(...tasksOf(now).map((t) => {
    const have = Math.min(t.goal, pass.tally[t.id]), row = el('div', have === t.goal ? 'task done' : 'task'), prize = el('span', 'stars');
    prize.innerHTML = icon('star');
    prize.prepend(have === t.goal ? 'Готово' : `+${TASK_STARS}`);
    row.style.setProperty('--part', `${(have / t.goal) * 100}%`);
    row.append(el('span', '', TASK_TEXT[t.id](t.goal)), el('small', '', `${have} из ${t.goal}`), prize);
    return row;
  }));
  $('outfits').hidden = !player.outfits.length;
  $('outfits').replaceChildren(...([undefined, ...player.outfits] as (Outfit | undefined)[]).map((o) => {
    const b = el('button', '', o ? OUTFIT_TEXT[o] : 'Без наряда') as HTMLButtonElement;
    b.type = 'button';
    b.setAttribute('aria-pressed', String(player.wears === o));
    b.addEventListener('click', () => { player.wears = o; board.wear(o); save(); drawPass(); });
    return b;
  }));
  $('gold-offer').hidden = pass.gold;
  $('gold-buy').innerHTML = icon('gem');
  $('gold-buy').append(String(GOLD_GEMS));
  $('gold-buy').ariaLabel = `Открыть золотую дорожку за ${GOLD_GEMS} алмазов`;
  $('gold-buy').classList.toggle('poor', player.gems < GOLD_GEMS);
  $('track').replaceChildren(...FREE.map((prize, i) => {
    const row = el('li', i < step ? 'open' : '');
    const state = (taken: number) => (i < taken ? 'past' : i < step ? 'ready' : 'next');
    row.append(prizeCell(prize, state(pass.free)), el('b', 'num', String(i + 1)), prizeCell(GOLD[i], pass.gold ? state(pass.paid) : 'closed'));
    return row;
  }));
  $('pass-claim').hidden = !n;
  setText($('pass-claim'), `Забрать награды: ${n}`);
}
function openPass() {
  setText($('pass-note'), '');
  drawPass();
  show('pass');
}
$('pass-open').addEventListener('click', openPass);
$('gold-buy').addEventListener('click', () => {
  if (!buyGold(player, new Date())) { setText($('pass-note'), `Не хватает алмазов: ${GOLD_GEMS - player.gems}. Их дают за каждый пятый уровень, в подарках и здесь.`); return; }
  setText($('pass-note'), '');
  sound.play('magic');
  save();
  drawBonuses();
  drawPass();
});
$('pass-claim').addEventListener('click', () => {
  passOf(player, new Date());
  const got = claim(player);
  if (got.outfit) board.wear(got.outfit);
  save();
  drawBonuses();
  drawPass();
  bumpMoney();
  sound.play('coin');
  $('got-list').replaceChildren(...prizeChips(got));
  setText($('got-text'), got.outfit ? `${OUTFIT_TEXT[got.outfit]} уже на человечках. Сменить наряд можно в Battle Pass.` : 'Всё это уже у вас.');
  show('got');
});

/** Новые бонусы и подарок дня: показываются между уровнями */
function greet() {
  const fresh = open(player);
  save();
  drawBonuses();
  const gift = () => { if (player.done.length && giftReady(player, dayOf(new Date()))) openGift(); };
  if (!fresh.length) { gift(); return; }
  setText($('fresh-title'), fresh.length > 1 ? 'Новые бонусы!' : 'Новый бонус!');
  $('fresh-list').replaceChildren(...fresh.map((id) => {
    const row = el('div', 'good'), art = el('i'), text = el('div');
    art.innerHTML = icon(id);
    text.append(el('b', '', BONUS_TEXT[id].name), el('small', '', BONUS_TEXT[id].about));
    row.append(art, text);
    return row;
  }));
  dialog('fresh').addEventListener('close', gift, { once: true });
  sound.play('magic');
  show('fresh');
}

// Имя игрока
function openHello() {
  $<HTMLInputElement>('hello-name').value = '';
  $('hello-names').replaceChildren(...players.names.filter((n) => n !== player?.name).map((name) => {
    const b = el('button', '', name) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => enter(name));
    return b;
  }));
  $('hello-close').hidden = !player;
  show('hello');
}
function enter(name: string) {
  player = players.enter(name);
  openLevel(Math.min(Math.max(1, player.level), levels.length), player.taps);
  greet();
}
// Не <form>: внутри чужого окна отправка форм может быть запрещена
function submitName() {
  const name = $<HTMLInputElement>('hello-name').value.trim();
  if (name) enter(name); else $('hello-name').focus();
}
document.querySelector('#hello-form button')!.addEventListener('click', submitName);
$('hello-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitName(); });

// Пауза
$('pause-open').addEventListener('click', () => {
  setText($('pause-who'), `${player.name}, уровень ${board.level.id}`);
  $('open-gift').classList.toggle('warm', giftReady(player, dayOf(new Date())));
  show('pause');
});
const fromPause = (id: string, action: () => void) => $(id).addEventListener('click', () => { dialog('pause').close(); action(); });
fromPause('restart', () => (board.taps.length > 5 ? show('again') : openLevel(board.level.id)));
fromPause('open-shop', openShop.bind(null, undefined));
fromPause('open-gift', openGift);
fromPause('open-hello', openHello);
fromPause('open-pass', openPass);
$('wallet').addEventListener('click', () => openShop());
fromPause('open-levels', () => {
  $('level-list').replaceChildren(...levels.map((l) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(l.id);
    b.className = player.done.includes(l.id) ? 'done' : '';
    b.dataset.theme = String(Math.floor((l.id - 1) / 5) % 4);
    b.ariaLabel = `Уровень ${l.id}${player.done.includes(l.id) ? ', пройден' : ''}`;
    if (l.id === board.level.id) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => {
      if (l.id === board.level.id) dialog('levels').close();
      else { openLevel(l.id); greet(); }
    });
    return b;
  }));
  setText($('about'), `Версия ${VERSION}. Звук: ${sound.state}.`);
  show('levels');
});
all('[data-restart]').forEach((b) => b.addEventListener('click', () => openLevel(board.level.id)));
all('[data-back]').forEach((b) => b.addEventListener('click', goBack));
all('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog')!.close()));
let earned: [IconName, number][] = [];
$('next').addEventListener('click', () => { openLevel((board.level.id % levels.length) + 1); flyPrize(earned); greet(); });
function showSound() {
  $('sound').setAttribute('aria-pressed', String(sound.on));
  setText($('sound').querySelector('span')!, sound.on ? 'Звук' : 'Без звука');
}
showSound();
$('sound').addEventListener('click', () => {
  sound.on = players.sound = !sound.on;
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
    const first = !player.done.includes(id), { stars, done } = earn(player, board.origin, board.taps, first, new Date());
    const prize = win(player, id), last = id === levels.length;
    save();
    bumpMoney();
    $('won-text').textContent = last ? 'Это был последний уровень. Можно пройти всё ещё раз.' : 'Все уехали, парковка пуста.';
    $('next').textContent = last ? 'К первому уровню' : 'Дальше';
    const chip = el('span', 'chip');
    chip.innerHTML = icon('star');
    chip.append(`+${stars}`);
    $('won-prize').replaceChildren(...prizeChips(prize), chip);
    const meter = el('div', 'meter');
    passMeter(meter);
    $('won-pass').replaceChildren(meter, ...done.map((t) => el('small', '', `Задание выполнено: ${TASK_TEXT[t.id](t.goal)}`)));
    drawPassButton();
    earned = [['coin', prize.coins ?? 0], ['gem', prize.gems ?? 0], ['star', stars]];
    burst(document.querySelector<HTMLElement>('#won .burst')!);
    window.setTimeout(() => sound.play('coin'), 750);
  } else {
    // Предлагаем только то, что действительно выручит
    const { at } = board, help: BonusId[] = [];
    if (!at.state.extra && harmless(apply(at, { bonus: 'stop' }))) help.push('stop');
    if (pulled(at).length && harmless(apply(at, { bonus: 'sort' }))) help.push('sort');
    $('rescue').replaceChildren(...help.filter((h) => player.opened.includes(h)).map((h) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = icon(h);
      b.append(h === 'stop' ? 'Открыть остановку' : 'Рассадить по местам');
      b.addEventListener('click', () => {
        if (player.bag[h]) { dialog('stuck').close(); shown = false; }
        useBonus(h);
      });
      return b;
    }));
  }
  show(won ? 'won' : 'stuck');
}

/** Разлёт цветных кусочков вокруг кубка */
function burst(at: HTMLElement) {
  at.querySelectorAll('b').forEach((b) => b.remove());
  for (let i = 0; i < 34; i++) {
    const b = el('b'), a = (i / 34) * Math.PI * 2, d = 80 + Math.random() * 100;
    b.style.cssText = `background:${COLORS[i % COLORS.length]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d * 0.8}px`;
    at.append(b);
  }
}

const spot = new THREE.Vector3();
const toScreen = (x: number, y: number, z: number) => {
  spot.set(x, y, z).project(camera);
  return { x: ((spot.x + 1) / 2) * box.w, y: ((1 - spot.y) / 2) * box.h };
};
function setText(el: HTMLElement, text: string) { if (el.textContent !== text) el.textContent = text; }
function drawLabels() {
  const target = board.hintedCar;
  $('finger').hidden = target < 0;
  if (target >= 0) {
    const at = board.position(target), p = toScreen(at.x, 0.8, at.y);
    $('finger').style.transform = `translate(${p.x - 24}px, ${p.y}px)`;
  }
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
    // Пока открыто окно, игра стоит
    if (!document.querySelector('dialog[open]')) {
      board.update(step, rate * WALK);
      if (sorting && (board.calm || !pulled(board.at).length)) sortNow();
    }
    renderer.render(scene, camera);
    drawLabels();
  }
  if (!shown && !sorting && board.status !== 'play' && board.settled) showEnd();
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
if (player) enter(player.name);
else {
  // Уровень виден за окном знакомства, но игрок ещё временный
  player = newPlayer('');
  openLevel(1);
  player = players.current!;
  openHello();
}
const ticker = new Ticker(frame);

// Для автотестов: состояние партии и место машины на экране
Object.assign(window, {
  busGame: {
    get board() { return board; },
    open: openLevel, use: useBonus,
    get player() { return player; },
    pace, sound,
    stats: () => ({ ...renderer.info.render }),
    screenOf(i: number) { const p = board.position(i); const at = toScreen(p.x, 0.3, p.y), page = canvas.getBoundingClientRect(); return { x: at.x + page.left, y: at.y + page.top }; },
  },
});

import type { Step } from './core/bonus';
import { ROWS, type Level } from './core/types';
import { dayOf, give, type Player, type Prize } from './player';

/** Сколько звёзд нужно на одну ступень */
export const STEP = 5;
export const GOLD_GEMS = 10;
/** Звёзды за новый уровень, за повтор и за задание дня */
export const NEW_STARS = 3, REPLAY_STARS = 1, TASK_STARS = 2;
/** Сезон длится четыре недели, первый начался 22 декабря 2026 */
export const SEASON_DAYS = 28;
const FIRST = Date.UTC(2026, 11, 22);
/** Вместо наряда, который уже есть */
const SPARE: Prize = { gems: 3 };

export type Outfit = 'cap' | 'crown';
export type PassPrize = Prize & { outfit?: Outfit };
export interface Pass {
  season: number;
  stars: number;
  gold: boolean;
  /** Сколько ступеней уже забрано на бесплатной и золотой дорожке */
  free: number;
  paid: number;
  /** Задания дня: дата и сколько сделано */
  day: string;
  tally: Tally;
}
export type Tally = Record<TaskId, number>;
export type TaskId = 'wins' | 'cars' | 'people' | 'bonus' | 'fresh';
export interface Task { id: TaskId; goal: number }

const bag = (id: keyof NonNullable<Prize['bag']>, n = 1): PassPrize => ({ bag: { [id]: n } });
export const FREE: PassPrize[] = [
  { coins: 10 }, bag('hint'), { coins: 10 }, { gems: 1 }, { coins: 15 },
  bag('stop'), { coins: 10 }, bag('hint'), { coins: 15 }, { gems: 2 },
  { coins: 15 }, bag('gull'), { coins: 10 }, bag('hint'), { gems: 1 },
  { coins: 20 }, bag('sort'), { coins: 15 }, { gems: 2 }, { outfit: 'cap' },
];
export const GOLD: PassPrize[] = [
  { coins: 20 }, bag('gull'), bag('hint', 2), { coins: 25 }, { gems: 2 },
  bag('sort'), { coins: 30 }, bag('paint'), bag('stop'), { gems: 3 },
  bag('gull'), { coins: 30 }, bag('hint', 2), bag('sort'), { gems: 2 },
  { coins: 40 }, bag('gull'), bag('paint'), { gems: 3 }, { outfit: 'crown' },
];
export const STEPS = FREE.length;

const TASKS: Task[] = [{ id: 'cars', goal: 50 }, { id: 'bonus', goal: 1 }, { id: 'people', goal: 800 }, { id: 'fresh', goal: 1 }];
const empty = (): Tally => ({ wins: 0, cars: 0, people: 0, bonus: 0, fresh: 0 });

/** Номер дня от начала первого сезона по местному календарю игрока */
const dayNumber = (d: Date) => Math.max(0, Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - FIRST) / 864e5));
export const seasonOf = (d: Date) => Math.floor(dayNumber(d) / SEASON_DAYS) + 1;
export const daysLeft = (d: Date) => SEASON_DAYS - (dayNumber(d) % SEASON_DAYS);
export const tasksOf = (d: Date): Task[] => {
  const n = dayNumber(d);
  return [{ id: 'wins', goal: 2 }, TASKS[n % TASKS.length], TASKS[(n + 1) % TASKS.length]];
};
export const newPass = (season: number): Pass => ({ season, stars: 0, gold: false, free: 0, paid: 0, day: '', tally: empty() });

export const stepOf = (p: Pass) => Math.min(STEPS, Math.floor(p.stars / STEP));
export const waiting = (p: Pass) => stepOf(p) - p.free + (p.gold ? stepOf(p) - p.paid : 0);

/** Пропуск на сегодня. Когда начался новый сезон, незабранные награды прошлого сами приходят игроку. */
export function passOf(player: Player, now: Date): Pass {
  const season = seasonOf(now);
  player.pass ??= newPass(season);
  if (season > player.pass.season) {
    claim(player);
    player.pass = newPass(season);
  }
  const { pass } = player, today = dayOf(now);
  // Часы, переведённые назад, не дают сделать задания второй раз
  if (today > pass.day) { pass.day = today; pass.tally = empty(); }
  return pass;
}

/** Забрать всё открытое на обеих дорожках */
export function claim(player: Player): PassPrize {
  const { pass } = player, got: PassPrize = {};
  if (!pass) return got;
  const reached = stepOf(pass);
  const list = [...FREE.slice(pass.free, reached), ...(pass.gold ? GOLD.slice(pass.paid, reached) : [])];
  pass.free = Math.max(pass.free, reached);
  if (pass.gold) pass.paid = Math.max(pass.paid, reached);
  for (const item of list) {
    const fresh = item.outfit && !player.outfits.includes(item.outfit);
    if (fresh) { player.outfits.push(item.outfit!); player.wears = got.outfit = item.outfit; }
    const prize: Prize = item.outfit ? (fresh ? {} : SPARE) : item;
    give(player, prize);
    if (prize.coins) got.coins = (got.coins ?? 0) + prize.coins;
    if (prize.gems) got.gems = (got.gems ?? 0) + prize.gems;
    for (const [id, n] of Object.entries(prize.bag ?? {})) {
      got.bag ??= {};
      got.bag[id as 'hint'] = (got.bag[id as 'hint'] ?? 0) + n;
    }
  }
  return got;
}

export function buyGold(player: Player, now: Date): boolean {
  const pass = passOf(player, now);
  if (pass.gold || player.gems < GOLD_GEMS) return false;
  player.gems -= GOLD_GEMS;
  pass.gold = true;
  return true;
}

/** Победа: звёзды за уровень и за выполненные задания. Считаем только в конце, поэтому перезапуском звёзд не набрать. */
export function earn(player: Player, level: Level, taps: Step[], first: boolean, now: Date): { stars: number; done: Task[] } {
  const pass = passOf(player, now), before = { ...pass.tally }, { tally } = pass;
  tally.wins++;
  tally.cars += level.vehicles.length;
  tally.people += level.vehicles.reduce((n, v) => n + ROWS[v.kind], 0) * 4;
  tally.bonus += taps.filter((t) => typeof t !== 'number').length;
  if (first) tally.fresh++;
  const done = tasksOf(now).filter((t) => before[t.id] < t.goal && tally[t.id] >= t.goal);
  const stars = (first ? NEW_STARS : REPLAY_STARS) + done.length * TASK_STARS;
  pass.stars = Math.min(STEPS * STEP, pass.stars + stars);
  return { stars, done };
}

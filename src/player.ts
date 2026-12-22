import type { Outfit, Pass } from './pass';
import { BONUSES, type BonusId, type Step } from './core/bonus';

export type Bag = Record<BonusId, number>;
export interface Player {
  name: string;
  level: number;
  done: number[];
  /** Ходы на текущем уровне */
  taps: Step[];
  coins: number;
  gems: number;
  bag: Bag;
  /** Бонусы, которые уже открыты и подарены */
  opened: BonusId[];
  /** День последнего подарка и сколько подарков получено */
  giftDay: string;
  gifts: number;
  /** Battle Pass текущего сезона */
  pass?: Pass;
  /** Наряды человечков: какие есть и какой надет */
  outfits: Outfit[];
  wears?: Outfit;
}
export interface Prize { coins?: number; gems?: number; bag?: Partial<Bag> }

/** За первое прохождение уровня, за повторное и алмаз за каждый пятый уровень */
export const REWARD = 10, REPLAY = 2, GEM_EVERY = 5;
export const UNLOCK: Record<BonusId, number> = { hint: 2, stop: 3, gull: 4, sort: 8, paint: 13 };
export const PRICE: Record<BonusId, number> = { hint: 15, stop: 40, gull: 50, sort: 50, paint: 40 };
export const GEM_COINS = 25, KIT_GEMS = 5;
const one = (id: BonusId): Prize => ({ bag: { [id]: 1 } });
/** Подарки за вход. После седьмого круг начинается снова, пропущенный день ничего не сбрасывает. */
export const GIFTS: Prize[] = [{ coins: 10 }, one('hint'), { coins: 20 }, { gems: 1 }, one('stop'), { coins: 30 }, { gems: 2, bag: { gull: 1 } }];

export const newPlayer = (name: string): Player => ({
  name, level: 1, done: [], taps: [], coins: 0, gems: 0, bag: { hint: 0, stop: 0, gull: 0, sort: 0, paint: 0 }, opened: [], giftDay: '', gifts: 0, outfits: [],
});

export function give(p: Player, prize: Prize) {
  p.coins += prize.coins ?? 0;
  p.gems += prize.gems ?? 0;
  for (const id of BONUSES) p.bag[id] += prize.bag?.[id] ?? 0;
}

/** Награда за победу. Возвращает, что начислено. */
export function win(p: Player, level: number): Prize {
  const first = !p.done.includes(level);
  if (first) p.done.push(level);
  p.taps = [];
  const prize: Prize = first ? { coins: REWARD, gems: level % GEM_EVERY ? 0 : 1 } : { coins: REPLAY };
  give(p, prize);
  return prize;
}

/** Бонусы, до которых игрок дошёл, но ещё не получил. По одному каждого в подарок. */
export function open(p: Player): BonusId[] {
  const reached = Math.max(p.level, ...p.done.map((n) => n + 1));
  const fresh = BONUSES.filter((id) => UNLOCK[id] <= reached && !p.opened.includes(id));
  for (const id of fresh) { p.opened.push(id); p.bag[id]++; }
  return fresh;
}

export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const giftReady = (p: Player, today: string) => p.giftDay !== today;
export function takeGift(p: Player, today: string): Prize | null {
  if (!giftReady(p, today)) return null;
  const prize = GIFTS[p.gifts % GIFTS.length];
  p.giftDay = today;
  p.gifts++;
  give(p, prize);
  return prize;
}

export function buy(p: Player, item: BonusId | 'coins' | 'kit'): boolean {
  if (item === 'coins' || item === 'kit') {
    const cost = item === 'coins' ? 1 : KIT_GEMS;
    if (p.gems < cost) return false;
    p.gems -= cost;
    give(p, item === 'coins' ? { coins: GEM_COINS } : { bag: { hint: 1, stop: 1, gull: 1, sort: 1, paint: 1 } });
    return true;
  }
  if (p.coins < PRICE[item]) return false;
  p.coins -= PRICE[item];
  p.bag[item]++;
  return true;
}

const KEY = 'bus-game-4', OLD = 'bus-game-3';
interface Saved { current: string; sound: boolean; players: Record<string, Player> }

/** Игроки этого браузера. Без хранилища игра работает, но после закрытия всё забывает. */
export class Players {
  private data: Saved = { current: '', sound: true, players: {} };
  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      const text = store?.getItem(KEY);
      if (text) Object.assign(this.data, JSON.parse(text));
      else this.data.sound = JSON.parse(store?.getItem(OLD) ?? '{}').sound ?? true;
    } catch { /* запись испорчена, начинаем заново */ }
  }
  get names() { return Object.keys(this.data.players); }
  get current(): Player | null { return Object.hasOwn(this.data.players, this.data.current) ? this.data.players[this.data.current] : null; }
  get sound() { return this.data.sound; }
  set sound(on: boolean) { this.data.sound = on; this.save(); }

  /** Войти под именем. Первый игрок забирает прогресс из прежней версии и монеты за пройденное. */
  enter(name: string): Player {
    const { players } = this.data;
    if (!Object.hasOwn(players, name)) {
      const p = newPlayer(name);
      if (!this.names.length) {
        try {
          const { level = 1, done = [], taps = [] } = JSON.parse(this.store?.getItem(OLD) ?? '{}');
          Object.assign(p, { level, done, taps, coins: done.length * REWARD });
        } catch { /* прежней записи нет */ }
      }
      Object.defineProperty(players, name, { value: p, enumerable: true, configurable: true, writable: true });
    }
    // Игроки прежних версий получают поля, которых тогда ещё не было
    Object.assign(players[name], { ...newPlayer(name), ...players[name] });
    this.data.current = name;
    this.save();
    return players[name];
  }

  save() { try { this.store?.setItem(KEY, JSON.stringify(this.data)); } catch { /* хранилище недоступно */ } }
}

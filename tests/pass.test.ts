import { describe, expect, it } from 'vitest';
import { buyGold, claim, daysLeft, earn, FREE, GOLD, GOLD_GEMS, passOf, SEASON_DAYS, seasonOf, STEP, stepOf, STEPS, tasksOf, waiting } from '../src/pass';
import { newPlayer, Players } from '../src/player';
import type { Level } from '../src/core/types';
import data from '../src/levels.json';

const level = (data as unknown as Level[])[0];
const day = (n: number) => new Date(2026, 11, 22 + n, 13);

describe('Battle Pass', () => {
  it('сезон длится четыре недели', () => {
    expect([seasonOf(day(0)), daysLeft(day(0))]).toEqual([1, SEASON_DAYS]);
    expect([seasonOf(day(27)), daysLeft(day(27))]).toEqual([1, 1]);
    expect([seasonOf(day(28)), daysLeft(day(28))]).toEqual([2, SEASON_DAYS]);
    // Переход на летнее время не сдвигает дни
    expect(daysLeft(day(100))).toBe(SEASON_DAYS - (100 % SEASON_DAYS));
  });

  it('звёзды за уровень и за задания, задание засчитывается один раз в день', () => {
    const p = newPlayer('Аня');
    expect(earn(p, level, [], true, day(0)).stars).toBe(3);
    const second = earn(p, level, [], false, day(0));
    expect(second.done.map((t) => t.id)).toContain('wins');
    expect(earn(p, level, [], false, day(0)).done).toEqual([]);
    passOf(p, day(1));
    expect(p.pass!.tally.wins).toBe(0);
    // Часы назад: вчерашние задания не начинаются заново
    p.pass!.tally.wins = 5;
    expect(passOf(p, day(0)).tally.wins).toBe(5);
  });

  it('три разных задания каждый день', () => {
    for (let n = 0; n < 60; n++) expect(new Set(tasksOf(day(n)).map((t) => t.id)).size).toBe(3);
  });

  it('награды выдаются один раз, золотая дорожка открывает и прошлые ступени', () => {
    const p = newPlayer('Аня');
    passOf(p, day(0)).stars = STEP * 4;
    expect(waiting(p.pass!)).toBe(4);
    expect(claim(p)).toEqual({ coins: 20, gems: 1, bag: { hint: 1 } });
    expect(claim(p)).toEqual({});
    expect(buyGold(p, day(0))).toBe(false);
    p.gems = GOLD_GEMS;
    expect(buyGold(p, day(0))).toBe(true);
    expect(buyGold(p, day(0))).toBe(false);
    expect([p.gems, waiting(p.pass!)]).toEqual([0, 4]);
    expect(claim(p)).toEqual({ coins: 45, bag: { gull: 1, hint: 2 } });
  });

  it('в конце наряды; в следующем сезоне вместо них алмазы', () => {
    const p = newPlayer('Аня');
    Object.assign(passOf(p, day(0)), { stars: STEP * STEPS, gold: true });
    claim(p);
    expect([p.outfits, p.wears]).toEqual([['cap', 'crown'], 'crown']);
    Object.assign(passOf(p, day(28)), { stars: STEP * STEPS, gold: true });
    const gems = [...FREE, ...GOLD].reduce((n, x) => n + (x.gems ?? 0), 0);
    expect(claim(p).gems).toBe(gems + 6);
    expect(p.outfits).toHaveLength(2);
  });

  it('незабранные награды приходят сами, когда сезон закончился', () => {
    const p = newPlayer('Аня');
    passOf(p, day(3)).stars = STEP;
    const next = passOf(p, day(30));
    expect([p.coins, next.season, stepOf(next), next.gold]).toEqual([10, 2, 0, false]);
  });

  it('игрок прежней версии сохраняет монеты и получает пропуск', () => {
    const old = { ...newPlayer('Аня'), coins: 70 } as Partial<ReturnType<typeof newPlayer>>;
    delete old.outfits;
    const box = new Map([['bus-game-4', JSON.stringify({ current: 'Аня', sound: true, players: { Аня: old } })]]);
    const p = new Players({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => void box.set(k, v) }).enter('Аня');
    expect([p.coins, p.outfits]).toEqual([70, []]);
    expect(waiting(passOf(p, day(0)))).toBe(0);
  });
});

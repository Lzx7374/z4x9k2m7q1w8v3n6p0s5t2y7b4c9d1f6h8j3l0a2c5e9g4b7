import type { LevelDef } from './levels';
import { canEnterEvent, saveEventBest, type EventDef } from './event';
import { Game } from './game';

/** Proposed test window. Do not register in LEVELS. */
export const TIDE_TRIAL: EventDef = {
  id: 'event_202701_01', levelId: 'evt_202701_01',
  startAt: '2027-02-05', endAt: '2027-02-19',
};
export const TIDE_LEVEL: LevelDef = {
  id: TIDE_TRIAL.levelId, chapter: -1, index: 1,
  name: '晶潮试航', subtitle: '限时挑战 · 刷新个人最佳',
  size: { cols: 24, rows: 14 }, layout: { kind: 'seed', seed: 701 },
  features: { stubborn: 48, starCore: 14, dazzle: 44, boosts: 5 },
  tiers: [6000, 12000, 18000],
};

/** Reset the generator on each attempt; Game itself does not read layout.seed. */
export function eventRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Recheck at entry/retry. An admitted run can finish after the closing time. */
export function startTideTrial(prologueCleared: boolean, now: Date | number = Date.now()) {
  if (!canEnterEvent(TIDE_TRIAL, prologueCleared, now) || TIDE_LEVEL.layout.kind !== 'seed') return null;
  const game = new Game(eventRandom(TIDE_LEVEL.layout.seed), TIDE_LEVEL);
  return {
    game,
    // T18 supplies the verdict, including the last-frame tie rule.
    finish(cleared: boolean) {
      if (cleared !== true || game.phase !== 'settled' || !game.result || game.breakableRemaining() !== 0) {
        return { status: 'skipped' } as const;
      }
      const best = saveEventBest(TIDE_TRIAL.id, TIDE_LEVEL.id, game.result.score);
      return best === null ? { status: 'unavailable' } as const : { status: 'saved', best } as const;
    },
  };
}

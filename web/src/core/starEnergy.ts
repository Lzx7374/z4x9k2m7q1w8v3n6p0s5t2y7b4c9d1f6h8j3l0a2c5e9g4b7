import { CONFIG } from "./config";

export interface StarEnergy {
  current: number;
  max: number;
  /** 本关开局星能百分比（共鸣结束后回落到这个值） */
  startPercent: number;
  /** >0 表示处于「星潮共鸣」倒计时（秒） */
  overloadRemaining: number;
}

export function createStarEnergy(startPercent: number = CONFIG.starEnergy.startPercent): StarEnergy {
  return {
    current: startPercent,
    max: CONFIG.starEnergy.max,
    startPercent,
    overloadRemaining: 0,
  };
}

/** 增加星能；若恰好蓄满触发星潮共鸣，返回 true（共鸣期间锁定不再增加） */
export function addPower(e: StarEnergy, amount: number): boolean {
  if (e.overloadRemaining > 0 || amount <= 0) return false;
  const before = e.current;
  e.current = Math.min(e.max, e.current + amount);
  if (before < e.max && e.current >= e.max) {
    e.overloadRemaining = CONFIG.overload.duration;
    return true;
  }
  return false;
}

export interface EnergyTick {
  /** 星能归零（需要结算） */
  zeroed: boolean;
  /** 星潮共鸣刚结束（星能已回到本关开局值） */
  resonanceEnded: boolean;
}

/** 每帧推进星能：共鸣期间只走倒计时，结束后回落到开局值；平时按速率衰减 */
export function tickStarEnergy(e: StarEnergy, dt: number): EnergyTick {
  if (e.overloadRemaining > 0) {
    e.overloadRemaining = Math.max(0, e.overloadRemaining - dt);
    if (e.overloadRemaining <= 0) {
      e.current = e.startPercent;
      return { zeroed: false, resonanceEnded: true };
    }
    return { zeroed: false, resonanceEnded: false };
  }
  e.current = Math.max(0, e.current - CONFIG.starEnergy.drainPerSec * dt);
  return { zeroed: e.current <= 0, resonanceEnded: false };
}

export function isOverload(e: StarEnergy): boolean {
  return e.overloadRemaining > 0;
}



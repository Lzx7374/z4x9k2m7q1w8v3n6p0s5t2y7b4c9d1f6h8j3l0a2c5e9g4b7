import { CONFIG } from "./config";

/** 已达标档位数 0..tiers.length（不传 tiers 用全局默认） */
export function tiersReached(score: number, tiers: readonly number[] = CONFIG.tiers): number {
  let n = 0;
  for (const t of tiers) if (score >= t) n++;
  return n;
}

/** 是否达到最高档（用于档位展示；结算只能在清空可打碎方块或星能归零时自动触发） */
export function reachedMax(score: number, tiers: readonly number[] = CONFIG.tiers): boolean {
  return score >= tiers[tiers.length - 1];
}



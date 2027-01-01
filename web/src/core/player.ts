import { CONFIG } from "./config";
import type { Vec2 } from "./types";

export interface Player {
  x: number;
  y: number;
  facing: Vec2;
  purifyLevel: 1 | 2 | 3;
  destroyedCount: number;
  /** 环扫光波充能（0..maxCharges） */
  sweepCharges: number;
  /** 距下次充能的剩余秒 */
  sweepRecharge: number;
  /** 光刃突进剩余冷却秒 */
  dashCooldown: number;
  dashActive: boolean;
  dashTime: number;
  dashDir: Vec2;
}

export function createPlayer(cx: number, cy: number): Player {
  return {
    x: cx,
    y: cy,
    facing: { x: 1, y: 0 },
    purifyLevel: 1,
    destroyedCount: 0,
    sweepCharges: CONFIG.sweep.maxCharges,
    sweepRecharge: 0,
    dashCooldown: 0,
    dashActive: false,
    dashTime: 0,
    dashDir: { x: 1, y: 0 },
  };
}

/** 破坏一块后更新净化等级 */
export function onDestroyed(p: Player): void {
  p.destroyedCount++;
  const [l2, l3] = CONFIG.purify.levelUpBlocks;
  if (p.destroyedCount >= l3) p.purifyLevel = 3;
  else if (p.destroyedCount >= l2) p.purifyLevel = 2;
}



/**
 * 核心类型定义（引擎无关，双端共享）。
 */

/** 浊晶硬度等级：轻/中/重，对应净化等级 1/2/3 */
export type Turbidity = 1 | 2 | 3;

/** 方块类别 */
export type BlockKind =
  | "light" // 轻浊晶（硬度 1，最浅色）
  | "medium" // 中浊晶（硬度 2，棕色）
  | "heavy" // 重浊晶（硬度 3，深色）
  | "dazzle" // 虹彩晶（彩色渐变，低硬度高分；自然刷新或临时转化）
  | "starCore" // 星谜核（原问号方块，星形模型；打碎触发 3×3 虹彩晶化 5 秒）
  | "stubborn"; // 固核浊晶（灰色石纹，绝对硬度；仅能被星谜核 3×3 转化后打碎）

/** 增益道具（净化增幅）：当前关卡内生效 */
export type BuffId = "drill" | "gearbox" | "widen" | "spinSpeed" | "torque";

export interface Vec2 {
  x: number;
  y: number;
}

export interface BlockDef {
  id: string;
  kind: BlockKind;
  /** 需要达到的净化等级才能粉碎（临时虹彩晶恒为 1） */
  hardness: Turbidity;
  score: number;
  /** 兼容保留字段（当前星能按得分增长，不直接使用） */
  power: number;
  col: number;
  row: number;
  /** 撞碎进度 0..1（离开后保留，下次继续撞） */
  crush: number;
  /** 撞击特效阶段 0..3（25%/50%/75% 各触发一次撞击反馈） */
  crushStage?: number;
  /** 固核浊晶：任何普通手段不可破坏 */
  indestructible?: boolean;
  /** 临时转化（虹彩晶化）到期时间（游戏时间秒）；到期后变回 tempOriginal */
  tempUntil?: number;
  /** 临时转化前的原始方块；null 表示原本是空格 */
  tempOriginal?: BlockDef | null;
}

/** 场地上的增益拾取物 */
export interface BoostItem {
  id: string;
  buff: BuffId;
  col: number;
  row: number;
  /** 世界像素坐标（格子中心） */
  x: number;
  y: number;
}

/** HUD 提示消息 */
export interface Toast {
  text: string;
  ttl: number;
}

/** 两个主动操作：清扫（左键·充能）、冲刺（右键·冷却） */
export type SkillId = "sweep" | "dash";

export type GamePhase = "playing" | "settled";

export interface GameResult {
  score: number;
  /** 达标的档位数 0..3 */
  tiersReached: number;
  timeSec: number;
}

/** 表现层语义事件（核心只发事件，渲染/HUD/音效各自消费，不反向依赖） */
export type FxEvent =
  | { type: "block-destroyed"; col: number; row: number; kind: BlockKind; score: number }
  | { type: "crush-hit"; col: number; row: number; kind: BlockKind; stage: number }
  | { type: "sweep"; col: number; row: number; radius: number; charges: number }
  | { type: "sweep-denied"; col: number; row: number }
  | { type: "dash-start"; col: number; row: number; dir: Vec2 }
  | { type: "dash-end"; col: number; row: number; dir: Vec2 }
  | { type: "dash-denied" }
  | { type: "boost-picked"; col: number; row: number; buff: BuffId }
  | { type: "star-core"; col: number; row: number; radius: number }
  | { type: "resonance-start" }
  | { type: "resonance-end" };



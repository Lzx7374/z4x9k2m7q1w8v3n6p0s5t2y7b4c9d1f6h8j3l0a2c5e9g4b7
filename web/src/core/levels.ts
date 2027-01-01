/**
 * 关卡定义与章节数据。
 * 布局两种模式：grid（手绘字符矩阵，行列数由 size 决定）与 seed（种子随机，按本关 size 生成）。
 * 每一关都是满密集铺场：除出生点 3×3 与净化增幅格为空外，其余格子全部有方块。
 */

export interface LevelSize {
  cols: number;
  rows: number;
}

export interface LevelFeatures {
  /** 固核浊晶总格数 */
  stubborn: number;
  /** 固核浊晶各段长度（不填则按每段 ≤3 自动拆分） */
  stubbornSegments?: number[];
  /** 星谜核数量 */
  starCore: number;
  /** 自然刷新虹彩晶数量 */
  dazzle: number;
  /** 净化增幅拾取物数量 */
  boosts: number;
}

export type LevelLayout =
  | { kind: "grid"; rows: string[] }
  | { kind: "seed"; seed: number };

export type TutorialStepId =
  | "move"
  | "crush"
  | "sweep"
  | "dash"
  | "boost"
  | "star"
  | "resonance"
  | "settle";

export interface TutorialStepDef {
  id: TutorialStepId;
  text: string;
  /** 触控设备专用文案（不填沿用 text） */
  touchText?: string;
}

export interface LevelDef {
  id: string;
  /** 0 = 序章，1 = 第一章 … */
  chapter: number;
  /** 章节内序号（从 1 开始；序章为 0） */
  index: number;
  name: string;
  subtitle?: string;
  /** 本关场地尺寸（不填用 CONFIG.field.cols / rows 默认 15×9） */
  size?: LevelSize;
  layout: LevelLayout;
  features?: Partial<LevelFeatures>;
  /** 本关三档目标（不填用 CONFIG.tiers） */
  tiers?: [number, number, number];
  /** 本关开局星能百分比（不填用 CONFIG.starEnergy.startPercent） */
  startEnergy?: number;
  /** 教学步骤（填写后进入教学关） */
  tutorial?: TutorialStepDef[];
  /** 章节收尾剧情触发标记（1-6/2-6/3-6/4-6） */
  bossSlot?: boolean;
  /** 章末首领配置：存在则启用可玩首领战（T28 首发仅 1-6 配置） */
  boss?: {
    maxHp?: number;
    idleSec?: number;
    warnSec?: number;
    strikeDamagePct?: number;
  };
}

/** 序章教学 8 步：移动 → 撞碎 → 环扫光波 → 光刃突进 → 增幅 → 星谜核 → 共鸣 → 结算 */
export const TUTORIAL_STEPS: TutorialStepDef[] = [
  { id: "move", text: "移动：WASD / 方向键，走几步", touchText: "移动：按住左半屏拖动摇杆，走几步" },
  { id: "crush", text: "正对前方方块顶住它，把方块撞碎", touchText: "正对前方方块顶住它，把方块撞碎" },
  { id: "sweep", text: "环扫光波：按鼠标左键", touchText: "环扫光波：点右下角技能按钮" },
  { id: "dash", text: "光刃突进：按鼠标右键", touchText: "光刃突进：点右下角技能按钮" },
  { id: "boost", text: "走到发光晶体旁，拾取净化增幅", touchText: "走到发光晶体旁，拾取净化增幅" },
  { id: "star", text: "撞碎金色星谜核，触发 3×3 虹彩晶化", touchText: "撞碎金色星谜核，触发 3×3 虹彩晶化" },
  { id: "resonance", text: "继续破坏把星能充满，进入星潮共鸣", touchText: "继续破坏把星能充满，进入星潮共鸣" },
  { id: "settle", text: "把场上所有可打碎方块全部撞碎，自动结算" },
];

/**
 * 手绘 12×8（满密集：只有出生点 3×3 与 4 个增幅格 B 为空）
 * '.'空 '#'固核浊晶 'S'星谜核 'D'虹彩晶 'L'轻 'M'中 'H'重 'B'净化增幅
 * 出生点中心 (col 6, row 4)，保护格为 col 5–7、row 3–5。
 */
const TUTORIAL_ROWS = [
  "#LDLMMDLMSL#",
  "LMDLBLDLBMDL",
  "SLMLDMSLMHLS",
  "DLMLM...MMLD",
  "MDSLB...BDLM",
  "HLMLL...SLHM",
  "SLMLDMSLMHLS",
  "#LDLMSDLMML#",
];

const TUTORIAL_LEVEL: LevelDef = {
  id: "prologue",
  chapter: 0,
  index: 0,
  name: "序章 · 启航",
  subtitle: "教学 · 学会环扫光波与光刃突进",
  size: { cols: 12, rows: 8 },
  layout: { kind: "grid", rows: TUTORIAL_ROWS },
  tiers: [700, 1400, 2100],
  startEnergy: 95,
  tutorial: TUTORIAL_STEPS,
};

/** 第一章「雾蚀航道」6 关；第 6 关为首发章末首领关「雾噬巢心」（T28）。 */
const CHAPTER1_LEVELS: LevelDef[] = [
  {
    id: "1-1",
    chapter: 1,
    index: 1,
    name: "雾蚀航道 · 初入雾带",
    subtitle: "熟悉撞碎节奏与增幅拾取",
    size: { cols: 14, rows: 9 },
    layout: { kind: "seed", seed: 101 },
    features: { stubborn: 18, starCore: 8, dazzle: 20, boosts: 4 },
    tiers: [2000, 4000, 6000],
  },
  {
    id: "1-2",
    chapter: 1,
    index: 2,
    name: "雾蚀航道 · 蚀晶回廊",
    subtitle: "星谜核与虹彩晶开始密集",
    size: { cols: 16, rows: 10 },
    layout: { kind: "seed", seed: 202 },
    features: { stubborn: 24, starCore: 10, dazzle: 26, boosts: 4 },
    tiers: [2500, 5000, 7500],
  },
  {
    id: "1-3",
    chapter: 1,
    index: 3,
    name: "雾蚀航道 · 断壁夹道",
    subtitle: "固核浊晶墙增多，学会绕行",
    size: { cols: 18, rows: 11 },
    layout: { kind: "seed", seed: 303 },
    features: { stubborn: 30, starCore: 12, dazzle: 32, boosts: 4 },
    tiers: [3000, 6000, 9000],
  },
  {
    id: "1-4",
    chapter: 1,
    index: 4,
    name: "雾蚀航道 · 晶潮涌动",
    subtitle: "虹彩晶更多，冲击高分档",
    size: { cols: 20, rows: 12 },
    layout: { kind: "seed", seed: 404 },
    features: { stubborn: 36, starCore: 14, dazzle: 38, boosts: 4 },
    tiers: [3500, 7000, 10500],
  },
  {
    id: "1-5",
    chapter: 1,
    index: 5,
    name: "雾蚀航道 · 晶门前哨",
    subtitle: "章节末战前的高密度综合航道",
    size: { cols: 22, rows: 13 },
    layout: { kind: "seed", seed: 505 },
    features: { stubborn: 42, starCore: 16, dazzle: 44, boosts: 4 },
    tiers: [4000, 8000, 12000],
  },
  {
    id: "1-6",
    chapter: 1,
    index: 6,
    name: "雾蚀航道 · 雾噬巢心",
    subtitle: "章末首领 · 躲开雾蚀脉冲，用环扫与突进击破巢心",
    size: { cols: 24, rows: 14 },
    layout: { kind: "seed", seed: 606 },
    features: { stubborn: 48, starCore: 18, dazzle: 48, boosts: 5 },
    tiers: [4500, 9000, 13500],
    bossSlot: true,
    boss: { maxHp: 4, idleSec: 3.2, warnSec: 1.8, strikeDamagePct: 16 },
  },
];

/** 第二章「晶爆回廊」：密集星谜核与连锁爆晶主题。当前先落地可运行的关卡数据，连锁爆晶规则随后接入。 */
const CHAPTER2_LEVELS: LevelDef[] = [
  { id: "2-1", chapter: 2, index: 1, name: "晶爆回廊 · 共鸣入口", subtitle: "认识晶爆区与连锁路线", size: { cols: 20, rows: 12 }, layout: { kind: "seed", seed: 201 }, features: { stubborn: 32, starCore: 10, dazzle: 28, boosts: 4 }, tiers: [3500, 7000, 10500] },
  { id: "2-2", chapter: 2, index: 2, name: "晶爆回廊 · 双脉交汇", subtitle: "利用通道连通多个晶簇", size: { cols: 22, rows: 13 }, layout: { kind: "seed", seed: 202 }, features: { stubborn: 38, starCore: 12, dazzle: 34, boosts: 4 }, tiers: [4000, 8000, 12000] },
  { id: "2-3", chapter: 2, index: 3, name: "晶爆回廊 · 秘辉回声", subtitle: "增加高价值晶体的搜寻与规划", size: { cols: 24, rows: 14 }, layout: { kind: "seed", seed: 203 }, features: { stubborn: 44, starCore: 14, dazzle: 40, boosts: 5 }, tiers: [5000, 10000, 15000] },
  { id: "2-4", chapter: 2, index: 4, name: "晶爆回廊 · 茧室试探", subtitle: "混合高价值目标与高硬度晶簇", size: { cols: 26, rows: 15 }, layout: { kind: "seed", seed: 204 }, features: { stubborn: 50, starCore: 16, dazzle: 46, boosts: 5 }, tiers: [5500, 11000, 16500] },
  { id: "2-5", chapter: 2, index: 5, name: "晶爆回廊 · 交错脉冲", subtitle: "综合路线规划与连续环扫光波", size: { cols: 28, rows: 16 }, layout: { kind: "seed", seed: 205 }, features: { stubborn: 56, starCore: 18, dazzle: 52, boosts: 6 }, tiers: [6500, 13000, 19500] },
  { id: "2-6", chapter: 2, index: 6, name: "晶爆回廊 · 回响之心", subtitle: "章节 Boss 关 · Boss 战逻辑待接入", size: { cols: 30, rows: 17 }, layout: { kind: "seed", seed: 206 }, features: { stubborn: 62, starCore: 20, dazzle: 58, boosts: 6 }, tiers: [7000, 14000, 21000], bossSlot: true },
];

/** 第三章「坠星环礁」：落尘预警、危险区域与动态场地主题，专属事件逻辑随后接入。 */
const CHAPTER3_LEVELS: LevelDef[] = [
  { id: "3-1", chapter: 3, index: 1, name: "坠星环礁 · 初见陨屑", subtitle: "为动态危险区预留走位空间", size: { cols: 22, rows: 13 }, layout: { kind: "seed", seed: 301 }, features: { stubborn: 40, starCore: 12, dazzle: 34, boosts: 5 }, tiers: [4500, 9000, 13500] },
  { id: "3-2", chapter: 3, index: 2, name: "坠星环礁 · 裂隙边界", subtitle: "增加狭道与高风险绕行路线", size: { cols: 24, rows: 14 }, layout: { kind: "seed", seed: 302 }, features: { stubborn: 46, starCore: 14, dazzle: 40, boosts: 5 }, tiers: [5500, 11000, 16500] },
  { id: "3-3", chapter: 3, index: 3, name: "坠星环礁 · 星雨航线", subtitle: "综合障碍密度与落点躲避", size: { cols: 26, rows: 15 }, layout: { kind: "seed", seed: 303 }, features: { stubborn: 52, starCore: 16, dazzle: 46, boosts: 6 }, tiers: [6000, 12000, 18000] },
  { id: "3-4", chapter: 3, index: 4, name: "坠星环礁 · 破碎天井", subtitle: "扩大场地并加长连续通道", size: { cols: 28, rows: 16 }, layout: { kind: "seed", seed: 304 }, features: { stubborn: 58, starCore: 18, dazzle: 52, boosts: 6 }, tiers: [7000, 14000, 21000] },
  { id: "3-5", chapter: 3, index: 5, name: "坠星环礁 · 失重回环", subtitle: "高密度障碍与多路绕行综合挑战", size: { cols: 30, rows: 17 }, layout: { kind: "seed", seed: 305 }, features: { stubborn: 64, starCore: 20, dazzle: 58, boosts: 6 }, tiers: [8000, 16000, 24000] },
  { id: "3-6", chapter: 3, index: 6, name: "坠星环礁 · 陨落之核", subtitle: "章节 Boss 关 · Boss 战逻辑待接入", size: { cols: 32, rows: 18 }, layout: { kind: "seed", seed: 306 }, features: { stubborn: 70, starCore: 22, dazzle: 64, boosts: 7 }, tiers: [8500, 17000, 25500], bossSlot: true },
];

/** 第四章「蚀星之潮」：综合终章。 */
const CHAPTER4_LEVELS: LevelDef[] = [
  { id: "4-1", chapter: 4, index: 1, name: "蚀星之潮 · 暗潮初现", subtitle: "综合前序章节机制的起点", size: { cols: 24, rows: 14 }, layout: { kind: "seed", seed: 401 }, features: { stubborn: 48, starCore: 14, dazzle: 42, boosts: 5 }, tiers: [5500, 11000, 16500] },
  { id: "4-2", chapter: 4, index: 2, name: "蚀星之潮 · 双潮叠涌", subtitle: "高硬度晶簇与高分目标并存", size: { cols: 26, rows: 15 }, layout: { kind: "seed", seed: 402 }, features: { stubborn: 56, starCore: 16, dazzle: 48, boosts: 6 }, tiers: [6500, 13000, 19500] },
  { id: "4-3", chapter: 4, index: 3, name: "蚀星之潮 · 断航星环", subtitle: "多层障碍与狭窄通道组合", size: { cols: 28, rows: 16 }, layout: { kind: "seed", seed: 403 }, features: { stubborn: 64, starCore: 18, dazzle: 54, boosts: 6 }, tiers: [7500, 15000, 22500] },
  { id: "4-4", chapter: 4, index: 4, name: "蚀星之潮 · 晶蚀风眼", subtitle: "高密度综合挑战", size: { cols: 30, rows: 17 }, layout: { kind: "seed", seed: 404 }, features: { stubborn: 72, starCore: 20, dazzle: 60, boosts: 7 }, tiers: [8500, 17000, 25500] },
  { id: "4-5", chapter: 4, index: 5, name: "蚀星之潮 · 终航前线", subtitle: "终战前的极限突进", size: { cols: 32, rows: 18 }, layout: { kind: "seed", seed: 405 }, features: { stubborn: 80, starCore: 22, dazzle: 66, boosts: 7 }, tiers: [9500, 19000, 28500] },
  { id: "4-6", chapter: 4, index: 6, name: "蚀星之潮 · 终焉", subtitle: "终章 Boss 关 · Boss 战逻辑待接入", size: { cols: 34, rows: 19 }, layout: { kind: "seed", seed: 406 }, features: { stubborn: 88, starCore: 24, dazzle: 72, boosts: 8 }, tiers: [10500, 21000, 31500], bossSlot: true },
];

/** 24 个正式关卡按章节顺序排列，教学序章单独计数。仅 1-6 已接入可玩首领（T28），其余章末关暂为关卡数据与选关入口。 */
export const CAMPAIGN_LEVELS: LevelDef[] = [
  ...CHAPTER1_LEVELS,
  ...CHAPTER2_LEVELS,
  ...CHAPTER3_LEVELS,
  ...CHAPTER4_LEVELS,
];

/** 全部关卡（按解锁顺序）：1 个教学序章 + 24 个正式关卡。 */
export const LEVELS: LevelDef[] = [TUTORIAL_LEVEL, ...CAMPAIGN_LEVELS];

/** 最短命名：带章节的显示名 */
export function levelDisplayName(lv: LevelDef): string {
  return lv.name;
}

/** 取关卡场地尺寸：关卡未指定时用全局默认 15×9 */
export function levelSize(level?: LevelDef): LevelSize {
  if (level?.size) return level.size;
  return { cols: 15, rows: 9 };
}



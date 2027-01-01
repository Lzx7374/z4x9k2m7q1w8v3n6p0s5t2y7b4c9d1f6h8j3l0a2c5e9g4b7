/**
 * 集中数值配置（按视频核对后的初版，待试玩调参）。
 */
export const CONFIG = {
  field: { cols: 15, rows: 9, cell: 64 },
  player: { speed: 420, radius: 20 },
  /** 星能条：开局 50%，每秒下降 0.4，按得分 +0.01%/分（100 分 = +1%） */
  starEnergy: { max: 100, startPercent: 50, drainPerSec: 0.4, gainPerPoint: 0.01 },
  /** 星潮共鸣：满条持续 10 秒 */
  overload: { duration: 10 },
  /** 累计破坏块数达到阈值升级净化等级 */
  purify: { levelUpBlocks: [8, 20] },
  blocks: {
    light: { score: 10, hardness: 1 as const, power: 0 },
    medium: { score: 20, hardness: 2 as const, power: 0 },
    heavy: { score: 40, hardness: 3 as const, power: 0 },
    /** 虹彩晶：彩色渐变，低硬度、150 分 */
    dazzle: { score: 150, hardness: 1 as const, power: 0 },
    /** 星谜核：星形，打碎触发 3×3 虹彩晶化 */
    starCore: { score: 30, hardness: 1 as const, power: 0 },
    /** 固核浊晶：灰色石纹，不可破坏 */
    stubborn: { score: 0, hardness: 3 as const, power: 0 },
  },
  /**
   * 撞碎耗时（秒，无任何增益时）按方块种类区分：
   * - 虹彩晶：一碰就碎（≤0.3s）
   * - 轻 / 中 / 重：梯度明显，最硬 2.2s（≤2.5s）
   */
  crush: {
    byKind: {
      dazzle: 0.1,
      light: 0.55,
      medium: 1.15,
      heavy: 1.9,
      starCore: 0.5,
      stubborn: Number.POSITIVE_INFINITY,
    },
    /** 每破坏一块，基础耗时减少对应值，达到每类下限后不再缩短。 */
    reductionPerDestroyed: { dazzle: 0.001, light: 0.004, medium: 0.008, heavy: 0.012, starCore: 0.004 },
    minimumByKind: { dazzle: 0.045, light: 0.18, medium: 0.38, heavy: 0.65, starCore: 0.16 },
    /** 光刃突进单独设绝对下限，避免后期乘算后完全无反馈。 */
    dashMinimum: 0.035,
  },
  /** 环扫光波（左键）：九宫格，充能 */
  sweep: { maxCharges: 3, rechargeSec: 4 },
  /** 光刃突进（右键）：冷却，向前突进；撞碎耗时 = 普通撞碎耗时 × dashFactor（很快但非秒碎） */
  dash: { cooldown: 5.0, distance: 9, duration: 0.18, dashFactor: 0.025 },
  /** 三档目标（阶段 1 校准：满盘总收益约 13k–15k，最高档需清掉约八成以上） */
  tiers: [4000, 8000, 12000],
  /** 剩余普通格子生成权重：浅黄 52% / 棕 36% / 深褐 12% */
  ordinaryWeights: { light: 0.52, medium: 0.36, heavy: 0.12 },
  /** 初始生成配比（15×9 = 135 格） */
  features: {
    /** 固核浊晶：26 格，按 9 段墙布置（3×8 + 2 = 26） */
    stubborn: 26,
    stubbornSegments: [3, 3, 3, 3, 3, 3, 3, 3, 2],
    /** 星谜核：9 个（3×3 分区各放 1 个，约每 12–15 格 1 个） */
    starCore: 9,
    /** 自然刷新的虹彩晶：22 个（约每 6 格 1 个） */
    dazzle: 22,
    /** 净化增幅拾取物：4 个 */
    boosts: 4,
  },
  /** 星谜核：以它为中心 3×3（半径 1）虹彩晶化 5 秒 */
  starCore: { radius: 1, duration: 5 },
  /** 净化增幅（挖挖增益）定义：当前关卡有效，可叠 2 级 */
  buff: {
    pickupRadius: 26,
    defs: {
      drill: { name: "潮汐脉冲器", desc: "环扫光波充能速度加快", maxLevel: 2, factor: 0.7 },
      gearbox: { name: "折跃线圈", desc: "光刃突进冷却缩短", maxLevel: 2, factor: 0.7 },
      widen: { name: "棱镜扩幅器", desc: "光刃突进作用范围加宽", maxLevel: 2, step: 18 },
      spinSpeed: { name: "星环蓄能匣", desc: "环扫光波充能上限 +1", maxLevel: 2, step: 1 },
      torque: { name: "共振环刃", desc: "环扫光波范围扩大一圈", maxLevel: 2, step: 1 },
    },
  },
  /**
   * 章末首领「雾噬巢心」（首发仅 1-6 启用，见 levels.ts 的 boss 字段）。
   * 预警→落点循环；玩家用已教学技能（环扫光波/光刃突进/星谜核波及）反制扣 HP。
   * 预警同时给地面危险区、HUD 文字与音效提示，不单靠颜色，满足静音/低画质/色觉差异可操作。
   */
  boss: {
    maxHp: 4,
    /** 待机蓄力时长（秒） */
    idleSec: 3.2,
    /** 预警到落点的反应窗口（秒） */
    warnSec: 1.8,
    /** 危险区半径（1 = 3×3） */
    strikeRadius: 1,
    /** 命中玩家扣除的星能（占满值百分比） */
    strikeDamagePct: 16,
    /** 成功闪避的奖励分 */
    dodgeBonus: 120,
    /** 击败首领的奖励分 */
    defeatBonus: 800,
    /** 受击冷却（秒），避免单次技能连扣多血 */
    hitCooldown: 0.55,
    /** 反制命中距离（格，玩家到首领核心的欧氏距离上限） */
    counterRangeCols: 2.4,
    /** 首领核心固定格（列取中线，行靠近顶部），满密集场地中此 3×3 清空作巢心空腔 */
    rowFromTop: 1,
  },
} as const;



import { CONFIG } from "./config";
import * as grid from "./grid";
import type { Field } from "./grid";
import * as energy from "./starEnergy";
import { tiersReached } from "./scoring";
import { createPlayer, onDestroyed } from "./player";
import type { Player } from "./player";
import type { LevelDef } from "./levels";
import { levelSize } from "./levels";
import type { BlockDef, BossState, BoostItem, BuffId, FxEvent, GamePhase, GameResult, SettleReason, Toast } from "./types";

export interface TickInput {
  moveX: number;
  moveY: number;
}

export interface ActionOutcome {
  destroyed: BlockDef[];
  scoreGain: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export class Game {
  field: Field;
  player: Player;
  /** 本关场地尺寸（随关卡变化） */
  readonly cols: number;
  readonly rows: number;
  energy: energy.StarEnergy;
  /** 本关三档目标 */
  readonly tiers: readonly number[];
  /** 当前关卡定义（未传入时使用全局默认配置） */
  readonly level?: LevelDef;
  score = 0;
  time = 0;
  phase: GamePhase = "playing";
  result: GameResult | null = null;
  /** 已获得的净化增幅等级（当前关卡内有效） */
  buffs: Record<BuffId, number> = {
    drill: 0,
    gearbox: 0,
    widen: 0,
    spinSpeed: 0,
    torque: 0,
  };
  /** 场地上尚未拾取的净化增幅道具 */
  boosts: BoostItem[];
  /** HUD 提示消息队列 */
  toasts: Toast[] = [];
  /** 语义事件队列（供渲染层 / HUD / 音效消费） */
  private events: FxEvent[] = [];
  /** 章末首领状态（仅配置了 boss 的关卡启用，首发 1-6） */
  boss: BossState | null = null;

  constructor(private rng: () => number = Math.random, level?: LevelDef) {
    this.level = level;
    const sz = levelSize(level);
    this.cols = sz.cols;
    this.rows = sz.rows;
    this.tiers = level?.tiers ?? CONFIG.tiers;
    this.energy = energy.createStarEnergy(level?.startEnergy ?? CONFIG.starEnergy.startPercent);
    const cell = CONFIG.field.cell;
    // 出生在出生点中心格（3×3 保护区的正中心）
    const sc = Math.floor(this.cols / 2);
    const sr = Math.floor(this.rows / 2);
    this.player = createPlayer((sc + 0.5) * cell, (sr + 0.5) * cell);
    const gen = grid.generateField(this.rng, level);
    this.field = gen.field;
    this.boosts = gen.boosts;
    if (level?.boss) this.initBoss(level.boss);
  }

  /** 初始化章末首领，并在核心周围清出 3×3「巢心空腔」（只增可达格，不破坏连通性） */
  private initBoss(cfg: NonNullable<LevelDef["boss"]>): void {
    const cell = CONFIG.field.cell;
    const col = Math.floor(this.cols / 2);
    const row = Math.min(CONFIG.boss.rowFromTop, Math.max(1, this.rows - 2));
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        grid.destroyAt(this.field, col + dc, row + dr);
      }
    }
    this.boosts = this.boosts.filter(
      (b) => !(Math.abs(b.col - col) <= 1 && Math.abs(b.row - row) <= 1),
    );
    const maxHp = cfg.maxHp ?? CONFIG.boss.maxHp;
    this.boss = {
      col,
      row,
      x: (col + 0.5) * cell,
      y: (row + 0.5) * cell,
      hp: maxHp,
      maxHp,
      phase: "idle",
      timer: cfg.idleSec ?? CONFIG.boss.idleSec,
      targetCol: col,
      targetRow: row,
      radius: CONFIG.boss.strikeRadius,
      hitCooldown: 0,
    };
  }

  tick(dt: number, input: TickInput): void {
    if (this.phase !== "playing") return;
    this.time += dt;
    this.tickTemps();
    // 兜底脱困：若因任何原因玩家与方块重叠（旧状态/异常生成），先推到最近的可站立位置，
    // 避免二分移动检测在“已碰撞”状态下把所有方向都判为不可移动而永久卡死。
    this.resolveOverlap();

    const p = this.player;
    const cell = CONFIG.field.cell;

    if (p.dashActive) {
      p.dashTime -= dt;
      const sp = (CONFIG.dash.distance * cell) / CONFIG.dash.duration;
      if (p.dashDir.x !== 0) this.moveAxis("x", p.dashDir.x * sp * dt);
      if (p.dashDir.y !== 0) this.moveAxis("y", p.dashDir.y * sp * dt);
      this.tickCrush(dt, true);
      // 光刃突进穿过首领核心 → 反制扣血
      if (this.playerHitsBoss(CONFIG.boss.counterRangeCols)) this.damageBoss();
      if (p.dashTime <= 0) {
        p.dashActive = false;
        p.dashTime = 0;
        this.events.push({
          type: "dash-end",
          col: Math.floor(p.x / cell),
          row: Math.floor(p.y / cell),
          dir: { x: p.dashDir.x, y: p.dashDir.y },
        });
      }
    } else if (input.moveX !== 0 || input.moveY !== 0) {
      const len = Math.hypot(input.moveX, input.moveY);
      const nx = input.moveX / len;
      const ny = input.moveY / len;
      p.facing = { x: nx, y: ny };
      // 分轴移动：撞到方块即停在接触边缘（碰撞体积）
      const step = CONFIG.player.speed * dt;
      if (nx !== 0) this.moveAxis("x", nx * step);
      if (ny !== 0) this.moveAxis("y", ny * step);
      this.tickCrush(dt);
    } else {
      this.tickCrush(dt);
    }

    const half = cell / 2;
    p.x = clamp(p.x, half, this.cols * cell - half);
    p.y = clamp(p.y, half, this.rows * cell - half);

    // 触碰净化增幅道具 → 获得随机/指定能力提升（当前关卡有效）
    const pickR = CONFIG.player.radius + CONFIG.buff.pickupRadius;
    for (let i = this.boosts.length - 1; i >= 0; i--) {
      const item = this.boosts[i];
      const dx = p.x - item.x;
      const dy = p.y - item.y;
      if (dx * dx + dy * dy <= pickR * pickR) {
        this.boosts.splice(i, 1);
        this.events.push({ type: "boost-picked", col: item.col, row: item.row, buff: item.buff });
        this.applyBuff(item.buff);
      }
    }

    const ov = this.energy.overloadRemaining > 0;
    if (ov) {
      // 星潮共鸣期间：技能无冷却
      p.dashCooldown = 0;
      p.sweepCharges = this.sweepMaxCharges();
      p.sweepRecharge = 0;
    } else {
      p.dashCooldown = Math.max(0, p.dashCooldown - dt);
      if (p.sweepCharges < this.sweepMaxCharges()) {
        if (p.sweepRecharge <= 0) p.sweepRecharge = this.sweepRechargeSec();
        p.sweepRecharge -= dt;
        if (p.sweepRecharge <= 0) {
          p.sweepCharges++;
          p.sweepRecharge = p.sweepCharges < this.sweepMaxCharges() ? this.sweepRechargeSec() : 0;
        }
      }
    }

    for (const t of this.toasts) t.ttl -= dt;
    if (this.toasts.length > 0) this.toasts = this.toasts.filter((t) => t.ttl > 0);

    const et = energy.tickStarEnergy(this.energy, dt);
    if (et.resonanceEnded) this.events.push({ type: "resonance-end" });
    if (this.phase === "playing") this.tickBoss(dt);
    if (this.energy.current <= 0) this.settle("energyZero");
    // 全部可打碎方块清空 → 自动结算；首领关由 settleIfCleared 内部守卫排除，须击败首领
    this.settleIfCleared();
  }

  /** 章末首领状态机：待机蓄力 → 预警 → 落点判定（命中扣星能 / 闪避加分）→ 回到待机 */
  private tickBoss(dt: number): void {
    const b = this.boss;
    if (!b || b.phase === "defeated") return;
    b.hitCooldown = Math.max(0, b.hitCooldown - dt);
    const cfg = this.level?.boss;
    const idleSec = cfg?.idleSec ?? CONFIG.boss.idleSec;
    const warnSec = cfg?.warnSec ?? CONFIG.boss.warnSec;
    b.timer -= dt;
    if (b.timer > 0) return;
    if (b.phase === "idle") {
      // 锁定玩家当前所在格为危险区中心，clamp 到场地内
      const cell = CONFIG.field.cell;
      const pc = Math.floor(this.player.x / cell);
      const pr = Math.floor(this.player.y / cell);
      b.targetCol = clamp(pc, b.radius, this.cols - 1 - b.radius);
      b.targetRow = clamp(pr, b.radius, this.rows - 1 - b.radius);
      b.phase = "telegraph";
      b.timer = warnSec;
      this.events.push({
        type: "boss-telegraph",
        col: b.targetCol,
        row: b.targetRow,
        radius: b.radius,
        duration: warnSec,
      });
      this.addToast("雾蚀脉冲预警：离开红色危险区！");
    } else if (b.phase === "telegraph") {
      const cell = CONFIG.field.cell;
      const pc = Math.floor(this.player.x / cell);
      const pr = Math.floor(this.player.y / cell);
      const hit =
        Math.abs(pc - b.targetCol) <= b.radius && Math.abs(pr - b.targetRow) <= b.radius;
      const damage = hit ? (cfg?.strikeDamagePct ?? CONFIG.boss.strikeDamagePct) : 0;
      if (hit) {
        // 命中：扣星能；共鸣期间减半以保留反制空间；扣到 0 交由上方 energyZero 结算
        const actual = this.energy.overloadRemaining > 0 ? damage * 0.5 : damage;
        this.energy.current = Math.max(0, this.energy.current - actual);
        this.addToast(`被雾蚀脉冲击中 · 星能 -${actual.toFixed(0)}%`);
      } else {
        this.score += CONFIG.boss.dodgeBonus;
        this.addToast(`闪避成功 · 评分 +${CONFIG.boss.dodgeBonus}`);
      }
      this.events.push({
        type: "boss-strike",
        col: b.targetCol,
        row: b.targetRow,
        radius: b.radius,
        hit,
        damage,
      });
      b.phase = "idle";
      b.timer = idleSec;
    }
  }

  /** 玩家是否在首领核心反制距离内（按格数） */
  private playerHitsBoss(rangeCols: number): boolean {
    const b = this.boss;
    if (!b || b.phase === "defeated" || b.hitCooldown > 0) return false;
    const r = rangeCols * CONFIG.field.cell;
    const dx = this.player.x - b.x;
    const dy = this.player.y - b.y;
    return dx * dx + dy * dy <= r * r;
  }

  /** 反制命中首领：扣 1 点 HP，带受击冷却；归零则击败并结算 cleared（回写 T18） */
  private damageBoss(): void {
    const b = this.boss;
    if (!b || b.phase === "defeated" || b.hitCooldown > 0) return;
    b.hp = Math.max(0, b.hp - 1);
    b.hitCooldown = CONFIG.boss.hitCooldown;
    this.events.push({ type: "boss-hurt", hp: b.hp, maxHp: b.maxHp, col: b.col, row: b.row });
    if (b.hp <= 0) {
      b.phase = "defeated";
      this.score += CONFIG.boss.defeatBonus;
      this.events.push({ type: "boss-defeated" });
      this.addToast("雾噬巢心已击破！");
      this.settle("cleared");
    } else {
      this.addToast(`反制命中巢心 · 剩余 ${b.hp}/${b.maxHp}`);
    }
  }

  /** 当前环扫光波充能上限（基础 3 + 聚能环） */
  sweepMaxCharges(): number {
    return CONFIG.sweep.maxCharges + this.buffs.spinSpeed * CONFIG.buff.defs.spinSpeed.step;
  }

  /** 当前单次充能耗时（脉冲钻头缩短） */
  sweepRechargeSec(): number {
    return CONFIG.sweep.rechargeSec * Math.pow(CONFIG.buff.defs.drill.factor, this.buffs.drill);
  }

  /** 当前光刃突进冷却（跃迁推进缩短） */
  dashCooldownSec(): number {
    return CONFIG.dash.cooldown * Math.pow(CONFIG.buff.defs.gearbox.factor, this.buffs.gearbox);
  }

  /** 当前环扫光波半径（格，1 = 3×3；环刃扩展每级 +1） */
  sweepRadius(): number {
    return 1 + this.buffs.torque * CONFIG.buff.defs.torque.step;
  }

  /** 光刃突进撞碎判定半径（扩幅力场每级加宽） */
  dashReach(): number {
    return CONFIG.player.radius + 0.75 + this.buffs.widen * CONFIG.buff.defs.widen.step;
  }

  /** 左键：九宫格（可被环刃扩展扩大）环扫光波（充能型；共鸣期间无冷却不耗充能） */
  trySweep(): ActionOutcome {
    const empty: ActionOutcome = { destroyed: [], scoreGain: 0 };
    if (this.phase !== "playing") return empty;
    const p = this.player;
    const ov = this.energy.overloadRemaining > 0;
    const cell = CONFIG.field.cell;
    const col = Math.floor(p.x / cell);
    const row = Math.floor(p.y / cell);
    if (!ov) {
      if (p.sweepCharges <= 0) {
        this.events.push({ type: "sweep-denied", col, row });
        return empty;
      }
      if (p.sweepCharges === this.sweepMaxCharges()) {
        p.sweepRecharge = this.sweepRechargeSec();
      }
      p.sweepCharges--;
    }

    const radius = this.sweepRadius();
    let gain = 0;
    const destroyed: BlockDef[] = [];
    for (let dc = -radius; dc <= radius; dc++) {
      for (let dr = -radius; dr <= radius; dr++) {
        const b = this.destroyAt(col + dc, row + dr);
        if (b) {
          destroyed.push(b);
          gain += b.score;
        }
      }
    }
    this.events.push({ type: "sweep", col, row, radius, charges: p.sweepCharges });
    // 环扫光波覆盖到首领核心 → 反制扣血（与技能半径一致）
    if (this.playerHitsBoss(radius + 0.8)) this.damageBoss();
    this.settleIfCleared();
    return { destroyed, scoreGain: gain };
  }

  /** 右键：向前光刃突进（冷却型；共鸣期间无冷却） */
  tryDash(): ActionOutcome {
    const empty: ActionOutcome = { destroyed: [], scoreGain: 0 };
    if (this.phase !== "playing") return empty;
    const p = this.player;
    const cell = CONFIG.field.cell;
    const ov = this.energy.overloadRemaining > 0;
    if (!ov) {
      if (p.dashCooldown > 0 || p.dashActive) {
        this.events.push({ type: "dash-denied" });
        return empty;
      }
      p.dashCooldown = this.dashCooldownSec();
    }
    p.dashActive = true;
    p.dashTime = CONFIG.dash.duration;
    const fl = Math.hypot(p.facing.x, p.facing.y) || 1;
    p.dashDir = { x: p.facing.x / fl, y: p.facing.y / fl };
    this.events.push({
      type: "dash-start",
      col: Math.floor(p.x / cell),
      row: Math.floor(p.y / cell),
      dir: { x: p.dashDir.x, y: p.dashDir.y },
    });
    return { destroyed: [], scoreGain: 0 };
  }

  /** 场上剩余可打碎方块数（固核浊晶不可破坏，不计入） */
  breakableRemaining(): number {
    let n = 0;
    for (const col of this.field) {
      for (const b of col) {
        if (b && !b.indestructible) n++;
      }
    }
    return n;
  }

  /** 全部可打碎方块清空 → 自动结算（不可手动/提前结算）；首领关跳过，须击败首领方可通关 */
  private settleIfCleared(): void {
    if (this.phase !== "playing") return;
    if (this.boss) return;
    if (this.breakableRemaining() > 0) return;
    this.settle("cleared");
  }

  /** 结算：仅由「可打碎方块全部清空」或「星能归零」自动触发 */
  private settle(reason: SettleReason): void {
    if (this.phase !== "playing") return;
    this.phase = "settled";
    this.result = {
      score: this.score,
      tiersReached: tiersReached(this.score, this.tiers),
      timeSec: this.time,
      reason,
    };
  }

  /** 取出本帧全部语义事件（渲染层 / HUD / 音效消费） */
  consumeEvents(): FxEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  /** 单轴移动：撞到方块即停在恰好接触的边缘（二分逼近，避免斜角穿透） */
  private moveAxis(axis: "x" | "y", delta: number): void {
    if (delta === 0) return;
    const p = this.player;
    const cur = axis === "x" ? p.x : p.y;
    // 仍处于重叠状态时（兜底）：允许直接按输入移动脱离，但仍不越出场地边界
    if (this.collides(p.x, p.y)) {
      const cell = CONFIG.field.cell;
      const nx = axis === "x" ? cur + delta : p.x;
      const ny = axis === "y" ? cur + delta : p.y;
      p.x = clamp(nx, cell / 2, this.cols * cell - cell / 2);
      p.y = clamp(ny, cell / 2, this.rows * cell - cell / 2);
      return;
    }
    const test = (v: number): boolean => (axis === "x" ? this.collides(v, p.y) : this.collides(p.x, v));
    const target = cur + delta;
    if (!test(target)) {
      if (axis === "x") p.x = target;
      else p.y = target;
      return;
    }
    let tLo = 0;
    let tHi = 1;
    for (let i = 0; i < 10; i++) {
      const tMid = (tLo + tHi) / 2;
      if (test(cur + delta * tMid)) tHi = tMid;
      else tLo = tMid;
    }
    const v = cur + delta * tLo;
    if (axis === "x") p.x = v;
    else p.y = v;
  }

  /**
   * 若玩家当前与方块重叠，找到最近的不碰撞位置并移出（网格螺旋搜索）。
   * 只用于异常状态脱困，正常游玩不会触发。
   */
  private resolveOverlap(): void {
    const p = this.player;
    if (!this.collides(p.x, p.y)) return;
    const cell = CONFIG.field.cell;
    const step = cell / 4;
    const maxRing = 12; // 最多 192px
    for (let ring = 1; ring <= maxRing; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dy = -ring; dy <= ring; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const x = p.x + dx * step;
          const y = p.y + dy * step;
          if (!this.collides(x, y)) {
            p.x = x;
            p.y = y;
            return;
          }
        }
      }
    }
  }

  /** 玩家圆是否与某格方块区域即将重叠（用于避免在玩家身上生成新方块） */
  private cellOverlapsPlayer(col: number, row: number): boolean {
    const cell = CONFIG.field.cell;
    const p = this.player;
    const r = CONFIG.player.radius + 0.5;
    const cx = clamp(p.x, col * cell, (col + 1) * cell);
    const cy = clamp(p.y, row * cell, (row + 1) * cell);
    const dx = p.x - cx;
    const dy = p.y - cy;
    return dx * dx + dy * dy < r * r;
  }

  /** 玩家圆与任何方块 AABB 是否重叠（碰撞体积判定） */
  private collides(x: number, y: number): boolean {
    const r = CONFIG.player.radius;
    const cell = CONFIG.field.cell;
    // 场地边界按实体墙处理：防止光刃突进时先越界、再从界外绕过边界方块
    if (
      x < cell / 2 ||
      x > this.cols * cell - cell / 2 ||
      y < cell / 2 ||
      y > this.rows * cell - cell / 2
    ) {
      return true;
    }
    const minCol = Math.floor((x - r) / cell);
    const maxCol = Math.floor((x + r) / cell);
    const minRow = Math.floor((y - r) / cell);
    const maxRow = Math.floor((y + r) / cell);
    for (let c = minCol; c <= maxCol; c++) {
      for (let rr = minRow; rr <= maxRow; rr++) {
        if (!grid.blockAt(this.field, c, rr)) continue;
        const cx = clamp(x, c * cell, (c + 1) * cell);
        const cy = clamp(y, rr * cell, (rr + 1) * cell);
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
    return false;
  }

  /** 当前方块撞碎耗时（秒）：按方块种类，光刃突进时按系数缩短（仍按硬度/已有进度计时） */
  crushDuration(b: BlockDef, dash: boolean): number {
    const kind = b.kind;
    const base = CONFIG.crush.byKind[kind] as number;
    if (!Number.isFinite(base)) return base;
    const floor = CONFIG.crush.minimumByKind[kind as keyof typeof CONFIG.crush.minimumByKind];
    const reduction = CONFIG.crush.reductionPerDestroyed[kind as keyof typeof CONFIG.crush.reductionPerDestroyed];
    const progressed = Math.max(floor, base - this.player.destroyedCount * reduction);
    return dash ? Math.max(CONFIG.crush.dashMinimum, progressed * CONFIG.dash.dashFactor) : progressed;
  }

  /** 前方碰撞撞碎：对「碰撞体实际接触到的方块」按种类耗时计时（进度存方块上，离开保留） */
  private tickCrush(dt: number, dash = false): void {
    const p = this.player;
    const R = dash ? this.dashReach() : CONFIG.player.radius + 0.75;
    const cell = CONFIG.field.cell;
    const minCol = Math.floor((p.x - R) / cell);
    const maxCol = Math.floor((p.x + R) / cell);
    const minRow = Math.floor((p.y - R) / cell);
    const maxRow = Math.floor((p.y + R) / cell);
    const hits: [number, number][] = [];
    for (let c = minCol; c <= maxCol; c++) {
      for (let rr = minRow; rr <= maxRow; rr++) {
        const b = grid.blockAt(this.field, c, rr);
        if (!b || b.indestructible) continue;
        const cx = clamp(p.x, c * cell, (c + 1) * cell);
        const cy = clamp(p.y, rr * cell, (rr + 1) * cell);
        const dx = p.x - cx;
        const dy = p.y - cy;
        if (dx * dx + dy * dy > R * R) continue;
        // 技能/撞碎均不得越级破坏玩家无法破碎的方块
        if (b.hardness > p.purifyLevel) continue;
        const dur = this.crushDuration(b, dash);
        if (!Number.isFinite(dur) || dur <= 0) continue;
        b.crush += dt / dur;
        if (b.crush >= 1) {
          hits.push([c, rr]);
        } else {
          let st = 0;
          if (b.crush >= 0.75) st = 3;
          else if (b.crush >= 0.5) st = 2;
          else if (b.crush >= 0.25) st = 1;
          if (st > (b.crushStage ?? 0)) {
            b.crushStage = st;
            this.events.push({ type: "crush-hit", col: c, row: rr, kind: b.kind, stage: st });
          }
        }
      }
    }
    for (const [c, rr] of hits) this.destroyAt(c, rr);
  }

  /** 破坏指定方块；固核浊晶不可破坏 */
  private destroyAt(col: number, row: number): BlockDef | null {
    const p = this.player;
    const b = grid.blockAt(this.field, col, row);
    if (!b || b.indestructible) return null;
    if (b.hardness > p.purifyLevel) return null;
    grid.destroyAt(this.field, col, row);
    onDestroyed(p);
    this.events.push({ type: "block-destroyed", col, row, kind: b.kind, score: b.score });
    if (b.kind === "starCore") this.triggerStarCore(b);
    this.awardScore(b.score);
    return b;
  }

  /** 星谜核触发：除自身格外，周围 3×3（8 格）全部变为虹彩晶 5 秒（无视原本是什么） */
  private triggerStarCore(center: BlockDef): void {
    const R = CONFIG.starCore.radius;
    const until = this.time + CONFIG.starCore.duration;
    this.events.push({ type: "star-core", col: center.col, row: center.row, radius: R });
    // 星谜核 3×3 虹彩晶化波及首领核心 → 反制扣血
    if (this.boss && this.boss.phase !== "defeated" &&
        Math.abs(this.boss.col - center.col) <= R && Math.abs(this.boss.row - center.row) <= R) {
      this.damageBoss();
    }
    for (let dc = -R; dc <= R; dc++) {
      for (let dr = -R; dr <= R; dr++) {
        if (dc === 0 && dr === 0) continue;
        this.transformToDazzle(center.col + dc, center.row + dr, until, true, true);
      }
    }
    this.addToast("星谜核触发：3×3 虹彩晶化 5 秒！");
  }

  /** 星潮共鸣：全场除固核浊晶外的现有方块变为虹彩晶 10 秒 */
  private startResonance(): void {
    const until = this.time + CONFIG.overload.duration;
    this.events.push({ type: "resonance-start" });
    for (let c = 0; c < this.cols; c++) {
      for (let r = 0; r < this.rows; r++) {
        this.transformToDazzle(c, r, until, false, false);
      }
    }
    this.addToast(`星潮共鸣：全场虹彩晶化 ${CONFIG.overload.duration} 秒！`);
  }

  /**
   * 将指定格临时变为虹彩晶。
   * @param fillEmpty 原本是空格时是否也铺成虹彩晶（星谜核 3×3 为 true；星潮共鸣 false）
   * @param convertStubborn 是否连固核浊晶一起转化（星谜核 true；星潮共鸣 false）
   */
  private transformToDazzle(
    col: number,
    row: number,
    until: number,
    fillEmpty: boolean,
    convertStubborn: boolean,
  ): void {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    const b = this.field[col][row];
    if (!b) {
      if (!fillEmpty) return;
      // 星谜核 3×3 的“空格铺满”不能铺在玩家所在位置，否则会把玩家封进方块里
      if (this.cellOverlapsPlayer(col, row)) return;
      const d = grid.makeBlock("dazzle", col, row);
      d.tempUntil = until;
      d.tempOriginal = null;
      this.field[col][row] = d;
      return;
    }
    if (b.kind === "stubborn" && !convertStubborn) return;
    if (b.kind === "dazzle") {
      // 临时虹彩晶：保留最早原始快照，到期时间取较晚者
      if (b.tempUntil !== undefined) b.tempUntil = Math.max(b.tempUntil, until);
      // 自然刷新的虹彩晶无需临时记录（未碎保持原样，碎了本来就永久消失）
      return;
    }
    const original = b;
    const d = grid.makeBlock("dazzle", col, row);
    d.tempUntil = until;
    d.tempOriginal = original;
    this.field[col][row] = d;
  }

  /** 到期还原临时转化的方块（打碎的不再还原） */
  private tickTemps(): void {
    const now = this.time;
    for (const col of this.field) {
      for (let r = 0; r < col.length; r++) {
        const b = col[r];
        if (b && b.tempUntil !== undefined && now >= b.tempUntil) {
          col[r] = b.tempOriginal ?? null;
        }
      }
    }
  }

  /** 计分并同步增长星能；星能蓄满触发星潮共鸣 */
  private awardScore(points: number): void {
    if (points <= 0) return;
    this.score += points;
    if (this.energy.overloadRemaining > 0) return;
    const gain = points * CONFIG.starEnergy.gainPerPoint;
    if (energy.addPower(this.energy, gain)) {
      this.startResonance();
    }
  }

  private applyBuff(id: BuffId): void {
    const def = CONFIG.buff.defs[id];
    const cur = this.buffs[id];
    if (cur >= def.maxLevel) {
      this.score += 50;
      this.addToast(`${def.name} 已满级 · 评分 +50`);
      return;
    }
    this.buffs[id] = cur + 1;
    if (id === "spinSpeed") {
      const p = this.player;
      p.sweepCharges = Math.min(this.sweepMaxCharges(), p.sweepCharges + 1);
    }
    this.addToast(`获得${def.name} Lv.${cur + 1}：${def.desc}`);
  }

  private addToast(text: string): void {
    this.toasts.push({ text, ttl: 2.4 });
    if (this.toasts.length > 3) this.toasts.shift();
  }
}



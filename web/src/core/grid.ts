import { CONFIG } from "./config";
import type { BlockDef, BlockKind, BoostItem, BuffId, Turbidity } from "./types";
import type { LevelDef, LevelFeatures, LevelSize } from "./levels";
import { levelSize } from "./levels";

/** 一格：方块或空 */
export type Cell = BlockDef | null;
/** Field[col][row] */
export type Field = Cell[][];

let idCounter = 0;

const BUFF_IDS: BuffId[] = ["drill", "gearbox", "widen", "spinSpeed", "torque"];

export function makeBlock(kind: BlockKind, col: number, row: number): BlockDef {
  const def = CONFIG.blocks[kind];
  const b: BlockDef = {
    id: `b${idCounter++}`,
    kind,
    hardness: def.hardness as Turbidity,
    score: def.score,
    power: def.power,
    col,
    row,
    crush: 0,
    crushStage: 0,
  };
  if (kind === "stubborn") b.indestructible = true;
  return b;
}

/** 越界安全取格：尺寸直接由 field 本身决定（支持不同大小的关卡地图） */
export function blockAt(field: Field, col: number, row: number): Cell {
  if (col < 0 || row < 0 || col >= field.length) return null;
  const colArr = field[col];
  if (!colArr || row >= colArr.length) return null;
  return colArr[row];
}

/** 破坏指定格，返回被破坏的方块；越界或空格返回 null */
export function destroyAt(field: Field, col: number, row: number): BlockDef | null {
  const b = blockAt(field, col, row);
  if (!b) return null;
  field[col][row] = null;
  return b;
}

export function countRemaining(field: Field): number {
  let n = 0;
  for (const col of field) for (const b of col) if (b) n++;
  return n;
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function spawnOf(cols: number, rows: number): [number, number] {
  return [Math.floor(cols / 2), Math.floor(rows / 2)];
}

function inBounds(c: number, r: number, cols: number, rows: number): boolean {
  return c >= 0 && r >= 0 && c < cols && r < rows;
}

/** 出生点 3×3 保护格（不放方块/拾取物） */
function isSpawnProtected(c: number, r: number, sc: number, sr: number): boolean {
  return Math.abs(c - sc) <= 1 && Math.abs(r - sr) <= 1;
}

/** 检查去掉固核浊晶后，所有非固核浊晶格都从出生点可达（不围死通路） */
export function connectivityOK(field: Field): boolean {
  const cols = field.length;
  const rows = field[0]?.length ?? 0;
  if (cols === 0 || rows === 0) return false;
  const [sc, sr] = spawnOf(cols, rows);
  const start = field[sc]?.[sr];
  if (start && start.kind === "stubborn") return false;
  const seen = Array.from({ length: cols }, () => new Array<boolean>(rows).fill(false));
  const q: [number, number][] = [[sc, sr]];
  seen[sc][sr] = true;
  let reach = 0;
  let passable = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const b = field[c][r];
      if (!b || b.kind !== "stubborn") passable++;
    }
  }
  while (q.length > 0) {
    const [c, r] = q.pop()!;
    reach++;
    const nbs: [number, number][] = [
      [c + 1, r],
      [c - 1, r],
      [c, r + 1],
      [c, r - 1],
    ];
    for (const [nc, nr] of nbs) {
      if (!inBounds(nc, nr, cols, rows) || seen[nc][nr]) continue;
      const nb = field[nc][nr];
      if (nb && nb.kind === "stubborn") continue;
      seen[nc][nr] = true;
      q.push([nc, nr]);
    }
  }
  return reach === passable;
}

export interface GenResult {
  field: Field;
  boosts: BoostItem[];
}

const GRID_CHARS: Record<string, BlockKind> = {
  "#": "stubborn",
  S: "starCore",
  D: "dazzle",
  L: "light",
  M: "medium",
  H: "heavy",
};

/**
 * 手绘布局解析：rows[row][col]，字符含义见 levels.ts 注释。
 * 行列尺寸由手绘矩阵本身推断；若关卡显式声明了 size 则必须一致。
 */
export function parseGrid(rows: string[], rng: () => number, declaredSize?: LevelSize): GenResult {
  const rowCount = rows.length;
  const cols = rows[0]?.length ?? 0;
  if (rowCount === 0 || cols === 0) throw new Error("手绘布局不能为空");
  if (declaredSize && (declaredSize.cols !== cols || declaredSize.rows !== rowCount)) {
    throw new Error(
      `手绘布局尺寸 ${rowCount}行×${cols}列 与关卡 size ${declaredSize.rows}行×${declaredSize.cols}列 不一致`,
    );
  }
  const cellSize = CONFIG.field.cell;
  const field: Field = Array.from({ length: cols }, () => new Array<Cell>(rowCount).fill(null));
  const boosts: BoostItem[] = [];
  for (let r = 0; r < rowCount; r++) {
    const line = rows[r];
    if (line.length !== cols) {
      throw new Error(`手绘布局第 ${r} 行应为 ${cols} 列，实际 ${line.length}`);
    }
    for (let c = 0; c < cols; c++) {
      const ch = line[c];
      if (ch === "." || ch === "P") continue;
      if (ch === "B") {
        boosts.push({
          id: `boost${boosts.length}`,
          buff: BUFF_IDS[Math.floor(rng() * BUFF_IDS.length)],
          col: c,
          row: r,
          x: (c + 0.5) * cellSize,
          y: (r + 0.5) * cellSize,
        });
        continue;
      }
      const kind = GRID_CHARS[ch];
      if (!kind) throw new Error(`手绘布局第 ${r} 行第 ${c} 列出现未知字符 "${ch}"`);
      field[c][r] = makeBlock(kind, c, r);
    }
  }
  const [sc, sr] = spawnOf(cols, rowCount);
  for (let c = sc - 1; c <= sc + 1; c++) {
    for (let r = sr - 1; r <= sr + 1; r++) {
      if (field[c][r]) throw new Error("手绘布局出生点 3×3 必须为空");
    }
  }
  const boostCells = new Set(boosts.map((b) => `${b.col},${b.row}`));
  for (const key of boostCells) {
    const [c, r] = key.split(",").map(Number);
    if (field[c][r]) throw new Error("净化增幅拾取物必须放在空格上");
  }
  if (!connectivityOK(field)) throw new Error("手绘布局连通性校验失败：存在被固核浊晶围死的区域");
  return { field, boosts };
}

function resolveFeatures(level?: LevelDef): LevelFeatures {
  const base: LevelFeatures = {
    stubborn: CONFIG.features.stubborn,
    stubbornSegments: [...CONFIG.features.stubbornSegments],
    starCore: CONFIG.features.starCore,
    dazzle: CONFIG.features.dazzle,
    boosts: CONFIG.features.boosts,
  };
  if (!level?.features) return base;
  const ov = level.features;
  return {
    stubborn: ov.stubborn ?? base.stubborn,
    stubbornSegments: ov.stubbornSegments,
    starCore: ov.starCore ?? base.starCore,
    dazzle: ov.dazzle ?? base.dazzle,
    boosts: ov.boosts ?? base.boosts,
  };
}

function defaultSegments(n: number): number[] {
  const out: number[] = [];
  let left = n;
  while (left > 0) {
    const len = Math.min(3, left);
    out.push(len);
    left -= len;
  }
  return out;
}

function tryGenerate(
  rng: () => number,
  checkConnectivity: boolean,
  feat: LevelFeatures,
  cols: number,
  rows: number,
): GenResult | null {
  const [sc, sr] = spawnOf(cols, rows);
  const cellSize = CONFIG.field.cell;
  const field: Field = Array.from({ length: cols }, () => new Array<Cell>(rows).fill(null));

  // 1) 固核浊晶：按段放置，每段随机横/竖
  const segSrc =
    feat.stubbornSegments && feat.stubbornSegments.length > 0
      ? [...feat.stubbornSegments]
      : defaultSegments(feat.stubborn);
  const segSum = segSrc.reduce((a, b) => a + b, 0);
  if (segSum !== feat.stubborn) return null;
  const segLengths = shuffle(segSrc, rng);
  let stubbornPlaced = 0;
  for (const len of segLengths) {
    if (len <= 0) continue;
    let placed = false;
    for (let attempt = 0; attempt < 320 && !placed; attempt++) {
      const horiz = rng() < 0.5;
      const maxC = cols - (horiz ? len : 1);
      const maxR = rows - (horiz ? 1 : len);
      if (maxC < 0 || maxR < 0) continue;
      const c0 = Math.floor(rng() * (maxC + 1));
      const r0 = Math.floor(rng() * (maxR + 1));
      let ok = true;
      for (let k = 0; k < len; k++) {
        const c = c0 + (horiz ? k : 0);
        const r = r0 + (horiz ? 0 : k);
        if (!inBounds(c, r, cols, rows) || isSpawnProtected(c, r, sc, sr) || field[c][r] !== null) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (let k = 0; k < len; k++) {
        const c = c0 + (horiz ? k : 0);
        const r = r0 + (horiz ? 0 : k);
        field[c][r] = makeBlock("stubborn", c, r);
      }
      stubbornPlaced += len;
      placed = true;
    }
    if (!placed) return null;
  }
  if (stubbornPlaced !== feat.stubborn) return null;
  if (checkConnectivity && !connectivityOK(field)) return null;

  // 2) 星谜核：随机散布（避开出生点 3×3）
  const freeForStar: [number, number][] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (!isSpawnProtected(c, r, sc, sr) && field[c][r] === null) freeForStar.push([c, r]);
    }
  }
  if (freeForStar.length < feat.starCore) return null;
  shuffle(freeForStar, rng);
  for (let i = 0; i < feat.starCore; i++) {
    const [sc2, sr2] = freeForStar[i];
    field[sc2][sr2] = makeBlock("starCore", sc2, sr2);
  }

  // 3) 净化增幅拾取物
  const freeForBoost: [number, number][] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (!isSpawnProtected(c, r, sc, sr) && field[c][r] === null) freeForBoost.push([c, r]);
    }
  }
  if (freeForBoost.length < feat.boosts) return null;
  shuffle(freeForBoost, rng);
  const boostCells = new Set<string>();
  const boosts: BoostItem[] = [];
  for (let i = 0; i < feat.boosts; i++) {
    const [c, r] = freeForBoost[i];
    boostCells.add(`${c},${r}`);
    boosts.push({
      id: `boost${i}`,
      buff: BUFF_IDS[Math.floor(rng() * BUFF_IDS.length)],
      col: c,
      row: r,
      x: (c + 0.5) * cellSize,
      y: (r + 0.5) * cellSize,
    });
  }

  // 4) 自然刷新的虹彩晶
  const freeForDazzle: [number, number][] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (!isSpawnProtected(c, r, sc, sr) && field[c][r] === null && !boostCells.has(`${c},${r}`)) {
        freeForDazzle.push([c, r]);
      }
    }
  }
  if (freeForDazzle.length < feat.dazzle) return null;
  shuffle(freeForDazzle, rng);
  for (let i = 0; i < feat.dazzle; i++) {
    const [c, r] = freeForDazzle[i];
    field[c][r] = makeBlock("dazzle", c, r);
  }

  // 5) 其余空格子全部填充普通浊晶（浅黄 / 棕 / 深褐）→ 满密集铺场
  const w = CONFIG.ordinaryWeights;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (isSpawnProtected(c, r, sc, sr)) continue;
      if (field[c][r] !== null) continue;
      if (boostCells.has(`${c},${r}`)) continue;
      const t = rng();
      const kind: BlockKind = t < w.light ? "light" : t < w.light + w.medium ? "medium" : "heavy";
      field[c][r] = makeBlock(kind, c, r);
    }
  }

  return { field, boosts };
}

/** 生成一关场地：level 为手绘布局则解析，否则按种子 + 关卡参数与关卡尺寸生成 */
export function generateField(rng: () => number, level?: LevelDef): GenResult {
  if (level?.layout.kind === "grid") {
    const declared = level.size;
    return parseGrid(level.layout.rows, rng, declared);
  }
  const feat = resolveFeatures(level);
  const sz = levelSize(level);
  for (let attempt = 0; attempt < 200; attempt++) {
    const res = tryGenerate(rng, true, feat, sz.cols, sz.rows);
    if (res) return res;
  }
  for (let attempt = 0; attempt < 80; attempt++) {
    const res = tryGenerate(rng, false, feat, sz.cols, sz.rows);
    if (res) return res;
  }
  throw new Error("关卡生成失败");
}



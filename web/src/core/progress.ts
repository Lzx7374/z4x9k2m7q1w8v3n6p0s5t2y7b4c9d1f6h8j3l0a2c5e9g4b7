export interface Progress {
  /** 已解锁的最大关卡下标（0 起） */
  unlocked: number;
  /** 各关最高分：levelId -> best */
  best: Record<string, number>;
  /** 已看过的剧情卡 id -> true（旧存档无此字段时按未看处理） */
  storySeen: Record<string, boolean>;
}

const KEY = "crystalroute.progress.v1";

export function freshProgress(): Progress {
  return { unlocked: 0, best: {}, storySeen: {} };
}

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<Progress>;
      const unlocked =
        typeof d.unlocked === "number" && Number.isFinite(d.unlocked)
          ? Math.max(0, Math.floor(d.unlocked))
          : 0;
      const best: Record<string, number> = {};
      if (d.best && typeof d.best === "object") {
        for (const [k, v] of Object.entries(d.best)) {
          if (typeof v === "number" && Number.isFinite(v)) best[k] = v;
        }
      }
      const storySeen: Record<string, boolean> = {};
      if (d.storySeen && typeof d.storySeen === "object") {
        for (const [k, v] of Object.entries(d.storySeen)) {
          if (v === true) storySeen[k] = true;
        }
      }
      return { unlocked, best, storySeen };
    }
  } catch {
    // 读档失败按新档处理
  }
  return freshProgress();
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // 隐私模式/配额不足时忽略
  }
}

export function clearProgress(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}



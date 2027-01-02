/** 用户设置（本地持久化，跨 PC / Android 共用同一套键） */
export type QualitySetting = "auto" | "high" | "mid" | "low";

export interface Settings {
  /** 主音量 0..1（0 即静音；不再单独提供静音开关） */
  volume: number;
  quality: QualitySetting;
}

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.8,
  quality: "auto",
};

const KEY = "crystalroute.settings.v1";

function clamp01(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<Settings>;
      const q = d.quality;
      // 旧版本地存档里的 muted / shake 字段直接忽略：震屏与静音开关已取消
      return {
        volume: clamp01(d.volume, DEFAULT_SETTINGS.volume),
        quality: q === "auto" || q === "high" || q === "mid" || q === "low" ? q : DEFAULT_SETTINGS.quality,
      };
    }
  } catch {
    // 读取失败回退默认
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ volume: s.volume, quality: s.quality }));
  } catch {
    // 隐私模式 / 配额不足忽略
  }
}

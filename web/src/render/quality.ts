import type { QualitySetting } from "../core/settings";

/**
 * 画面质量分档：按设备自动决定像素比、粒子上限、震屏强度。
 * 低端安卓默认走 low：特效数量减半，但技能/星谜核/共鸣等关键反馈仍保留。
 */
export type QualityTier = "high" | "mid" | "low";

export interface QualityProfile {
  tier: QualityTier;
  maxParticles: number;
  dpr: number;
  shakeScale: number;
  flashScale: number;
}

export function detectQuality(): QualityProfile {
  const nav = navigator as Navigator & { hardwareConcurrency?: number; deviceMemory?: number };
  const ua = nav.userAgent || "";
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const noHover = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (coarse && noHover);
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory || 4;
  const dpr = window.devicePixelRatio || 1;

  if (!mobile) {
    return { tier: "high", maxParticles: 600, dpr: Math.min(dpr, 2), shakeScale: 1, flashScale: 1 };
  }
  if (cores >= 8 && mem >= 6) {
    return { tier: "mid", maxParticles: 320, dpr: Math.min(dpr, 1.5), shakeScale: 0.6, flashScale: 0.8 };
  }
  return { tier: "low", maxParticles: 220, dpr: Math.min(dpr, 1.2), shakeScale: 0.4, flashScale: 0.65 };
}

/** 按用户设置取画质档：auto 走设备自动识别，其余档位手动指定 */
export function profileFor(setting: QualitySetting): QualityProfile {
  if (setting === "auto") return detectQuality();
  const dpr = window.devicePixelRatio || 1;
  if (setting === "high") {
    return { tier: "high", maxParticles: 600, dpr: Math.min(dpr, 2), shakeScale: 1, flashScale: 1 };
  }
  if (setting === "mid") {
    return { tier: "mid", maxParticles: 360, dpr: Math.min(dpr, 1.5), shakeScale: 0.65, flashScale: 0.8 };
  }
  return { tier: "low", maxParticles: 220, dpr: Math.min(dpr, 1.2), shakeScale: 0.4, flashScale: 0.65 };
}



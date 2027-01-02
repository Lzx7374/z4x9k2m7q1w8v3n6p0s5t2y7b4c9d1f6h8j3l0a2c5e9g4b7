import type { FxEvent } from "../core/types";

/**
 * 轻度 WebAudio 合成占位音效（不引入外部音频文件）。
 * 正式音效素材在美术音效阶段替换；这里只负责让操作、破坏、拾取、共鸣有即时听觉反馈。
 */
export class Sfx {
  muted = false;
  /** 主音量 0..1（设置面板调节） */
  volume = 0.8;
  private ctx: AudioContext | null = null;
  private last: Record<string, number> = {};

  /** 应用设置：静音 + 主音量 */
  applySettings(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
  }

  /** UI 点击提示音 */
  click(): void {
    if (this.throttle("ui", 45)) return;
    this.tone(620, 0.05, "triangle", 0.032, 860);
  }

  /** 结算音：通关=上行和弦；失败（引擎熄火）=下行低音 */
  settle(cleared: boolean): void {
    if (cleared) {
      this.tone(392, 0.28, "triangle", 0.075);
      this.tone(523.25, 0.32, "triangle", 0.07, undefined, 0.1);
      this.tone(659.25, 0.4, "triangle", 0.07, undefined, 0.2);
      this.tone(783.99, 0.6, "sine", 0.06, undefined, 0.32);
    } else {
      this.tone(220, 0.42, "sawtooth", 0.06, 110);
      this.tone(164.81, 0.5, "sine", 0.06, 82.41, 0.12);
    }
  }

  /** 星能低于 20% 的低电量提醒（节流，不连续响） */
  lowEnergy(): void {
    if (this.throttle("lowEnergy", 1500)) return;
    this.tone(320, 0.1, "square", 0.022, 240);
    this.tone(240, 0.12, "square", 0.02, 180, 0.13);
  }

  /** 净化等级提升 */
  purifyUp(): void {
    this.tone(523.25, 0.12, "triangle", 0.055);
    this.tone(783.99, 0.16, "triangle", 0.05, undefined, 0.07);
    this.tone(1046.5, 0.2, "sine", 0.045, undefined, 0.14);
  }

  /** 剧情推进 / 翻页音 */
  page(): void {
    if (this.throttle("ui", 60)) return;
    this.tone(480, 0.07, "sine", 0.03, 640);
  }

  constructor() {
    const unlock = (): void => {
      this.ensure();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
  }

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private throttle(key: string, ms: number): boolean {
    const now = performance.now();
    if (now - (this.last[key] || 0) < ms) return true;
    this.last[key] = now;
    return false;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = "sine",
    vol = 0.06,
    slideTo?: number,
    delay = 0,
  ): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const v = Math.max(0.0002, vol * this.volume);
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  handleEvent(ev: FxEvent, combo = 1): void {
    switch (ev.type) {
      case "block-destroyed": {
        if (this.throttle("hit", 22)) return;
        if (ev.kind === "dazzle") {
          const up = 1 + Math.min(8, combo - 1) * 0.04;
          this.tone(880 * up, 0.09, "triangle", 0.07);
          this.tone(1320 * up, 0.12, "triangle", 0.05, undefined, 0.04);
          this.tone(1760 * up, 0.16, "sine", 0.04, undefined, 0.08);
        } else if (ev.kind === "starCore") {
          this.tone(660, 0.14, "triangle", 0.08);
          this.tone(990, 0.18, "triangle", 0.07, undefined, 0.06);
          this.tone(1320, 0.24, "sine", 0.06, undefined, 0.12);
        } else if (ev.kind === "heavy") {
          this.tone(150, 0.2, "sawtooth", 0.07, 70);
          this.tone(90, 0.24, "sine", 0.07, 45);
        } else if (ev.kind === "medium") {
          this.tone(300, 0.12, "triangle", 0.06, 160);
        } else {
          const up = 1 + Math.min(8, combo - 1) * 0.03;
          this.tone(520 * up, 0.07, "square", 0.035, 380 * up);
        }
        break;
      }
      case "crush-hit":
        if (this.throttle("crushhit", 45)) return;
        if (ev.kind === "heavy") this.tone(110, 0.06, "square", 0.03, 80);
        else if (ev.kind === "medium") this.tone(240, 0.045, "triangle", 0.028, 190);
        else if (ev.kind === "dazzle") this.tone(900, 0.04, "sine", 0.022, 1250);
        else this.tone(520, 0.035, "square", 0.02, 430);
        break;
      case "sweep":
        if (this.throttle("sweep", 60)) return;
        this.tone(420, 0.2, "sawtooth", 0.045, 980);
        this.tone(660, 0.24, "sine", 0.04, 1320, 0.04);
        break;
      case "dash-start":
        if (this.throttle("dash", 80)) return;
        this.tone(240, 0.22, "sawtooth", 0.055, 620);
        break;
      case "dash-end":
        if (this.throttle("dashEnd", 80)) return;
        this.tone(520, 0.14, "sine", 0.045, 160);
        break;
      case "boost-picked":
        this.tone(520, 0.1, "sine", 0.06);
        this.tone(780, 0.12, "sine", 0.06, undefined, 0.07);
        this.tone(1040, 0.2, "triangle", 0.06, undefined, 0.14);
        break;
      case "star-core":
        this.tone(330, 0.24, "triangle", 0.075);
        this.tone(495, 0.3, "triangle", 0.07, undefined, 0.08);
        this.tone(660, 0.38, "sine", 0.07, undefined, 0.16);
        this.tone(990, 0.42, "sine", 0.05, undefined, 0.24);
        break;
      case "resonance-start":
        this.tone(220, 0.5, "triangle", 0.08);
        this.tone(330, 0.55, "triangle", 0.07, undefined, 0.05);
        this.tone(440, 0.65, "sine", 0.07, undefined, 0.1);
        this.tone(660, 0.8, "sine", 0.05, undefined, 0.2);
        break;
      case "resonance-end":
        this.tone(440, 0.3, "sine", 0.05, 220);
        break;
      case "boss-telegraph":
        this.tone(520, 0.16, "square", 0.045, 680);
        this.tone(520, 0.16, "square", 0.045, 680, 0.24);
        break;
      case "boss-strike":
        if (ev.hit) {
          this.tone(140, 0.32, "sawtooth", 0.09, 55);
          this.tone(90, 0.36, "sine", 0.08, 40, 0.03);
        } else {
          this.tone(660, 0.14, "triangle", 0.05, 990);
        }
        break;
      case "boss-hurt":
        this.tone(300, 0.14, "square", 0.06, 180);
        this.tone(720, 0.18, "triangle", 0.055, 480, 0.04);
        break;
      case "boss-defeated":
        this.tone(330, 0.3, "triangle", 0.08, 660);
        this.tone(495, 0.42, "triangle", 0.075, 990, 0.08);
        this.tone(660, 0.55, "sine", 0.07, 1320, 0.16);
        this.tone(990, 0.7, "sine", 0.05, undefined, 0.26);
        break;
      case "sweep-denied":
      case "dash-denied":
        if (this.throttle("deny", 120)) return;
        this.tone(150, 0.09, "square", 0.045, 110);
        break;
    }
  }
}



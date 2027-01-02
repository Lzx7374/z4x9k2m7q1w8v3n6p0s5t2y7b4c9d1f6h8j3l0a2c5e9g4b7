import { CONFIG } from "../core/config";
import type { Game } from "../core/game";
import type { BuffId, FxEvent, GameResult } from "../core/types";

/** 结算页需要的信息（星系名 / 关卡名 / 是否新纪录 / 是否有下一关） */
export interface SettleInfo {
  levelName: string;
  galaxyName: string;
  totalTiers: number;
  hasNext: boolean;
  newBest: boolean;
}

const STAR4_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 1.5 C12.7 7 17 11.3 22.5 12 C17 12.7 12.7 17 12 22.5 C11.3 17 7 12.7 1.5 12 C7 11.3 11.3 7 12 1.5 Z' fill='%23ffd166' stroke='%23ffd166' stroke-width='2.4' stroke-linejoin='round'/%3E%3C/svg%3E\")";

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/**
 * 玩法内 HUD（2027-01-02 批注 08/09/10 版本）：
 * - 左上：目标档位（小）在上、星尘（大）在下；左下：关卡名 + 首领介绍
 * - 顶部中间：放大的首领血条；右上：圆形暂停键
 * - 右下：两个圆形技能键（PC 带鼠标左/右键样式提示，触控落在拇指区）；
 *   按键上方为四角星充能（亮一颗 = 一格），按键四周灰色半径绕圈表示冷却/充能进度，满了常亮
 * - 暂停页：无标题、无关卡选择，音量滑块 + 继续游戏 / 重新开始 / 退出游戏（背景模糊）
 * - 结算页：纯黑底 + 中央散开幻彩花纹、关卡与星系名、大号星尘得分、新纪录、竖排主次按钮
 */
export class Hud {
  private root: HTMLElement;
  private scoreEl!: HTMLElement;
  private tierEl!: HTMLElement;
  private energyFill!: HTMLElement;
  private energyText!: HTMLElement;
  private buffsEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private settleEl!: HTMLElement;
  private settlePlace!: HTMLElement;
  private settleStatus!: HTMLElement;
  private settleScore!: HTMLElement;
  private settleMeta!: HTMLElement;
  private settleBest!: HTMLElement;
  private settleNextBtn!: HTMLElement;
  private settleMenuBtn!: HTMLElement;
  private pauseEl!: HTMLElement;
  private pauseVol!: HTMLInputElement;
  private pauseVolVal!: HTMLElement;
  private levelNameEl!: HTMLElement;
  private bossIntroEl!: HTMLElement;
  private tutorialEl!: HTMLElement;
  private tutStepEl!: HTMLElement;
  private tutTextEl!: HTMLElement;
  private bossBarEl!: HTMLElement;
  private bossPipsEl!: HTMLElement;
  private bossWarnEl!: HTMLElement;
  private bossPipsKey = "";
  private tierKey = "";
  private settleShown = false;
  private lastScorePop = 0;
  private settleRaf: number | null = null;

  // 技能键与充能星
  private sweepBtn!: HTMLButtonElement;
  private dashBtn!: HTMLButtonElement;
  private sweepRing!: HTMLElement;
  private dashRing!: HTMLElement;
  private sweepStarsEl!: HTMLElement;
  private dashStarsEl!: HTMLElement;
  private sweepStarsKey = "";
  private dashStarsKey = "";

  private mode: "pc" | "touch";
  private settled = false;

  get isTouch(): boolean {
    return this.mode === "touch";
  }
  onModeChange: ((mode: "pc" | "touch") => void) | null = null;
  onRestart: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onTouchSweep: (() => void) | null = null;
  onTouchDash: (() => void) | null = null;
  onTouchPause: (() => void) | null = null;
  onNextLevel: (() => void) | null = null;
  onExitToMenu: (() => void) | null = null;
  onVolumeChange: ((v: number) => void) | null = null;

  joyX = 0;
  joyY = 0;
  private joyEl!: HTMLElement;
  private stickEl!: HTMLElement;
  private joyActive: number | null = null;
  private joyCenterX = 0;
  private joyCenterY = 0;
  private paused = false;

  constructor(container: HTMLElement) {
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    const noHover = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;
    const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    this.mode = uaMobile || (coarse && noHover) ? "touch" : "pc";

    const style = document.createElement("style");
    style.textContent = `
      #hud{position:fixed;inset:0;pointer-events:none;font-family:var(--font-game,"CrystalSans","CrystalSansCN","Source Han Sans CN","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif);color:#e9f2ff;z-index:10;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
      #hud button{font-family:inherit}
      #hud:not(.touch) .touch-only{display:none!important}
      #hud.touch .pc-only{display:none!important}
      #hud button:focus-visible{outline:2px solid #9ff2ff;outline-offset:2px}

      /* ---------- 左上：目标档位 + 星尘 ---------- */
      #hud .hud-tl{position:absolute;top:calc(12px + var(--sa-top,0px));left:calc(16px + var(--sa-left,0px));display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-width:min(44vw,360px)}
      #hud .tier{display:flex;align-items:center;gap:6px;font-size:11px;color:#9fb6d2;letter-spacing:.04em}
      #hud .tier-label{opacity:.85}
      #hud .tv{font-style:normal;font-variant-numeric:tabular-nums;padding:1px 6px;border-radius:7px;background:rgba(8,14,28,.5);border:1px solid rgba(160,200,240,.16);color:#8296b0}
      #hud .tv.on{color:#ffe27a;border-color:rgba(255,210,102,.55);background:rgba(80,60,10,.45);box-shadow:0 0 10px rgba(255,210,102,.25)}
      #hud .scorebox{display:flex;align-items:baseline;gap:7px;padding:4px 12px 5px;border-radius:16px;background:rgba(5,11,24,.56);border:1px solid rgba(170,215,255,.18);backdrop-filter:blur(10px);box-shadow:0 6px 22px rgba(0,0,0,.28)}
      #hud .score-label{font-size:12px;color:#bcd0e8;letter-spacing:.12em}
      #hud .score-num{font-size:34px;font-weight:900;line-height:1.05;color:#fff;text-shadow:0 0 18px rgba(110,233,255,.42),0 2px 0 rgba(0,0,0,.35);font-variant-numeric:tabular-nums}
      #hud.touch .score-num{font-size:28px}
      #hud .scorebox.bump{animation:scoreBump .16s ease-out}
      @keyframes scoreBump{0%{transform:scale(1)}50%{transform:scale(1.07)}100%{transform:scale(1)}}
      #hud .buffs{display:none;flex-wrap:wrap;gap:5px;font-size:11px;max-width:100%}
      #hud .buffs span{background:rgba(90,60,160,.66);border:1px solid rgba(200,170,255,.42);border-radius:999px;padding:2px 9px;white-space:nowrap;color:#f1e9ff}

      /* ---------- 左下：首领介绍 + 关卡名 ---------- */
      #hud .hud-bl{position:absolute;left:calc(16px + var(--sa-left,0px));bottom:calc(16px + var(--sa-bottom,0px));display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:min(52vw,420px)}
      #hud.touch .hud-bl{bottom:calc(58px + var(--sa-bottom,0px));left:calc(160px + var(--sa-left,0px));max-width:min(42vw,360px)}
      #hud .level-name{font-size:13px;font-weight:700;letter-spacing:.04em;color:#e6f0ff;padding:5px 12px;border-radius:999px;background:rgba(5,11,24,.56);border:1px solid rgba(170,215,255,.18);backdrop-filter:blur(8px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;box-sizing:border-box}
      #hud .boss-intro{display:none;flex-direction:column;gap:2px;padding:7px 12px;border-radius:14px;background:rgba(30,8,26,.62);border:1px solid rgba(255,140,214,.42);backdrop-filter:blur(8px);font-size:12px;line-height:1.45;color:#ffd7ef}
      #hud .boss-intro.on{display:flex}
      #hud .boss-intro b{color:#ff9ad8;font-weight:800;letter-spacing:.06em}
      #hud .boss-intro span{color:#e7c4dc;font-size:11px}

      /* ---------- 顶部中间：放大的首领血条 ---------- */
      #hud .bossbar{position:absolute;top:calc(16px + var(--sa-top,0px));left:50%;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;pointer-events:none;z-index:12;width:min(560px,54vw)}
      #hud.touch .bossbar{width:min(460px,44vw);top:calc(10px + var(--sa-top,0px))}
      #hud .bossbar .btrack{display:flex;gap:5px;padding:5px 6px;width:100%;box-sizing:border-box;background:rgba(14,6,22,.78);border:1px solid rgba(255,107,214,.55);border-radius:999px;box-shadow:0 0 24px rgba(255,90,180,.25);backdrop-filter:blur(8px)}
      #hud .bossbar .bpip{flex:1;height:16px;border-radius:8px;background:linear-gradient(90deg,#ff5f9e,#ff9df0);box-shadow:0 0 10px rgba(255,107,214,.6);transition:opacity .2s,background .2s}
      #hud.touch .bossbar .bpip{height:13px}
      #hud .bossbar .bpip.empty{background:rgba(255,255,255,.12);box-shadow:none}
      #hud .bossbar .bwarn{font-size:14px;font-weight:800;color:#fff;background:rgba(220,40,80,.92);border:1px solid rgba(255,210,220,.7);border-radius:10px;padding:3px 14px;opacity:0;transition:opacity .12s;animation:bossWarn .55s ease-in-out infinite alternate}
      #hud .bossbar .bwarn.on{opacity:1}
      @keyframes bossWarn{0%{transform:scale(1)}100%{transform:scale(1.06)}}

      /* ---------- 右上：圆形暂停键 ---------- */
      #hud .pause-btn{position:absolute;top:calc(12px + var(--sa-top,0px));right:calc(14px + var(--sa-right,0px));width:48px;height:48px;border-radius:50%;border:1px solid rgba(170,215,255,.32);background:rgba(6,13,28,.62);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;gap:5px;pointer-events:auto;cursor:pointer;touch-action:manipulation;padding:0}
      #hud.touch .pause-btn{width:54px;height:54px}
      #hud .pause-btn i{display:block;width:5px;height:17px;border-radius:3px;background:#eaf4ff}
      #hud .pause-btn:active{transform:scale(.93)}

      /* ---------- 提示条 / 教学横幅 ---------- */
      #hud .toast{position:absolute;top:calc(86px + var(--sa-top,0px));left:0;right:0;text-align:center;font-size:16px;font-weight:700;color:#ffe066;text-shadow:0 2px 8px rgba(0,0,0,.85);opacity:0;transition:opacity .2s;pointer-events:none;padding:0 12px}
      #hud.touch .toast{top:calc(74px + var(--sa-top,0px));font-size:14px}
      #hud .tutorial{position:absolute;top:calc(70px + var(--sa-top,0px));left:50%;transform:translateX(-50%);max-width:min(580px,80vw);box-sizing:border-box;display:none;align-items:center;justify-content:center;gap:10px;background:rgba(6,13,28,.82);border:1px solid rgba(120,215,255,.42);border-radius:999px;padding:8px 18px;font-size:14px;line-height:1.35;text-align:center;box-shadow:0 8px 26px rgba(0,0,0,.28);backdrop-filter:blur(8px);pointer-events:none}
      #hud .tutorial b{color:#6ee9ff;font-weight:800;white-space:nowrap}
      #hud.touch .tutorial{top:calc(72px + var(--sa-top,0px));font-size:12px;padding:7px 14px;border-radius:16px;max-width:min(520px,66vw)}

      /* ---------- 星能条 ---------- */
      #hud .bottom{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(16px + var(--sa-bottom,0px));display:flex;flex-direction:column;align-items:center;gap:4px;width:min(340px,36vw);pointer-events:none}
      #hud.touch .bottom{bottom:calc(14px + var(--sa-bottom,0px));width:min(230px,28vw)}
      #hud .ebar{width:100%;height:9px;background:rgba(3,8,18,.55);border-radius:999px;overflow:hidden;border:1px solid rgba(255,255,255,.14)}
      #hud .efill{height:100%;border-radius:999px;background:#f5c542;transition:width .1s linear}
      #hud .elabel{font-size:11px;opacity:.88;white-space:nowrap;font-variant-numeric:tabular-nums;color:#dfe9f7}
      #hud.resonance .ebar{box-shadow:0 0 20px rgba(255,180,255,.6),0 0 6px rgba(110,233,255,.6);border-color:rgba(255,220,150,.75)}
      #hud.resonance .elabel{color:#ffe9a8;font-weight:700}
      #hud.low .efill{background:#ff5f73!important;animation:lowPulse .7s ease-in-out infinite alternate}
      #hud.low .elabel{color:#ff8b9a;font-weight:700}
      @keyframes lowPulse{from{opacity:.55}to{opacity:1}}

      /* ---------- 右下：圆形技能键 + 四角星充能 + 环形冷却 ---------- */
      #hud .skills{position:absolute;right:calc(18px + var(--sa-right,0px));bottom:calc(18px + var(--sa-bottom,0px));display:flex;align-items:flex-end;gap:16px;pointer-events:none}
      #hud.touch .skills{right:calc(20px + var(--sa-right,0px));bottom:calc(22px + var(--sa-bottom,0px));gap:22px}
      #hud .skill-wrap{display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none}
      #hud .charges{display:flex;gap:5px;height:18px;align-items:center;justify-content:center}
      #hud .cstar{width:17px;height:17px;background:${STAR4_SVG} center/contain no-repeat;opacity:.28;filter:grayscale(1) brightness(.9);transition:opacity .15s,filter .15s,transform .15s}
      #hud .cstar.on{opacity:1;filter:grayscale(0) drop-shadow(0 0 7px rgba(255,209,102,.9));transform:scale(1.08)}
      #hud .sk-dial{position:relative;width:88px;height:88px}
      #hud.touch .sk-dial{width:96px;height:96px}
      #hud .sk-ring{position:absolute;inset:-7px;border-radius:50%;pointer-events:none;background:conic-gradient(from -90deg, rgba(196,208,226,.82) calc(var(--remain,0) * 1%), rgba(196,208,226,0) 0);-webkit-mask:radial-gradient(closest-side, transparent 78%, #000 79.5%);mask:radial-gradient(closest-side, transparent 78%, #000 79.5%);transition:opacity .15s}
      #hud .sk-ring.ready{background:conic-gradient(from -90deg,#ffe27a 0deg,#ffd166 180deg,#ffe27a 360deg);-webkit-mask:radial-gradient(closest-side, transparent 76%, #000 77.5%);mask:radial-gradient(closest-side, transparent 76%, #000 77.5%);filter:drop-shadow(0 0 8px rgba(255,209,102,.75))}
      #hud .sk-ring.over{background:conic-gradient(from -90deg,#6ee9ff,#ff8be0,#ffe27a,#6ee9ff);filter:drop-shadow(0 0 10px rgba(255,139,224,.75))}
      #hud .sk-btn{position:relative;width:100%;height:100%;border-radius:50%;box-sizing:border-box;border:2px solid rgba(150,205,255,.42);background:radial-gradient(circle at 34% 28%,rgba(56,92,148,.78),rgba(8,15,30,.86));color:#eaf4ff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:6px;pointer-events:auto;cursor:pointer;touch-action:none;box-shadow:inset 0 2px 0 rgba(255,255,255,.16),0 8px 22px rgba(0,0,0,.35);transition:transform .08s ease,border-color .15s ease,box-shadow .15s ease}
      #hud .sk-btn:active{transform:scale(.94)}
      #hud .sk-btn .sk-name{font-size:12px;font-weight:700;letter-spacing:.02em;line-height:1.15;text-align:center}
      #hud.touch .sk-btn .sk-name{font-size:13px}
      #hud .sk-btn .sk-sub{display:flex;align-items:center;gap:4px;font-size:10px;color:#9fb6d2}
      #hud .sk-btn .mouse{width:11px;height:15px;display:block}
      #hud .sk-btn .mouse rect{fill:none;stroke:currentColor;stroke-width:2}
      #hud .sk-btn .mouse .on{fill:currentColor;stroke:none}
      #hud .sk-btn.ready{border-color:rgba(255,209,102,.75);box-shadow:inset 0 2px 0 rgba(255,255,255,.2),0 0 18px rgba(255,209,102,.28)}
      #hud .sk-btn.over{border-color:rgba(255,139,224,.85);box-shadow:inset 0 2px 0 rgba(255,255,255,.22),0 0 20px rgba(255,139,224,.42)}
      #hud .sk-btn.cooling{border-color:rgba(140,160,190,.35)}
      #hud .sk-btn.cooling .sk-name{color:#b9c8dc}
      #hud .sk-btn.pop{animation:skillPop .18s ease-out}
      #hud .sk-btn.deny{animation:skillDeny .26s linear}
      @keyframes skillPop{0%{transform:scale(1)}45%{transform:scale(.9)}100%{transform:scale(1)}}
      @keyframes skillDeny{0%,100%{transform:translateX(0)}25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}

      /* ---------- 虚拟摇杆（触控，左半屏浮动） ---------- */
      #hud .joystick{position:absolute;left:calc(28px + var(--sa-left,0px));bottom:calc(30px + var(--sa-bottom,0px));width:118px;height:118px;border-radius:50%;background:rgba(120,200,255,.08);border:1.5px solid rgba(150,220,255,.26);display:block;pointer-events:none;touch-action:none;box-sizing:border-box}
      #hud .joystick.active{border-color:rgba(150,230,255,.75);background:rgba(120,200,255,.16);box-shadow:0 0 26px rgba(110,220,255,.3)}
      #hud .joystick .stick{position:absolute;left:50%;top:50%;width:48px;height:48px;border-radius:50%;background:rgba(120,200,255,.6);border:1.5px solid rgba(255,255,255,.55);transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 0 14px rgba(110,220,255,.35)}

      /* ---------- 暂停页（无标题 / 无关卡选择 / 音量滑块 / 退出游戏 / 模糊背景） ---------- */
      #hud .pause{position:absolute;inset:0;display:none;justify-content:center;align-items:center;background:rgba(3,7,15,.5);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);pointer-events:auto;z-index:20}
      #hud .pause .box{width:min(360px,88vw);box-sizing:border-box;padding:22px 24px;border-radius:22px;background:linear-gradient(160deg,rgba(19,32,56,.96),rgba(8,14,27,.97));border:1px solid rgba(170,215,255,.22);box-shadow:0 24px 90px rgba(0,0,0,.45);display:flex;flex-direction:column;gap:9px}
      #hud .pbtn{display:flex;width:100%;min-height:48px;align-items:center;justify-content:center;background:rgba(255,255,255,.05);border:1px solid rgba(150,200,245,.18);border-radius:14px;color:#e6f2ff;font-size:15px;cursor:pointer;pointer-events:auto;touch-action:manipulation;transition:transform .08s ease,background .15s ease}
      #hud .pbtn:active{transform:scale(.97)}
      #hud .pbtn.primary{background:linear-gradient(135deg,#2a9df4,#6ee9ff);border:none;color:#06101f;font-weight:800;min-height:52px;font-size:16px;box-shadow:0 8px 24px rgba(80,180,255,.3)}
      #hud .pbtn.danger{color:#ffd9e0;border-color:rgba(255,140,160,.32);background:rgba(120,30,48,.24)}
      #hud .pause-vol{display:flex;flex-direction:column;gap:6px;padding:10px 2px 4px;margin-top:2px;border-top:1px solid rgba(180,210,245,.12)}
      #hud .pause-vol .pv-label{display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#b9cbe2}
      #hud .pause-vol .pv-label b{color:#ffe27a;font-variant-numeric:tabular-nums}
      #hud .pause-vol input[type=range]{width:100%;accent-color:#6ee9ff;height:44px;cursor:pointer}

      /* ---------- 结算页（纯黑底 + 中央散开幻彩花纹 + 大号得分） ---------- */
      #hud .settle{position:absolute;inset:0;display:none;justify-content:center;align-items:center;background:#000;pointer-events:auto;z-index:30;overflow:hidden}
      #hud .settle-pattern{position:absolute;left:50%;top:50%;width:min(120vmin,940px);height:min(120vmin,940px);transform:translate(-50%,-50%);pointer-events:none;opacity:.9;background:
        radial-gradient(circle at 50% 50%,rgba(255,255,255,.92) 0%,rgba(110,233,255,.6) 3%,rgba(110,233,255,0) 18%),
        conic-gradient(from 0deg at 50% 50%,rgba(110,233,255,.55),rgba(90,120,255,.32) 12%,rgba(255,139,224,.5) 24%,rgba(255,226,122,.42) 36%,rgba(110,233,255,.55) 48%,rgba(160,110,255,.42) 60%,rgba(255,139,224,.5) 72%,rgba(255,226,122,.4) 84%,rgba(110,233,255,.55) 100%);
        -webkit-mask:radial-gradient(circle at 50% 50%,#000 0%,rgba(0,0,0,.92) 16%,rgba(0,0,0,.5) 34%,rgba(0,0,0,.16) 52%,transparent 68%);
        mask:radial-gradient(circle at 50% 50%,#000 0%,rgba(0,0,0,.92) 16%,rgba(0,0,0,.5) 34%,rgba(0,0,0,.16) 52%,transparent 68%);
        filter:blur(7px) saturate(1.35);animation:patternSpin 46s linear infinite}
      @keyframes patternSpin{from{transform:translate(-50%,-50%) rotate(0deg)}to{transform:translate(-50%,-50%) rotate(360deg)}}
      #hud .settle::after{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 50%,transparent 36%,rgba(0,0,0,.55) 86%,#000 100%)}
      #hud .settle .box{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;text-align:center;width:min(520px,88vw);max-height:92dvh;overflow-y:auto;box-sizing:border-box;padding:8px 12px;touch-action:pan-y}
      #hud .st-place{font-size:13px;letter-spacing:.14em;color:#9fd8ff;text-transform:none}
      #hud .st-status{font-size:12px;letter-spacing:.24em;color:#7d93b2;margin-top:6px}
      #hud .st-score-wrap{position:relative;margin-top:10px;display:flex;flex-direction:column;align-items:center}
      #hud .st-score-label{font-size:13px;letter-spacing:.34em;color:#ffe27a;text-indent:.34em}
      #hud .st-score{font-size:clamp(64px,11vw,116px);font-weight:900;line-height:1.02;letter-spacing:.01em;font-variant-numeric:tabular-nums;background:linear-gradient(180deg,#ffffff 0%,#ffe9a8 42%,#ffc94d 78%,#ff9f2e 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 26px rgba(255,201,77,.5)) drop-shadow(0 10px 30px rgba(0,0,0,.65))}
      #hud .st-best{position:absolute;top:-8px;left:calc(100% - 8px);transform:rotate(8deg);white-space:nowrap;font-size:12px;font-weight:800;letter-spacing:.14em;color:#2a1400;background:linear-gradient(135deg,#fff3c4,#ffd166 55%,#ffb02e);padding:5px 14px;border-radius:999px;box-shadow:0 0 18px rgba(255,209,102,.7);display:none}
      #hud .st-best.on{display:inline-block;animation:bestIn .5s cubic-bezier(.2,1.5,.4,1) both}
      @keyframes bestIn{from{opacity:0;transform:rotate(8deg) scale(.5)}to{opacity:1;transform:rotate(8deg) scale(1)}}
      #hud .st-meta{margin-top:8px;font-size:13px;color:#b9c9dd;letter-spacing:.04em}
      #hud .st-meta b{color:#ffe27a;font-weight:700}
      #hud .st-btns{margin-top:26px;display:flex;flex-direction:column;gap:10px;width:min(300px,76vw)}
      #hud .st-btn{width:100%;min-height:52px;border-radius:16px;font-size:16px;font-weight:700;letter-spacing:.06em;cursor:pointer;pointer-events:auto;touch-action:manipulation;border:1px solid rgba(160,210,255,.24);background:rgba(16,28,50,.72);color:#dbe9fa;transition:transform .08s ease,filter .15s ease}
      #hud .st-btn:active{transform:scale(.97)}
      #hud .st-btn.primary{border:none;background:linear-gradient(135deg,#2a9df4,#6ee9ff 55%,#ff8be0);color:#06101f;font-weight:900;font-size:17px;box-shadow:0 10px 30px rgba(80,180,255,.36)}
      #hud .st-btn.primary:hover{filter:brightness(1.06)}
      #hud .st-btn[hidden]{display:none!important}

      /* 矮屏（手机横屏）压缩 */
      @media (max-height: 520px){
        #hud.touch .sk-dial{width:82px;height:82px}
        #hud .sk-ring{inset:-5px}
        #hud .charges{height:15px}
        #hud .cstar{width:14px;height:14px}
        #hud.touch .hud-bl{left:calc(128px + var(--sa-left,0px));bottom:calc(50px + var(--sa-bottom,0px));max-width:min(40vw,320px)}
        #hud.touch .level-name{font-size:11px;padding:3px 9px}
        #hud.touch .boss-intro{font-size:11px;padding:5px 9px;gap:1px}
        #hud.touch .boss-intro span{font-size:10px}
        #hud .pause .box{padding:14px 18px;gap:7px}
        #hud .pbtn{min-height:42px;font-size:14px}
        #hud .pbtn.primary{min-height:46px;font-size:15px}
        #hud .settle .box{padding:4px 8px}
        #hud .st-btns{margin-top:14px}
        #hud .st-btn{min-height:44px;font-size:14px}
        #hud .st-btn.primary{min-height:46px;font-size:15px}
        #hud .st-score{font-size:clamp(52px,16vh,84px)}
      }
      @media(prefers-reduced-motion:reduce){#hud .settle-pattern{animation:none}#hud .bossbar .bwarn{animation:none}}

      #hud .pickup-fly{position:absolute;left:50%;bottom:150px;transform:translateX(-50%);font-size:16px;font-weight:700;color:#c9b6ff;text-shadow:0 2px 10px rgba(0,0,0,.8);pointer-events:none;animation:pickupFly .8s ease-out forwards;white-space:nowrap}
      @keyframes pickupFly{0%{opacity:0;transform:translate(-50%,18px) scale(.8)}20%{opacity:1;transform:translate(-50%,0) scale(1.05)}100%{opacity:0;transform:translate(-50%,-80px) scale(1)}}
    `;
    document.head.appendChild(style);

    this.root = document.createElement("div");
    this.root.id = "hud";
    this.root.innerHTML = `
      <div class="hud-tl">
        <div class="tier"><span class="tier-label">目标</span><span id="tier"></span></div>
        <div class="scorebox" id="scorebox"><span class="score-label">星尘</span><span class="score-num" id="score">0</span></div>
        <div class="buffs" id="buffs"></div>
      </div>
      <button type="button" class="pause-btn" id="pause-btn" aria-label="暂停"><i></i><i></i></button>
      <div class="bossbar" id="bossbar">
        <div class="btrack" id="boss-pips"></div>
        <div class="bwarn" id="boss-warn">危险 · 离开红色警示区</div>
      </div>
      <div class="tutorial" id="tutorial" role="status" aria-live="polite"><b id="tut-step">教学 1/8</b><span id="tut-text"></span></div>
      <div class="toast" id="toast"></div>
      <div class="hud-bl">
        <div class="boss-intro" id="boss-intro"><b>首领 · 雾噬巢心</b><span>雾蚀脉冲落下前离开红色警示区；用技能击破巢心并清空全场浊晶</span></div>
        <div class="level-name" id="level-name">序章 · 启航</div>
      </div>
      <div class="bottom">
        <div class="ebar"><div class="efill" id="efill"></div></div>
        <div class="elabel" id="elabel">星能 50%</div>
      </div>
      <div class="skills">
        <div class="skill-wrap" id="wrap-sweep">
          <div class="charges" id="sweep-charges"></div>
          <div class="sk-dial">
            <div class="sk-ring" id="sweep-ring"></div>
            <button type="button" class="sk-btn" id="sk-sweep" aria-label="环扫光波">
              <span class="sk-name">环扫光波</span>
              <span class="sk-sub pc-only"><svg class="mouse" viewBox="0 0 20 28" aria-hidden="true"><rect x="2" y="2" width="16" height="24" rx="8"/><path class="on" d="M10 2 h-0 a8 8 0 0 0 -8 8 v4 h8 z"/></svg><span>左键</span></span>
            </button>
          </div>
        </div>
        <div class="skill-wrap" id="wrap-dash">
          <div class="charges" id="dash-charges"></div>
          <div class="sk-dial">
            <div class="sk-ring" id="dash-ring"></div>
            <button type="button" class="sk-btn" id="sk-dash" aria-label="光刃突进">
              <span class="sk-name">光刃突进</span>
              <span class="sk-sub pc-only"><svg class="mouse" viewBox="0 0 20 28" aria-hidden="true"><rect x="2" y="2" width="16" height="24" rx="8"/><path class="on" d="M10 2 h0 a8 8 0 0 1 8 8 v4 h-8 z"/></svg><span>右键</span></span>
            </button>
          </div>
        </div>
      </div>
      <div class="joystick touch-only" id="joystick"><div class="stick" id="stick"></div></div>
      <div class="pause" id="pause">
        <div class="box">
          <button class="pbtn primary" id="resume-btn">继续游戏</button>
          <button class="pbtn" id="pause-restart">重新开始</button>
          <button class="pbtn danger" id="pause-menu">退出游戏</button>
          <div class="pause-vol">
            <div class="pv-label"><span>音量</span><b id="pause-vol-val">80%</b></div>
            <input type="range" id="pause-vol" min="0" max="100" step="1" aria-label="音量" />
          </div>
        </div>
      </div>
      <div class="settle" id="settle">
        <div class="settle-pattern" aria-hidden="true"></div>
        <div class="box">
          <div class="st-place" id="settle-place"></div>
          <div class="st-status" id="settle-status">航行完成</div>
          <div class="st-score-wrap">
            <div class="st-score-label">星尘</div>
            <div class="st-score" id="settle-score">0</div>
            <div class="st-best" id="settle-best">新纪录</div>
          </div>
          <div class="st-meta" id="settle-meta"></div>
          <div class="st-btns">
            <button class="st-btn primary" id="next-level">下一关</button>
            <button class="st-btn" id="settle-menu">返回主菜单</button>
          </div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.scoreEl = this.q("#score");
    this.tierEl = this.q("#tier");
    this.energyFill = this.q("#efill");
    this.energyText = this.q("#elabel");
    this.buffsEl = this.q("#buffs");
    this.toastEl = this.q("#toast");
    this.settleEl = this.q("#settle");
    this.settlePlace = this.q("#settle-place");
    this.settleStatus = this.q("#settle-status");
    this.settleScore = this.q("#settle-score");
    this.settleMeta = this.q("#settle-meta");
    this.settleBest = this.q("#settle-best");
    this.settleNextBtn = this.q("#next-level");
    this.settleMenuBtn = this.q("#settle-menu");
    this.pauseEl = this.q("#pause");
    this.pauseVol = this.q("#pause-vol") as HTMLInputElement;
    this.pauseVolVal = this.q("#pause-vol-val");
    this.levelNameEl = this.q("#level-name");
    this.bossIntroEl = this.q("#boss-intro");
    this.tutorialEl = this.q("#tutorial");
    this.tutStepEl = this.q("#tut-step");
    this.tutTextEl = this.q("#tut-text");
    this.bossBarEl = this.q("#bossbar");
    this.bossPipsEl = this.q("#boss-pips");
    this.bossWarnEl = this.q("#boss-warn");
    this.sweepBtn = this.q("#sk-sweep") as HTMLButtonElement;
    this.dashBtn = this.q("#sk-dash") as HTMLButtonElement;
    this.sweepRing = this.q("#sweep-ring");
    this.dashRing = this.q("#dash-ring");
    this.sweepStarsEl = this.q("#sweep-charges");
    this.dashStarsEl = this.q("#dash-charges");

    this.q("#resume-btn").addEventListener("click", () => this.onResume?.());
    this.q("#pause-restart").addEventListener("click", () => this.onRestart?.());
    this.q("#pause-btn").addEventListener("click", () => this.onTouchPause?.());
    this.sweepBtn.addEventListener("click", () => this.onTouchSweep?.());
    this.dashBtn.addEventListener("click", () => this.onTouchDash?.());
    this.settleNextBtn.addEventListener("click", () => this.onNextLevel?.());
    this.q("#pause-menu").addEventListener("click", () => this.onExitToMenu?.());
    this.settleMenuBtn.addEventListener("click", () => this.onExitToMenu?.());
    this.pauseVol.addEventListener("input", () => {
      const v = this.pauseVol.valueAsNumber / 100;
      this.setVolume(v);
      this.onVolumeChange?.(v);
    });
    // 暂停层：点击遮罩空白处等同「继续游戏」
    this.pauseEl.addEventListener("click", (e) => {
      if (e.target === this.pauseEl) this.onResume?.();
    });

    this.joyEl = this.q("#joystick");
    this.stickEl = this.q("#stick");

    // 浮动虚拟摇杆：触屏在左半屏任意位置按下 → 摇杆圆心移到按下点并以此为基准
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType === "mouse") return;
        if (this.mode !== "touch" || this.paused || this.settled) return;
        if (this.joyActive !== null) return;
        if (e.clientX > window.innerWidth / 2) return;
        const target = e.target as HTMLElement | null;
        if (target && target.closest("button,.sk-btn,.pause,.settle")) return;
        this.joyActive = e.pointerId;
        this.joyCenterX = e.clientX;
        this.joyCenterY = e.clientY;
        this.joyEl.classList.add("active");
        this.joyEl.style.left = e.clientX + "px";
        this.joyEl.style.top = e.clientY + "px";
        this.joyEl.style.bottom = "auto";
        this.joyEl.style.transform = "translate(-50%,-50%)";
        this.stickEl.style.transform = "translate(-50%,-50%)";
        this.joyX = 0;
        this.joyY = 0;
        e.preventDefault();
      },
      { passive: false },
    );
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== this.joyActive) return;
        const max = (this.joyEl.offsetWidth || 118) / 2;
        let dx = e.clientX - this.joyCenterX;
        let dy = e.clientY - this.joyCenterY;
        const len = Math.hypot(dx, dy);
        if (len > max) {
          dx = (dx / len) * max;
          dy = (dy / len) * max;
        }
        this.stickEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.joyX = dx / max;
        this.joyY = dy / max;
      },
      { passive: true },
    );
    const endJoy = (e: PointerEvent): void => {
      if (e.pointerId === this.joyActive) this.resetJoystick();
    };
    window.addEventListener("pointerup", endJoy);
    window.addEventListener("pointercancel", endJoy);
    window.addEventListener("blur", () => this.resetJoystick());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.resetJoystick();
    });

    this.applyMode();

    // 运行中自动识别首次真实输入的主设备
    window.addEventListener(
      "pointerdown",
      (e) => {
        this.setMode(e.pointerType === "touch" || e.pointerType === "pen" ? "touch" : "pc");
      },
      true,
    );
  }

  private q(sel: string): HTMLElement {
    const el = this.root.querySelector(sel);
    if (!el) throw new Error("HUD 缺少元素 " + sel);
    return el as HTMLElement;
  }

  setMode(mode: "pc" | "touch"): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.applyMode();
    this.onModeChange?.(mode);
  }

  private applyMode(): void {
    this.root.classList.toggle("touch", this.mode === "touch");
    this.root.classList.toggle("pc", this.mode === "pc");
    if (this.mode === "pc") this.resetJoystick();
  }

  /** 显示 / 隐藏整套玩法 HUD（主菜单、启动页、剧情界面时隐藏） */
  setVisible(visible: boolean): void {
    this.root.style.display = visible ? "block" : "none";
    if (!visible) {
      this.pauseEl.style.display = "none";
      this.settleEl.style.display = "none";
      this.settled = false;
      this.resetJoystick();
    }
  }

  setLevelName(name: string): void {
    this.levelNameEl.textContent = name;
  }

  /** 教学横幅：step 传 null 隐藏 */
  setTutorial(step: number | null, total: number, text = ""): void {
    if (step === null) {
      this.tutorialEl.style.display = "none";
      return;
    }
    this.tutorialEl.style.display = "flex";
    this.tutStepEl.textContent = `教学 ${step + 1}/${total}`;
    this.tutTextEl.textContent = text;
  }

  /** 音量滑块同步（暂停页）；v 0..1，0 即静音 */
  setVolume(v: number): void {
    const pct = Math.round(Math.max(0, Math.min(1, v)) * 100);
    this.pauseVol.value = String(pct);
    this.pauseVolVal.textContent = `${pct}%`;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pauseEl.style.display = paused ? "flex" : "none";
    if (paused) this.resetJoystick();
  }

  /** 摇杆复位：圆心回到基础位置，方向归零 */
  private resetJoystick(): void {
    this.joyActive = null;
    this.joyX = 0;
    this.joyY = 0;
    if (this.stickEl) this.stickEl.style.transform = "translate(-50%,-50%)";
    if (this.joyEl) {
      this.joyEl.classList.remove("active");
      this.joyEl.style.left = "";
      this.joyEl.style.top = "";
      this.joyEl.style.bottom = "";
      this.joyEl.style.transform = "";
    }
  }

  handleEvent(ev: FxEvent): void {
    switch (ev.type) {
      case "sweep":
        this.pulse(this.sweepBtn);
        break;
      case "sweep-denied":
        this.deny(this.sweepBtn);
        break;
      case "dash-start":
        this.pulse(this.dashBtn);
        break;
      case "dash-denied":
        this.deny(this.dashBtn);
        break;
      case "boost-picked": {
        const name = CONFIG.buff.defs[ev.buff as BuffId]?.name ?? "增幅";
        const el = document.createElement("div");
        el.className = "pickup-fly";
        el.textContent = `+ ${name}`;
        this.root.appendChild(el);
        setTimeout(() => el.remove(), 850);
        break;
      }
      case "block-destroyed": {
        const now = performance.now();
        if (now - this.lastScorePop > 70) {
          this.lastScorePop = now;
          const box = this.q("#scorebox");
          box.classList.remove("bump");
          void box.offsetWidth;
          box.classList.add("bump");
        }
        break;
      }
      default:
        break;
    }
  }

  private pulse(el: HTMLElement): void {
    el.classList.remove("pop");
    void el.offsetWidth;
    el.classList.add("pop");
  }

  private deny(el: HTMLElement): void {
    el.classList.remove("deny");
    void el.offsetWidth;
    el.classList.add("deny");
  }

  private renderStars(el: HTMLElement, count: number, lit: number): void {
    el.innerHTML = Array.from({ length: count }, (_, i) => `<i class="cstar${i < lit ? " on" : ""}"></i>`).join("");
  }

  update(game: Game): void {
    this.scoreEl.textContent = fmt(game.score);

    const pct = Math.round((game.energy.current / game.energy.max) * 100);
    this.energyFill.style.width = pct + "%";
    const ov = game.energy.overloadRemaining > 0;
    this.energyFill.style.background = ov ? "linear-gradient(90deg,#6ee9ff,#ff8be0,#ffe27a)" : "#f5c542";
    this.energyText.textContent = ov
      ? `星潮共鸣 ${game.energy.overloadRemaining.toFixed(1)}s · 技能无冷却`
      : `星能 ${pct}%`;
    this.root.classList.toggle("resonance", ov);
    this.root.classList.toggle("low", !ov && pct < 20);

    // 目标档位：到达的档位点亮，其余压暗
    const reached = game.phase === "playing" ? this.tierCount(game) : 0;
    const tierKey = `${game.tiers.join(",")}|${reached}`;
    if (tierKey !== this.tierKey) {
      this.tierKey = tierKey;
      this.tierEl.innerHTML = game.tiers
        .map((t, i) => `<i class="tv${i < reached ? " on" : ""}">${fmt(t)}</i>`)
        .join("");
    }

    const p = game.player;
    const maxCharges = game.sweepMaxCharges();
    const dashCd = p.dashCooldown;

    // 环扫：充能四角星（亮一颗 = 一格）
    const sweepKey = `${maxCharges}|${p.sweepCharges}|${ov ? 1 : 0}`;
    if (sweepKey !== this.sweepStarsKey) {
      this.sweepStarsKey = sweepKey;
      this.renderStars(this.sweepStarsEl, maxCharges, ov ? maxCharges : p.sweepCharges);
    }
    // 突进：满时亮起（冷却结束常亮）
    const dashKey = `${ov ? 1 : 0}|${dashCd <= 0 ? 1 : 0}`;
    if (dashKey !== this.dashStarsKey) {
      this.dashStarsKey = dashKey;
      this.renderStars(this.dashStarsEl, 1, ov || dashCd <= 0 ? 1 : 0);
    }

    // 环扫：充能中灰色半径绕圈（每转满一圈 +1 格），满了/共鸣常亮金色
    const sweepFull = ov || p.sweepCharges >= maxCharges;
    const sweepTotal = game.sweepRechargeSec();
    let sweepRemain = 0;
    if (!sweepFull && sweepTotal > 0) {
      sweepRemain = Math.max(0, Math.min(1, p.sweepRecharge / sweepTotal)) * 100;
    }
    this.sweepRing.style.setProperty("--remain", sweepRemain.toFixed(1));
    this.sweepRing.classList.toggle("ready", sweepFull && !ov);
    this.sweepRing.classList.toggle("over", ov);
    this.sweepBtn.classList.toggle("ready", sweepFull && !ov);
    this.sweepBtn.classList.toggle("over", ov);
    this.sweepBtn.classList.toggle("cooling", !sweepFull && !ov);

    // 突进：灰色半径绕圈减冷却，结束常亮金色
    const dashTotal = game.dashCooldownSec();
    const dashReady = ov || dashCd <= 0;
    const dashRemain = !dashReady && dashTotal > 0 ? Math.max(0, Math.min(1, dashCd / dashTotal)) * 100 : 0;
    this.dashRing.style.setProperty("--remain", dashRemain.toFixed(1));
    this.dashRing.classList.toggle("ready", dashReady && !ov);
    this.dashRing.classList.toggle("over", ov);
    this.dashBtn.classList.toggle("ready", dashReady && !ov);
    this.dashBtn.classList.toggle("over", ov);
    this.dashBtn.classList.toggle("cooling", !dashReady && !ov);

    // 净化增幅列表
    const ids = Object.keys(game.buffs) as BuffId[];
    const active = ids.filter((id) => game.buffs[id] > 0);
    this.buffsEl.style.display = active.length > 0 ? "flex" : "none";
    this.buffsEl.innerHTML = active
      .map((id) => `<span>${CONFIG.buff.defs[id].name} Lv.${game.buffs[id]}</span>`)
      .join("");

    // 章末首领血条（顶部中间放大）与左下介绍
    const boss = game.boss;
    if (boss && boss.phase !== "defeated") {
      this.bossBarEl.style.display = "flex";
      this.bossIntroEl.classList.add("on");
      const key = `${boss.hp}/${boss.maxHp}`;
      if (key !== this.bossPipsKey) {
        this.bossPipsKey = key;
        this.bossPipsEl.innerHTML = Array.from({ length: boss.maxHp }, (_, i) =>
          `<span class="bpip${i < boss.hp ? "" : " empty"}"></span>`,
        ).join("");
      }
      this.bossWarnEl.classList.toggle("on", boss.phase === "telegraph");
    } else {
      this.bossBarEl.style.display = "none";
      this.bossIntroEl.classList.remove("on");
      this.bossWarnEl.classList.remove("on");
      this.bossPipsKey = "";
    }

    // 提示条
    const latest = game.toasts.length > 0 ? game.toasts[game.toasts.length - 1] : null;
    this.toastEl.textContent = latest ? latest.text : "";
    this.toastEl.style.opacity = latest ? String(Math.min(1, latest.ttl / 0.5)) : "0";
  }

  private tierCount(game: Game): number {
    let n = 0;
    for (const t of game.tiers) if (game.score >= t) n++;
    return n;
  }

  showSettle(r: GameResult, info: SettleInfo): void {
    if (this.settleShown) return;
    this.settleShown = true;
    this.settled = true;
    this.resetJoystick();
    const cleared = r.reason === "cleared";
    this.settlePlace.textContent = `${info.galaxyName} · ${info.levelName}`;
    this.settleStatus.textContent = cleared ? "航行完成" : "航行中断";
    this.settleMeta.innerHTML = `达成 <b>${r.tiersReached}</b> / ${info.totalTiers} 档 · 用时 <b>${r.timeSec.toFixed(0)}</b> 秒`;
    this.settleBest.classList.toggle("on", info.newBest);
    this.settleNextBtn.hidden = !info.hasNext;
    this.settleNextBtn.style.display = info.hasNext ? "" : "none";
    // 无下一关（首发 1-6 收尾）：主按钮返回主菜单
    this.settleMenuBtn.classList.toggle("primary", !info.hasNext);
    this.settleEl.style.display = "flex";

    // 得分滚动增长（破纪录时更有仪式感）
    this.stopSettleAnim();
    const target = Math.max(0, Math.round(r.score));
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || target === 0) {
      this.settleScore.textContent = fmt(target);
    } else {
      const t0 = performance.now();
      const dur = 900;
      const tick = (now: number): void => {
        if (!this.settleShown) return;
        const k = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        this.settleScore.textContent = fmt(target * eased);
        if (k < 1) {
          this.settleRaf = requestAnimationFrame(tick);
        } else {
          this.settleRaf = null;
          this.settleScore.textContent = fmt(target);
        }
      };
      this.settleRaf = requestAnimationFrame(tick);
    }
  }

  private stopSettleAnim(): void {
    if (this.settleRaf !== null) {
      cancelAnimationFrame(this.settleRaf);
      this.settleRaf = null;
    }
  }

  hideSettle(): void {
    this.stopSettleAnim();
    this.settleShown = false;
    this.settled = false;
    this.settleEl.style.display = "none";
    this.resetJoystick();
  }
}

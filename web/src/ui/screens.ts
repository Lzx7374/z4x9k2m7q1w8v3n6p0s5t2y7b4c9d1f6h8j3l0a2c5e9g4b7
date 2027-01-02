import { CONFIG } from "../core/config";
import { STORIES } from "../core/story";
import type { Settings, QualitySetting } from "../core/settings";

export interface LevelListItem {
  name: string;
  size: string;
  locked: boolean;
  best: number;
  cleared: boolean;
}

export interface MenuInfo {
  levels: LevelListItem[];
  clearedCount: number;
  totalLevels: number;
  bestTotal: number;
  hasSave: boolean;
  resumeName: string;
}

type ModalName = "levels" | "gallery" | "settings";

/** 全屏剧情每张卡的强调色 */
const STORY_ACCENTS = ["#6ee9ff", "#ffd166", "#ff8be0", "#8dffd0", "#b39dff"];

/**
 * 屏幕层：启动页 → 主菜单 → 剧情卡 → 星图/图鉴/设置/关于。
 * 玩法内 HUD 由 hud.ts 负责；本层在玩法时全部隐藏。
 */
export class Screens {
  private root: HTMLElement;
  private launchEl!: HTMLElement;
  private menuEl!: HTMLElement;
  private storyEl!: HTMLElement;
  private levelsEl!: HTMLElement;
  private galleryEl!: HTMLElement;
  private settingsEl!: HTMLElement;
  private aboutEl!: HTMLElement;
  private menuInfo: MenuInfo | null = null;
  private settings: Settings;
  private modal: ModalName | null = null;

  private storyCards: { tag: string; speaker?: string; title: string; text: string }[] = [];
  private storyIndex = 0;
  private storyDone: (() => void) | null = null;
  private typeTimer: number | null = null;
  private typeFull = "";
  private typePos = 0;
  private typing = false;
  private launchDone: (() => void) | null = null;
  private pendingHash: string | null = null;
  private clearArmedAt = 0;

  onStart: (() => void) | null = null;
  onContinue: (() => void) | null = null;
  onSelectLevel: ((index: number) => void) | null = null;
  onSettingsChanged: ((s: Settings) => void) | null = null;
  onClearProgress: (() => void) | null = null;
  onUiClick: (() => void) | null = null;

  constructor(container: HTMLElement, initialSettings: Settings) {
    this.settings = { ...initialSettings };
    const style = document.createElement("style");
    style.textContent = `
      #screens{position:fixed;inset:0;z-index:60;font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#e8f1ff;pointer-events:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
      #screens button{font-family:inherit}
      #screens .screen{position:absolute;inset:0;display:none;box-sizing:border-box;pointer-events:auto}
      #screens .screen.open{display:flex}
      #screens .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:10px 22px;border-radius:12px;border:1px solid rgba(120,200,255,.4);background:rgba(20,34,60,.55);color:#e6f2ff;font-size:15px;cursor:pointer;touch-action:manipulation;transition:transform .08s ease,background .15s ease,border-color .15s ease,box-shadow .15s ease}
      #screens .btn:hover{background:rgba(40,70,120,.62);border-color:rgba(140,220,255,.7)}
      #screens .btn:active{transform:scale(.96)}
      #screens .btn.primary{background:linear-gradient(135deg,#2a9df4,#6ee9ff 55%,#ff8be0);border:none;color:#06101f;font-weight:800;box-shadow:0 8px 24px rgba(80,180,255,.28)}
      #screens .btn.primary:hover{filter:brightness(1.06)}
      #screens .btn.ghost{background:rgba(10,18,36,.6)}
      #screens .btn.danger{border-color:rgba(255,110,130,.5);background:rgba(120,24,40,.35);color:#ffd6dc}
      #screens .btn:disabled{opacity:.42;cursor:not-allowed;filter:grayscale(.4)}
      #screens .btn.small{min-height:44px;padding:8px 16px;font-size:13px}
      #screens button:focus-visible{outline:2px solid #9ff2ff;outline-offset:2px}

      /* ---------- 启动页 ---------- */
      #screens .launch{justify-content:center;align-items:center;flex-direction:column;background:radial-gradient(ellipse at 50% 40%,#2b2f36 0%,#191c21 55%,#0c0e12 100%);overflow:hidden}
      #screens .launch::before{content:"";position:absolute;inset:-20%;background-image:radial-gradient(1.5px 1.5px at 12% 22%,#bdefff 60%,transparent),radial-gradient(1.5px 1.5px at 78% 18%,#ffd1f5 60%,transparent),radial-gradient(1.2px 1.2px at 33% 74%,#b8fff0 60%,transparent),radial-gradient(1.6px 1.6px at 86% 68%,#ffe9a8 60%,transparent),radial-gradient(1.2px 1.2px at 55% 42%,#ffffff 60%,transparent),radial-gradient(1.4px 1.4px at 20% 58%,#9fd8ff 60%,transparent);opacity:.55;animation:launchDrift 9s linear infinite alternate}
      @keyframes launchDrift{from{transform:translate3d(-12px,-8px,0) scale(1)}to{transform:translate3d(12px,10px,0) scale(1.06)}}
      #screens .launch-logo{position:relative;text-align:center;z-index:1}
      #screens .launch-title{font-size:clamp(56px,10vw,112px);font-weight:900;letter-spacing:.1em;background:linear-gradient(120deg,#eceff4 0%,#ffffff 52%,#c8d3e6 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 30px rgba(220,235,255,.28));animation:launchTitle .9s ease-out both}
      @keyframes launchTitle{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
      #screens .launch-stage{display:flex;flex-direction:column;align-items:center;z-index:1}
      #screens .launch-stage[hidden]{display:none}
      #screens .launch-bar{width:min(320px,62vw);height:6px;background:rgba(255,255,255,.14);border-radius:4px;overflow:hidden;margin:30px auto 0}
      #screens .launch-bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#2a9df4,#6ee9ff,#ff8be0);transform-origin:left;transform:scaleX(0)}
      #screens .launch-pct{margin-top:10px;font-size:13px;letter-spacing:.22em;color:#a7bcd8}

      /* ---------- 主菜单 ---------- */
      #screens .menu{align-items:stretch}
      body.menu-mode #app{background-image:linear-gradient(180deg,rgba(4,7,16,.68) 0%,rgba(4,7,16,.30) 30%,rgba(4,7,16,.24) 56%,rgba(4,7,16,.62) 82%,rgba(4,7,16,.86) 100%),url('./menu-bg.png');background-size:130% auto;background-position:center 58%;background-repeat:no-repeat;background-color:#05070e}
      body.no-canvas #app canvas{visibility:hidden}
      body.modal-open::before{content:"";position:fixed;inset:0;z-index:55;background:rgba(3,6,14,.72);pointer-events:none}
      #screens .menu-wrap{position:relative;width:100%;height:100%;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:24px;padding:calc(36px + var(--sa-top,0px)) calc(62px + var(--sa-right,0px)) calc(36px + var(--sa-bottom,0px)) calc(62px + var(--sa-left,0px));box-sizing:border-box;background:linear-gradient(90deg,rgba(4,7,16,.52) 0%,rgba(4,7,16,.24) 42%,rgba(4,7,16,.14) 68%,rgba(4,7,16,.56) 100%)}
      #screens .menu-center{width:auto;max-width:min(560px,54vw);display:flex;flex-direction:column;align-items:flex-start}
      #screens .menu-kicker{font-size:12px;letter-spacing:.42em;color:#7fd4ff;margin-bottom:10px;opacity:.85;text-align:left;white-space:nowrap}
      #screens .menu-title{font-size:clamp(46px,7vw,92px);font-weight:900;line-height:1.05;letter-spacing:.08em;margin:0;text-align:left;background:linear-gradient(135deg,#2a9df4 0%,#6ee9ff 45%,#ff8be0 80%,#ffe27a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 6px 26px rgba(80,180,255,.38)) drop-shadow(0 0 46px rgba(255,139,224,.22))}
      #screens .menu-center::after{content:"";width:min(260px,36vw);height:2px;margin-top:18px;border-radius:2px;background:linear-gradient(90deg,rgba(110,233,255,.9),rgba(255,139,224,.75),transparent);box-shadow:0 0 16px rgba(110,233,255,.6)}
      #screens .menu-actions{margin-top:0;display:flex;flex-direction:column;align-items:stretch;gap:14px;width:min(330px,38vw)}
      #screens .menu-row{display:flex;gap:12px;width:100%}
      #screens .menu-row .mbtn{flex:1;min-height:56px;align-items:center;justify-content:center;text-align:center;font-size:16px}
      #screens .mbtn.big{min-height:82px;font-size:27px;border-radius:20px;align-items:center;justify-content:center;text-align:center;letter-spacing:.16em;text-shadow:0 1px 0 rgba(255,255,255,.35)}
      #screens .mbtn.big::after{content:"";position:absolute;top:-40%;left:-60%;width:40%;height:180%;transform:rotate(22deg);background:linear-gradient(90deg,transparent,rgba(255,255,255,.42),transparent);animation:btnShine 4.2s ease-in-out infinite}
      @keyframes btnShine{0%,55%{left:-60%}85%,100%{left:130%}}
      #screens .mbtn.big small{font-size:13px;letter-spacing:.06em}
      #screens .mbtn.corner{position:absolute;top:calc(14px + var(--sa-top,0px));right:calc(16px + var(--sa-right,0px));min-height:44px;padding:8px 20px;font-size:14px;border-radius:12px;align-items:center;justify-content:center}
      #screens .menu-foot{position:absolute;bottom:calc(8px + var(--sa-bottom,0px));left:0;right:0;text-align:center;font-size:11px;letter-spacing:.14em;color:#7e93b4;opacity:.72}
      /* ---------- 星图 · 起伏星座关卡页 ---------- */
      #screens .starmap-progress{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#bfe9ff;background:rgba(10,24,46,.62);border:1px solid rgba(110,220,255,.32);border-radius:999px;padding:7px 16px;backdrop-filter:blur(10px)}
      #screens .starmap-progress b{color:#ffe27a}
      #screens .starmap-viewport{position:relative;overflow-x:auto;overflow-y:hidden;height:300px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
      #screens .starmap-viewport::-webkit-scrollbar{display:none}
      #screens .starmap-track{position:relative;height:100%;min-width:max-content;padding:0 90px}
      #screens .starmap-svg{position:absolute;inset:0;pointer-events:none;overflow:visible}
      #screens .starmap-node{position:absolute;z-index:1;width:160px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;background:none;border:none;color:#eaf4ff;cursor:pointer;padding:0;font-family:inherit}
      #screens .starmap-chap{position:absolute;top:-34px;left:50%;transform:translateX(-50%);font-size:11px;letter-spacing:.24em;color:#8fd4ff;white-space:nowrap;opacity:.85}
      #screens .lv-star-ico{width:56px;height:56px;flex:none;background:radial-gradient(circle at 35% 30%,#fff7d6,#ffd23e 62%,#c9941f);clip-path:polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);filter:drop-shadow(0 0 10px rgba(255,210,62,.55))}
      #screens .lv-star.cleared .lv-star-ico{background:radial-gradient(circle at 35% 30%,#fff9e2,#ffd23e 60%,#d89a1c);filter:drop-shadow(0 0 16px rgba(255,210,62,.85))}
      #screens .lv-star.current .lv-star-ico{background:radial-gradient(circle at 35% 30%,#eafcff,#6ee9ff 58%,#2a9df4);filter:drop-shadow(0 0 20px rgba(110,233,255,.9));animation:starPulse 1.6s ease-in-out infinite}
      @keyframes starPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.13)}}
      #screens .lv-star.locked .lv-star-ico{background:radial-gradient(circle at 35% 30%,#606b7c,#3a4250 62%,#232936);filter:drop-shadow(0 0 6px rgba(16,22,34,.8))}
      #screens .lv-star-name{font-size:13px;font-weight:800;white-space:nowrap;max-width:156px;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 6px rgba(0,0,0,.7)}
      #screens .lv-star-meta{font-size:11px;color:#9db8d8;white-space:nowrap;text-shadow:0 1px 6px rgba(0,0,0,.7)}
      #screens .lv-star:disabled{opacity:.5;cursor:not-allowed}
      #screens .lv-star:not(:disabled):hover .lv-star-name{color:#ffe27a}
      /* 艺术滑动条 */
      #screens .starmap-slider-wrap{display:flex;align-items:center;gap:12px;width:min(660px,88%);margin:6px auto 2px}
      #screens .starmap-slider-deco{font-size:13px;color:#8fd4ff;opacity:.85;text-shadow:0 0 10px rgba(110,220,255,.7)}
      #screens .starmap-slider{-webkit-appearance:none;appearance:none;flex:1;height:6px;border-radius:99px;outline:none;background:linear-gradient(90deg,rgba(110,233,255,.28),rgba(255,139,224,.42),rgba(255,226,122,.32));box-shadow:inset 0 0 6px rgba(0,0,0,.6),0 0 14px rgba(110,233,255,.22)}
      #screens .starmap-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:24px;height:24px;cursor:grab;background:radial-gradient(circle at 35% 30%,#fff8dc,#ffd23e 65%,#d89a1c);clip-path:polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);filter:drop-shadow(0 0 12px rgba(255,210,62,.9))}
      #screens .starmap-slider::-moz-range-thumb{width:24px;height:24px;border:none;cursor:grab;background:#ffd23e;clip-path:polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)}
      #screens .mbtn{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:58px;padding:10px 20px;box-sizing:border-box;border-radius:14px;border:1px solid rgba(150,220,255,.42);background:linear-gradient(135deg,rgba(26,52,92,.52),rgba(10,20,42,.42));backdrop-filter:blur(16px) saturate(1.35);-webkit-backdrop-filter:blur(16px) saturate(1.35);box-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 10px 30px rgba(0,8,26,.48);color:#eaf4ff;font-size:17px;font-weight:700;text-align:left;cursor:pointer;touch-action:manipulation;transition:transform .08s ease,border-color .15s ease,background .15s ease,box-shadow .15s ease}
      #screens .mbtn::before{content:"";position:absolute;inset:0;border-radius:inherit;background:linear-gradient(125deg,rgba(255,255,255,.20) 0%,rgba(255,255,255,.04) 32%,transparent 55%);pointer-events:none}
      #screens .mbtn small{font-size:12px;font-weight:400;color:#9ec2e8;opacity:.9}
      #screens .mbtn:hover{background:rgba(24,48,86,.8);border-color:rgba(130,225,255,.7)}
      #screens .mbtn:active{transform:scale(.97)}
      #screens .mbtn.primary{border:1px solid rgba(255,255,255,.45);background:linear-gradient(135deg,#2a9df4 0%,#6ee9ff 48%,#ff8be0 100%);color:#06101f;box-shadow:inset 0 2px 0 rgba(255,255,255,.55),0 12px 34px rgba(80,180,255,.42),0 0 30px rgba(110,233,255,.30);min-height:68px;font-size:20px}
      #screens .menu-grid{display:none}
      #screens .mbtn.primary small{color:#0b2638;opacity:.85}
      #screens .mbtn.primary:hover{filter:brightness(1.06)}
      #screens .mbtn:disabled{opacity:.45;cursor:not-allowed;filter:grayscale(.4)}
      #screens .menu-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      #screens .menu-grid .mbtn{min-height:48px;align-items:center;font-size:15px;text-align:center;padding:8px 12px}
      #screens .menu-foot{font-size:11px;color:#7f97b6;text-align:right;padding-top:2px;letter-spacing:.06em}

      /* ---------- 全屏剧情 ---------- */
      #screens .story{flex-direction:column;justify-content:space-between;background:#03050c;overflow:hidden;isolation:isolate}
      #screens .story-bg{position:absolute;inset:0;z-index:-3;pointer-events:none;background:
        radial-gradient(ellipse 95% 75% at 82% 8%,rgba(40,120,220,.36) 0%,transparent 60%),
        radial-gradient(ellipse 80% 65% at 6% 94%,rgba(180,60,170,.24) 0%,transparent 58%),
        linear-gradient(160deg,#081226 0%,#050912 48%,#02040a 100%)}
      #screens .story-glow{position:absolute;inset:-10%;z-index:-2;pointer-events:none;background:radial-gradient(circle at 76% 24%,var(--accent,#6ee9ff) 0%,transparent 42%);opacity:.24;filter:blur(14px);transition:background .5s ease}
      #screens .story-stars{position:absolute;inset:-8%;z-index:-2;pointer-events:none;opacity:.82;background-image:
        radial-gradient(1.6px 1.6px at 8% 18%,#d8f3ff 60%,transparent),
        radial-gradient(1.2px 1.2px at 22% 62%,#ffffff 60%,transparent),
        radial-gradient(1.8px 1.8px at 31% 26%,#ffe9b8 60%,transparent),
        radial-gradient(1.2px 1.2px at 44% 78%,#b7e6ff 60%,transparent),
        radial-gradient(1.5px 1.5px at 56% 14%,#ffffff 60%,transparent),
        radial-gradient(1.3px 1.3px at 63% 52%,#ffd6f4 60%,transparent),
        radial-gradient(1.9px 1.9px at 72% 30%,#e8f7ff 60%,transparent),
        radial-gradient(1.2px 1.2px at 81% 72%,#c6d8ff 60%,transparent),
        radial-gradient(1.5px 1.5px at 90% 40%,#ffffff 60%,transparent),
        radial-gradient(1.3px 1.3px at 95% 84%,#ffe9b8 60%,transparent),
        radial-gradient(1.2px 1.2px at 15% 88%,#9fd8ff 60%,transparent),
        radial-gradient(1.4px 1.4px at 38% 44%,#ffffff 60%,transparent),
        radial-gradient(1.1px 1.1px at 51% 92%,#b7e6ff 60%,transparent),
        radial-gradient(1.5px 1.5px at 68% 82%,#ffffff 60%,transparent);
        animation:storyStars 18s ease-in-out infinite alternate}
      @keyframes storyStars{from{transform:translate3d(-10px,-8px,0) scale(1)}to{transform:translate3d(12px,10px,0) scale(1.05)}}
      #screens .story-orb{position:absolute;z-index:-1;right:-9vw;top:-16vh;width:min(66vw,780px);aspect-ratio:1;border-radius:50%;pointer-events:none;opacity:.5;
        background:radial-gradient(circle at 36% 34%,rgba(255,255,255,.28) 0%,transparent 30%),radial-gradient(circle at 50% 50%,transparent 56%,var(--accent,#6ee9ff) 57%,transparent 58.4%),radial-gradient(circle at 50% 50%,transparent 66%,rgba(255,139,224,.55) 66.6%,transparent 67.6%),radial-gradient(circle at 50% 50%,rgba(30,70,130,.42) 0%,rgba(8,16,34,.1) 62%,transparent 68%);
        filter:drop-shadow(0 0 60px rgba(90,170,255,.25));animation:storyOrb 12s ease-in-out infinite alternate}
      @keyframes storyOrb{from{transform:translate3d(0,0,0) rotate(-4deg)}to{transform:translate3d(-14px,18px,0) rotate(4deg)}}
      #screens .story-no{position:absolute;z-index:-1;right:4vw;bottom:4vh;font-size:clamp(130px,27vw,340px);font-weight:900;line-height:.8;letter-spacing:-.04em;color:transparent;-webkit-text-stroke:1px rgba(160,220,255,.14);pointer-events:none;font-variant-numeric:tabular-nums}
      #screens .story-head{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;padding:calc(20px + var(--sa-top,0px)) calc(36px + var(--sa-right,0px)) 0 calc(36px + var(--sa-left,0px))}
      #screens .story-brand{display:flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.34em;color:#8fd4ff;opacity:.85}
      #screens .story-brand::before{content:"";width:22px;height:22px;flex:none;background:linear-gradient(135deg,var(--accent,#6ee9ff),#ff8be0);clip-path:polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)}
      #screens .story-top{display:flex;align-items:center;gap:10px;font-size:12px;letter-spacing:.08em;color:#9fc3e8}
      #screens .story-tag{color:var(--accent,#6ee9ff);font-weight:700;padding:5px 13px;border-radius:999px;border:1px solid rgba(140,220,255,.3);background:rgba(8,14,30,.55);letter-spacing:.12em}
      #screens .story-count{font-variant-numeric:tabular-nums;letter-spacing:.14em;color:#bfe0ff}
      #screens .story-stage{position:relative;z-index:2;flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:14px;width:100%;max-width:1280px;margin:0 auto;padding:20px calc(46px + var(--sa-right,0px)) 0 calc(46px + var(--sa-left,0px));box-sizing:border-box;min-height:0}
      #screens .story-stage.in{animation:storyIn .42s cubic-bezier(.2,.8,.2,1) both}
      @keyframes storyIn{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
      #screens .story-speaker{display:inline-flex;align-self:flex-start;align-items:center;gap:10px;padding:7px 16px 7px 10px;border-radius:999px;background:rgba(8,14,30,.68);border:1px solid rgba(140,220,255,.3);font-size:14px;font-weight:700;color:#ffe27a;letter-spacing:.06em}
      #screens .story-speaker::before{content:"";width:24px;height:24px;border-radius:50%;flex:none;background:linear-gradient(135deg,var(--accent,#6ee9ff),#ff8be0);box-shadow:0 0 14px var(--accent,#6ee9ff)}
      #screens .story-title{margin:0;font-size:clamp(30px,4.6vw,58px);font-weight:900;line-height:1.12;letter-spacing:.04em;color:#fff;text-shadow:0 4px 30px rgba(0,0,0,.65),0 0 46px rgba(110,200,255,.16)}
      #screens .story-text{margin:0;max-width:1040px;min-height:3.9em;font-size:clamp(16px,1.85vw,23px);line-height:1.95;letter-spacing:.02em;color:#dbe8fa;text-shadow:0 2px 14px rgba(0,0,0,.7)}
      #screens .story-text.typing::after{content:"";display:inline;border-right:2px solid var(--accent,#6ee9ff);margin-left:3px;animation:storyCaret .9s steps(2) infinite}
      @keyframes storyCaret{0%,100%{opacity:1}50%{opacity:0}}
      #screens .story-foot{position:relative;z-index:2;display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding:16px calc(46px + var(--sa-right,0px)) calc(20px + var(--sa-bottom,0px)) calc(46px + var(--sa-left,0px))}
      #screens .story-dots{display:flex;align-items:center;gap:7px}
      #screens .story-dots i{display:block;width:20px;height:4px;border-radius:2px;background:rgba(255,255,255,.16);transition:width .25s ease,background .25s ease}
      #screens .story-dots i.done{background:rgba(160,220,255,.5)}
      #screens .story-dots i.on{width:36px;background:linear-gradient(90deg,var(--accent,#6ee9ff),#ff8be0)}
      #screens .story-hint{font-size:12px;color:#9bb4d2;opacity:.85;letter-spacing:.06em;animation:storyHintPulse 1.8s ease-in-out infinite}
      @keyframes storyHintPulse{50%{opacity:.45}}
      #screens .story-actions{display:flex;align-items:center;gap:12px;margin-left:auto}
      #screens .story-actions .btn{min-width:124px;min-height:50px;font-size:16px}

      /* ---------- 弹窗面板（星图/图鉴/设置/关于） ---------- */
      #screens .modal{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(3,6,14,.8);padding:14px;pointer-events:auto}
      #screens .modal.open{display:flex}
      #screens .panel{width:min(760px,94vw);max-height:90dvh;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;background:linear-gradient(165deg,rgba(18,30,54,.98),rgba(8,13,26,.98));border:1px solid rgba(120,210,255,.32);border-radius:18px;padding:20px 22px;box-shadow:0 24px 80px rgba(0,0,0,.6)}
      #screens .panel-head{display:flex;justify-content:space-between;align-items:center;gap:10px}
      #screens .panel-kicker{font-size:11px;letter-spacing:.32em;color:#7fd4ff;opacity:.85}
      #screens .panel-title{font-size:20px;font-weight:800;color:#fff;margin-top:2px}
      #screens .panel-body{overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
      #screens .panel-hint{font-size:12px;color:#8fa9c8;line-height:1.5}

      #screens .lv-row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;min-height:52px;box-sizing:border-box;padding:9px 14px;border-radius:12px;border:1px solid rgba(110,200,255,.32);background:rgba(30,62,110,.34);color:#eaf4ff;font-size:14px;text-align:left;cursor:pointer;touch-action:manipulation}
      #screens .lv-row:hover{background:rgba(40,84,146,.5)}
      #screens .lv-row:active{transform:scale(.99)}
      #screens .lv-row.locked{opacity:.45;cursor:not-allowed;background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.12)}
      #screens .lv-row.cleared{border-color:rgba(255,220,140,.6)}
      #screens .lv-main{display:flex;flex-direction:column;gap:2px;min-width:0}
      #screens .lv-name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #screens .lv-meta{font-size:11px;color:#8fb6dc}
      #screens .lv-side{font-size:12px;color:#ffd98a;white-space:nowrap}
      #screens .lv-row.locked .lv-side{color:#9fb2cc}

      #screens .gal-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      #screens .gal-card{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
      #screens .gal-icon{flex:none;width:42px;height:42px;border-radius:10px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25),0 4px 12px rgba(0,0,0,.3)}
      #screens .gal-icon.star{clip-path:polygon(25% 3%,75% 3%,100% 50%,75% 97%,25% 97%,0% 50%);border-radius:0}
      #screens .gal-name{font-size:14px;font-weight:700;color:#fff}
      #screens .gal-tag{font-size:11px;color:#ffe27a;margin:2px 0 4px}
      #screens .gal-desc{font-size:12px;line-height:1.55;color:#b9cbe2}

      #screens .set-row{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08)}
      #screens .set-name{font-size:14px;font-weight:600}
      #screens .set-desc{font-size:11px;color:#8da8c8;margin-top:2px}
      #screens .set-ctl{display:flex;align-items:center;gap:10px;flex:none}
      #screens input[type=range]{width:min(200px,34vw);accent-color:#6ee9ff}
      #screens .seg{display:flex;border:1px solid rgba(120,200,255,.35);border-radius:10px;overflow:hidden}
      #screens .seg button{min-height:38px;padding:6px 12px;border:none;background:rgba(10,20,40,.5);color:#cfe2f7;font-size:13px;cursor:pointer;touch-action:manipulation}
      #screens .seg button.on{background:linear-gradient(135deg,#2a9df4,#6ee9ff);color:#06101f;font-weight:700}
      #screens .set-about{margin-top:14px;padding-top:14px;border-top:1px solid rgba(120,200,255,.18);display:flex;flex-direction:column;gap:6px}
      #screens .set-about .about-title{font-size:20px}
      #screens .set-danger{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding-top:4px}
      #screens .hint-ok{font-size:12px;color:#9ff2c4}

      #screens .about-box{text-align:center;align-items:center}
      #screens .about-title{font-size:26px;font-weight:900;background:linear-gradient(120deg,#6ee9ff,#ff8be0,#ffe27a);-webkit-background-clip:text;background-clip:text;color:transparent}
      #screens .about-line{font-size:13px;color:#cfe0f3;margin:4px 0}
      #screens .about-line.dim{color:#8fa9c8;font-size:12px}

      /* 小屏 / 手机横屏适配 */
      @media (max-width: 900px), (max-height: 540px){
        #screens .menu-wrap{padding:calc(30px + var(--sa-top,0px)) calc(24px + var(--sa-right,0px)) calc(26px + var(--sa-bottom,0px)) calc(24px + var(--sa-left,0px));gap:14px}
        #screens .menu-center{max-width:52vw}
        #screens .menu-kicker{font-size:10px;letter-spacing:.26em}
        #screens .menu-actions{width:min(260px,42vw);gap:10px}
        #screens .menu-tag{font-size:12px;margin-top:8px;line-height:1.45}
        #screens .menu-progress{margin-top:10px;font-size:11px;padding:5px 10px}
        #screens .menu-best{margin-top:4px;font-size:11px}
        #screens .menu-right{width:min(280px,42vw);gap:7px}
        #screens .mbtn{min-height:46px;padding:7px 14px;font-size:15px}
        #screens .mbtn.primary{min-height:54px;font-size:17px}
        #screens .menu-grid{gap:7px}
        #screens .menu-grid .mbtn{min-height:40px;font-size:13px}
        #screens .story-head{padding:calc(10px + var(--sa-top,0px)) calc(20px + var(--sa-right,0px)) 0 calc(20px + var(--sa-left,0px));gap:8px}
        #screens .story-brand{font-size:10px;letter-spacing:.24em}
        #screens .story-brand::before{width:17px;height:17px}
        #screens .story-tag{font-size:11px;padding:4px 10px}
        #screens .story-count{font-size:11px}
        #screens .story-stage{padding:10px calc(22px + var(--sa-right,0px)) 0 calc(22px + var(--sa-left,0px));gap:8px}
        #screens .story-speaker{font-size:12px;padding:4px 12px 4px 7px}
        #screens .story-speaker::before{width:18px;height:18px}
        #screens .story-title{font-size:clamp(22px,4.4vw,34px)}
        #screens .story-text{font-size:clamp(13px,1.95vw,16px);line-height:1.68;min-height:3.4em}
        #screens .story-foot{padding:8px calc(22px + var(--sa-right,0px)) calc(10px + var(--sa-bottom,0px)) calc(22px + var(--sa-left,0px));gap:10px}
        #screens .story-hint{font-size:11px}
        #screens .story-actions{gap:8px}
        #screens .story-actions .btn{min-width:98px;min-height:44px;font-size:14px;padding:8px 16px}
        #screens .story-no{font-size:clamp(90px,22vw,200px);opacity:.7}
        #screens .story-orb{right:-22vw;top:-30vh;width:min(88vw,560px)}
        #screens .btn{min-height:42px;padding:8px 16px;font-size:14px}
        #screens .panel{padding:14px 16px;gap:8px;max-height:92dvh}
        #screens .panel-title{font-size:17px}
        #screens .gal-grid{gap:7px}
        #screens .gal-card{padding:8px 10px;gap:8px}
        #screens .gal-icon{width:32px;height:32px}
        #screens .set-row{padding:7px 10px}
        #screens .lv-row{min-height:44px;padding:7px 10px}
        #screens .menu-foot{display:none}
      }
      /* 章节剧情改为一页式航行日志，让短文本与场景留白共同承担叙事。 */
      #screens .story{background:#050914}
      #screens .story-bg{background:radial-gradient(ellipse 68% 84% at 82% 44%,rgba(30,90,160,.2),transparent 72%),linear-gradient(120deg,#070d19,#04070d 62%,#050914)}
      #screens .story-glow{inset:0 0 0 38%;opacity:.1;filter:blur(26px)}
      #screens .story-stars{opacity:.48}
      #screens .story-orb{right:-12vw;top:50%;width:min(56vw,680px);transform:translateY(-50%);opacity:.42}
      #screens .story-no{right:5vw;bottom:5vh;color:transparent;-webkit-text-stroke:1px rgba(160,220,255,.1)}
      #screens .story-head{padding:calc(24px + var(--sa-top,0px)) calc(5vw + var(--sa-right,0px)) 0 calc(5vw + var(--sa-left,0px))}
      #screens .story-brand{font-size:10px;letter-spacing:.28em;color:#a6bdd8}
      #screens .story-tag{border:0;border-left:2px solid var(--accent,#6ee9ff);border-radius:0;padding:3px 0 3px 10px;background:none;color:#a9bfd9;font-size:11px;letter-spacing:.12em}
      #screens .story-stage{justify-content:center;gap:18px;width:min(680px,62vw);max-width:none;min-height:250px;margin:0 auto 4vh 5vw;padding:28px 34px;border:1px solid rgba(166,205,245,.15);border-radius:20px;background:linear-gradient(130deg,rgba(9,17,31,.78),rgba(8,14,25,.52));box-shadow:0 30px 100px rgba(0,0,0,.25);backdrop-filter:blur(14px)}
      #screens .story-speaker{padding:0;border:0;border-radius:0;background:none;color:#8ccaf0;font-size:12px;letter-spacing:.1em}
      #screens .story-speaker::before{width:7px;height:7px;box-shadow:0 0 12px var(--accent,#6ee9ff)}
      #screens .story-title{font-size:clamp(26px,3.4vw,44px);letter-spacing:.015em;text-shadow:0 2px 24px rgba(0,0,0,.4)}
      #screens .story-text{max-width:560px;min-height:3em;font-size:clamp(15px,1.3vw,18px);line-height:1.85;color:#c4d3e5;text-shadow:none}
      #screens .story-foot{padding:12px calc(5vw + var(--sa-right,0px)) calc(20px + var(--sa-bottom,0px)) calc(5vw + var(--sa-left,0px))}
      #screens .story-hint{animation:none;color:#8296ae}
      #screens .story-actions .btn{min-width:108px;min-height:44px;border-radius:12px}
      @media(max-width:900px),(max-height:540px){
        #screens .story-head{padding:calc(12px + var(--sa-top,0px)) calc(20px + var(--sa-right,0px)) 0 calc(20px + var(--sa-left,0px))}
        #screens .story-orb{right:-26vw;top:46%;width:min(80vw,520px)}
        #screens .story-stage{width:auto;max-width:680px;min-height:0;margin:0 20px 2vh;padding:20px 22px;gap:12px}
        #screens .story-title{font-size:clamp(23px,4.4vw,36px)}
        #screens .story-text{font-size:clamp(14px,2vw,17px);line-height:1.7;min-height:0}
        #screens .story-foot{padding:8px 20px calc(12px + var(--sa-bottom,0px))}
      }
      @media(prefers-reduced-motion:reduce){#screens .story-stars,#screens .story-orb{animation:none!important}#screens .story-stage.in{animation:none!important}}
    `;
    document.head.appendChild(style);

    this.root = document.createElement("div");
    this.root.id = "screens";
    this.root.innerHTML = this.markup();
    container.appendChild(this.root);

    this.launchEl = this.q("#scr-launch");
    this.menuEl = this.q("#scr-menu");
    this.storyEl = this.q("#scr-story");
    this.levelsEl = this.q("#scr-levels");
    this.galleryEl = this.q("#scr-gallery");
    this.settingsEl = this.q("#scr-settings");

    this.bindEvents();
    this.buildGallery();
    this.refreshSettingsUi();
  }

  private q(sel: string): HTMLElement {
    const el = this.root.querySelector(sel);
    if (!el) throw new Error("Screens 缺少元素 " + sel);
    return el as HTMLElement;
  }

  private markup(): string {
    const buffCards = Object.entries(CONFIG.buff.defs)
      .map(([id, d]) => {
        const factor = "factor" in d ? (d as { factor: number }).factor : 0.7;
        const step = "step" in d ? (d as { step: number }).step : 1;
        let extra = "";
        if (id === "drill") extra = `每级 ×${factor}（环扫光波充能 4s → ${(4 * factor).toFixed(1)}s）`;
        else if (id === "gearbox") extra = `每级 ×${factor}（光刃突进冷却 5s → ${(5 * factor).toFixed(1)}s）`;
        else if (id === "widen") extra = `每级 +${step}px 光刃突进作用范围`;
        else if (id === "spinSpeed") extra = `每级 环扫光波充能上限 +${step}`;
        else extra = `每级 环扫光波范围 +1 圈（3×3 → 5×5 → 7×7）`;
        return `<div class="gal-card"><div class="gal-icon" style="background:linear-gradient(135deg,#9be7ff,#ffb3f0)"></div><div><div class="gal-name">${d.name}</div><div class="gal-tag">${d.desc} · 可叠 ${d.maxLevel} 级</div><div class="gal-desc">${extra}</div></div></div>`;
      })
      .join("");
    return `
      <section class="screen launch" id="scr-launch">
        <div class="launch-stage" id="launch-stage-logo">
          <div class="launch-logo"><div class="launch-title">晶蚀航线</div></div>
        </div>
        <div class="launch-stage" id="launch-stage-loading" hidden>
          <div class="launch-logo"><div class="launch-title">晶蚀航线</div></div>
          <div class="launch-bar"><i id="launch-bar-fill"></i></div>
          <div class="launch-pct" id="launch-pct">0%</div>
        </div>
      </section>

      <section class="screen menu" id="scr-menu">
        <button class="mbtn corner" id="menu-settings">设置</button>
        <div class="menu-wrap">
          <div class="menu-center">
            <div class="menu-kicker">CRYSTAL ROUTE · STAR YEAR 418</div>
            <h1 class="menu-title">晶蚀航线</h1>
          </div>
          <div class="menu-actions">
            <button class="mbtn primary big" id="menu-start">开始航行<small id="menu-start-sub">从序章启航</small></button>
            <div class="menu-row">
              <button class="mbtn" id="menu-levels">星图</button>
              <button class="mbtn" id="menu-gallery">图鉴</button>
            </div>
          </div>
        </div>
        <div class="menu-foot">v0.1.0</div>
      </section>

      <section class="screen story" id="scr-story" aria-label="剧情">
        <div class="story-bg"></div>
        <div class="story-glow"></div>
        <div class="story-stars"></div>
        <div class="story-orb"></div>
        <div class="story-no" id="story-no">01</div>
        <header class="story-head">
          <div class="story-brand">CRYSTAL ROUTE</div>
          <div class="story-top"><span class="story-tag" id="story-tag"></span><span class="story-count" id="story-progress"></span></div>
        </header>
        <main class="story-stage" id="story-stage">
          <div class="story-speaker" id="story-speaker"></div>
          <h2 class="story-title" id="story-title"></h2>
          <p class="story-text" id="story-text"></p>
        </main>
        <footer class="story-foot">
          <div class="story-dots" id="story-dots"></div>
          <div class="story-hint" id="story-hint"></div>
          <div class="story-actions">
            <button class="btn ghost" id="story-skip">跳过剧情</button>
            <button class="btn primary" id="story-next">继续</button>
          </div>
        </footer>
      </section>

      <section class="modal" id="scr-levels">
        <div class="panel">
          <div class="panel-head">
            <div><div class="panel-kicker">STAR MAP</div><div class="panel-title">星图 · 关卡选择</div></div>
            <button class="btn ghost small" id="levels-back">返回</button>
          </div>
          <div class="starmap-progress" id="starmap-progress"></div>
          <div class="starmap-viewport" id="starmap-viewport"><div class="starmap-track" id="screen-levels-list"></div></div>
          <div class="starmap-slider-wrap"><span class="starmap-slider-deco">✦</span><input type="range" class="starmap-slider" id="starmap-slider" min="0" max="1000" value="0" aria-label="星图滑动条" /><span class="starmap-slider-deco">✦</span></div>
          <div class="panel-hint">点亮所有星星：清空全场可打碎方块即通关；完成上一关解锁下一关。</div>
        </div>
      </section>

      <section class="modal" id="scr-gallery">
        <div class="panel">
          <div class="panel-head">
            <div><div class="panel-kicker">CODEX</div><div class="panel-title">图鉴 · 浊晶与增幅</div></div>
            <button class="btn ghost small" id="gallery-back">返回</button>
          </div>
          <div class="panel-body">
            <div class="panel-hint">方块</div>
            <div class="gal-grid" id="gallery-blocks"></div>
            <div class="panel-hint" style="margin-top:4px">净化增幅（触碰即可拾取，当前关卡有效，可叠 2 级）</div>
            <div class="gal-grid" id="gallery-buffs">${buffCards}</div>
            <div class="panel-hint" style="margin-top:4px">规则：每关方块铺满全场，地图随关卡增大；将场上全部可打碎方块清空即自动结算（固核浊晶不可破坏，不计入）；完成上一关后解锁下一关。</div>
          </div>
        </div>
      </section>

      <section class="modal" id="scr-settings">
        <div class="panel">
          <div class="panel-head">
            <div><div class="panel-kicker">SETTINGS</div><div class="panel-title">设置</div></div>
            <button class="btn ghost small" id="set-close">返回</button>
          </div>
          <div class="panel-body">
            <div class="set-row">
              <div><div class="set-name">主音量</div><div class="set-desc">全部提示音与音效的音量</div></div>
              <div class="set-ctl"><input type="range" id="set-volume" min="0" max="100" step="1" /><span id="set-volume-val" style="font-size:12px;color:#bfe9ff;min-width:36px;text-align:right"></span></div>
            </div>
            <div class="set-row">
              <div><div class="set-name">静音</div><div class="set-desc">临时关闭全部音效</div></div>
              <div class="set-ctl"><button class="btn ghost small" id="set-mute">关闭</button></div>
            </div>
            <div class="set-row">
              <div><div class="set-name">震屏强度</div><div class="set-desc">0 为关闭，100 为默认强度</div></div>
              <div class="set-ctl"><input type="range" id="set-shake" min="0" max="100" step="1" /><span id="set-shake-val" style="font-size:12px;color:#bfe9ff;min-width:36px;text-align:right"></span></div>
            </div>
            <div class="set-row">
              <div><div class="set-name">画质档位</div><div class="set-desc">自动按设备识别；低端机建议选「低」</div></div>
              <div class="seg" id="set-quality">
                <button data-q="auto">自动</button><button data-q="high">高</button><button data-q="mid">中</button><button data-q="low">低</button>
              </div>
            </div>
            <div class="set-danger">
              <button class="btn danger" id="set-clear">清除存档</button>
              <span class="panel-hint" id="set-clear-hint">将重置关卡解锁、最高分与剧情记录</span>
            </div>
            <div class="set-about">
              <div class="about-title">晶蚀航线 · CRYSTAL ROUTE</div>
              <div class="about-line">版本 0.1.0</div>
              <div class="about-line dim">驾驶「拾光者号」撞碎浊晶，点亮被晶蚀吞没的航道。</div>
              <div class="about-line dim">© 2026-2027 Dylan Ling</div>
            </div>
          </div>
        </div>
      </section>

    `;
  }

  private bindEvents(): void {
    const click = (sel: string, fn: () => void): void => {
      this.q(sel).addEventListener("click", (e) => {
        e.preventDefault();
        this.onUiClick?.();
        fn();
      });
    };

    click("#menu-start", () => this.onStart?.());
    click("#menu-levels", () => this.openModal("levels"));
    click("#menu-gallery", () => this.openModal("gallery"));
    click("#menu-settings", () => this.openModal("settings"));

    click("#story-next", () => this.advanceStory());
    click("#story-skip", () => this.skipStory());

    // 全屏剧情：点击/轻触舞台任意非按钮区域推进；正在打字则先补全本卡文字
    this.storyEl.addEventListener("click", (e) => {
      if (!this.storyOpen) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest("button")) return;
      this.onUiClick?.();
      this.advanceStory();
    });

    // 点击弹窗遮罩空白处关闭（触屏与鼠标都适用）
    for (const el of [this.levelsEl, this.galleryEl, this.settingsEl]) {
      el.addEventListener("click", (e) => {
        if (e.target !== el) return;
        this.onUiClick?.();
        this.closeModal();
      });
    }

    click("#levels-back", () => this.closeModal());
    click("#gallery-back", () => this.closeModal());
    click("#set-close", () => this.closeModal());

    // 设置控件
    const vol = this.q("#set-volume") as HTMLInputElement;
    vol.addEventListener("input", () => {
      this.settings.volume = Number(vol.value) / 100;
      this.refreshSettingsUi();
      this.emitSettings();
    });
    const shake = this.q("#set-shake") as HTMLInputElement;
    shake.addEventListener("input", () => {
      this.settings.shake = Number(shake.value) / 100;
      this.refreshSettingsUi();
      this.emitSettings();
    });
    this.q("#set-mute").addEventListener("click", () => {
      this.onUiClick?.();
      this.settings.muted = !this.settings.muted;
      this.refreshSettingsUi();
      this.emitSettings();
    });
    this.q("#set-quality").querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.onUiClick?.();
        const q = btn.dataset.q as QualitySetting;
        if (q === "auto" || q === "high" || q === "mid" || q === "low") {
          this.settings.quality = q;
          this.refreshSettingsUi();
          this.emitSettings();
        }
      });
    });
    this.q("#set-clear").addEventListener("click", () => {
      const btn = this.q("#set-clear");
      const hint = this.q("#set-clear-hint");
      const now = performance.now();
      if (now - this.clearArmedAt > 4000) {
        this.clearArmedAt = now;
        btn.textContent = "再次点击确认清除";
        hint.textContent = "将清空所有进度、最高分与剧情记录（不可恢复）";
        hint.className = "panel-hint";
      } else {
        this.clearArmedAt = 0;
        btn.textContent = "清除存档";
        hint.textContent = "存档已清除";
        hint.className = "hint-ok";
        this.onUiClick?.();
        this.onClearProgress?.();
      }
    });

    // 启动页：Enter / 空格跳过（Esc 由 handleEscape 处理）
    // 剧情：Enter / 空格推进（只在剧情打开时生效；焦点在按钮上时交给按钮原生激活，避免双触发）
    window.addEventListener("keydown", (e) => {
      if (!this.storyOpen) return;
      if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
        const t = e.target as HTMLElement | null;
        if (t && t.tagName === "BUTTON") return;
        e.preventDefault();
        this.onUiClick?.();
        this.advanceStory();
      }
    });
  }

  private emitSettings(): void {
    this.onSettingsChanged?.({ ...this.settings });
  }

  get storyOpen(): boolean {
    return this.storyEl.classList.contains("open");
  }

  get menuOpen(): boolean {
    return this.menuEl.classList.contains("open");
  }

  get launchOpen(): boolean {
    return this.launchEl.classList.contains("open");
  }

  /** 切换某个界面：只显示目标界面（启动/菜单/剧情），关闭所有弹窗 */
  private showScreen(name: "launch" | "menu" | "story" | null): void {
    for (const el of [this.launchEl, this.menuEl, this.storyEl]) {
      el.classList.toggle("open", el === (name ? this.q(`#scr-${name}`) : null));
    }
    const canvas = document.querySelector("#app canvas") as HTMLElement | null;
    if (canvas) canvas.style.visibility = name === null ? "visible" : "hidden";
    document.body.classList.toggle("menu-mode", name === "menu");
    document.body.classList.toggle("no-canvas", name !== null);
    history.replaceState(null, "", name ? `#${name}` : "#play");
    this.closeModalDom();
    this.modal = null;
    if (name !== "story") {
      this.stopTyping();
      this.q("#story-stage").classList.remove("in");
      this.storyDone = null;
    }
  }

  private closeModalDom(): void {
    for (const el of [this.levelsEl, this.galleryEl, this.settingsEl]) {
      el.classList.remove("open");
    }
  }

  /** 进入玩法：隐藏所有屏幕 */
  hideAll(): void {
    for (const el of [this.launchEl, this.menuEl, this.storyEl, this.levelsEl, this.galleryEl, this.settingsEl, this.aboutEl]) {
      el.classList.remove("open");
    }
    this.stopTyping();
    this.q("#story-stage").classList.remove("in");
    this.storyDone = null;
    this.modal = null;
  }

  // ---------- 启动页 ----------
  showLaunch(done: () => void): void {
    this.pendingHash = location.hash.startsWith("#") && location.hash.length > 1 ? location.hash : null;
    this.showScreen("launch");
    this.launchDone = done;
    const logo = this.q("#launch-stage-logo") as HTMLElement;
    const loading = this.q("#launch-stage-loading") as HTMLElement;
    logo.hidden = false;
    loading.hidden = true;
    window.setTimeout(() => this.startLoadingPhase(), 1600);
  }

  /** 阶段一结束：Logo 停留 1.6s 后进入加载页（进度条最少 1.5s，线性到 100% 不卡帧） */
  private startLoadingPhase(): void {
    if (!this.launchEl.classList.contains("open") || !this.launchDone) return;
    const logo = this.q("#launch-stage-logo") as HTMLElement;
    const loading = this.q("#launch-stage-loading") as HTMLElement;
    const bar = this.q("#launch-bar-fill") as HTMLElement;
    const pct = this.q("#launch-pct") as HTMLElement;
    logo.hidden = true;
    loading.hidden = false;
    bar.style.transform = "scaleX(0)";
    pct.textContent = "0%";
    const total = 1500;
    const t0 = performance.now();
    const step = (now: number): void => {
      if (!this.launchDone) return;
      const p = Math.min(1, (now - t0) / total);
      bar.style.transform = `scaleX(${p.toFixed(4)})`;
      pct.textContent = `${Math.round(p * 100)}%`;
      if (p >= 1) {
        const cb = this.launchDone;
        this.launchDone = null;
        this.launchEl.classList.remove("open");
        cb?.();
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- 主菜单 ----------
  showMenu(info: MenuInfo): void {
    this.menuInfo = info;
    this.showScreen("menu");
    this.renderMenuInfo();
    // 预览编辑重载后回到原界面：启动时的 hash 指向面板则直接打开
    const h = (this.pendingHash ?? "").replace("#", "");
    this.pendingHash = null;
    if (h === "play") {
      this.onStart?.();
      return;
    }
    if (h === "levels" || h === "gallery" || h === "settings") this.openModal(h);
  }

  updateMenuInfo(info: MenuInfo): void {
    this.menuInfo = info;
    if (this.menuOpen) this.renderMenuInfo();
  }

  private renderMenuInfo(): void {
    const info = this.menuInfo;
    if (!info) return;
    const sub = this.q("#menu-start-sub") as HTMLElement;
    sub.textContent = info.hasSave ? `继续 · ${info.resumeName}` : "从序章启航";
  }

  // ---------- 全屏剧情 ----------
  showStory(id: string, done: () => void): void {
    const def = STORIES[id];
    if (!def) {
      done();
      return;
    }
    this.storyCards = def.cards;
    this.storyIndex = 0;
    this.storyDone = done;
    this.showScreen("story");
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    this.q("#story-hint").textContent = coarse ? "轻触屏幕任意处继续" : "点击任意处 / 空格 / Enter 继续";
    this.renderStory();
  }

  private renderStory(): void {
    const card = this.storyCards[this.storyIndex];
    if (!card) return;
    const total = this.storyCards.length;
    this.storyEl.style.setProperty("--accent", STORY_ACCENTS[this.storyIndex % STORY_ACCENTS.length]);
    this.q("#story-tag").textContent = card.tag;
    this.q("#story-progress").textContent = `${this.storyIndex + 1} / ${total}`;
    this.q("#story-no").textContent = String(this.storyIndex + 1).padStart(2, "0");
    const sp = this.q("#story-speaker");
    if (card.speaker) {
      sp.style.display = "inline-flex";
      sp.textContent = card.speaker;
    } else {
      sp.style.display = "none";
      sp.textContent = "";
    }
    this.q("#story-title").textContent = card.title;
    this.q("#story-dots").innerHTML = this.storyCards
      .map((_, i) => `<i class="${i === this.storyIndex ? "on" : i < this.storyIndex ? "done" : ""}"></i>`)
      .join("");
    this.q("#story-next").textContent = this.storyIndex + 1 >= total ? "完成" : "继续";
    const stage = this.q("#story-stage");
    stage.classList.remove("in");
    void stage.offsetWidth;
    stage.classList.add("in");
    this.startTyping(card.text);
  }

  /** 逐字显现剧情正文；减少动态偏好 / 无动画环境直接显示全文 */
  private startTyping(text: string): void {
    this.stopTyping();
    this.typeFull = text;
    this.typePos = 0;
    const el = this.q("#story-text");
    el.classList.remove("done");
    el.classList.remove("typing");
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || text.length === 0) {
      el.textContent = text;
      el.classList.add("done");
      return;
    }
    this.typing = true;
    el.classList.add("typing");
    el.textContent = "";
    const total = text.length;
    const perTick = Math.max(1, Math.ceil(total / 64));
    this.typeTimer = window.setInterval(() => {
      this.typePos = Math.min(total, this.typePos + perTick);
      el.textContent = this.typeFull.slice(0, this.typePos);
      if (this.typePos >= total) this.finishTyping();
    }, 16);
  }

  private finishTyping(): void {
    this.stopTyping();
    const el = this.q("#story-text");
    el.textContent = this.typeFull;
    el.classList.remove("typing");
    el.classList.add("done");
  }

  private stopTyping(): void {
    if (this.typeTimer !== null) {
      window.clearInterval(this.typeTimer);
      this.typeTimer = null;
    }
    this.typing = false;
  }

  /** 推进剧情：正在逐字显现时先补全本卡，再点击才翻到下一张 */
  advanceStory(): void {
    if (!this.storyOpen) return;
    if (this.typing) {
      this.finishTyping();
      return;
    }
    this.storyNext();
  }

  storyNext(): void {
    if (!this.storyOpen) return;
    if (this.storyIndex + 1 < this.storyCards.length) {
      this.storyIndex++;
      this.renderStory();
    } else {
      this.finishStory();
    }
  }

  skipStory(): void {
    if (!this.storyOpen) return;
    this.finishStory();
  }

  private finishStory(): void {
    this.stopTyping();
    this.storyEl.classList.remove("open");
    this.q("#story-stage").classList.remove("in");
    const cb = this.storyDone;
    this.storyDone = null;
    cb?.();
  }

  // ---------- 弹窗 ----------
  private openModal(name: ModalName): void {
    if (name === "levels") this.renderLevels();
    if (name === "settings") this.refreshSettingsUi();
    this.closeModalDom();
    this.modal = name;
    const el = name === "levels" ? this.levelsEl : name === "gallery" ? this.galleryEl : this.settingsEl;
    el.classList.add("open");
    document.body.classList.add("modal-open");
    history.replaceState(null, "", `#${name}`);
    // 弹窗期间隐藏主菜单文字层（保持 3D 背景可见）
    this.menuEl.classList.remove("open");
  }

  closeModal(): void {
    if (!this.modal) return;
    this.modal = null;
    document.body.classList.remove("modal-open");
    history.replaceState(null, "", "#menu");
    this.closeModalDom();
    this.clearArmedAt = 0;
    this.q("#set-clear").textContent = "清除存档";
    const hint = this.q("#set-clear-hint");
    if (!hint.textContent?.includes("已清除")) {
      hint.textContent = "将重置关卡解锁、最高分与剧情记录";
      hint.className = "panel-hint";
    }
    if (this.menuInfo) {
      this.menuEl.classList.add("open");
      this.renderMenuInfo();
    }
  }

  // ---------- 星图（起伏星座 + 艺术滑动条） ----------
  private renderLevels(): void {
    const info = this.menuInfo;
    if (!info) return;
    const prog = this.q("#starmap-progress") as HTMLElement;
    prog.innerHTML = `已点亮 <b>${info.clearedCount}</b> / ${info.totalLevels} 段航道`;
    const list = this.q("#screen-levels-list");
    const viewport = this.q("#starmap-viewport");
    const slider = this.q("#starmap-slider") as HTMLInputElement;

    // 节点坐标：横向 170px 间距，纵向波浪起伏（低-高-低-高，如星座图）
    const step = 170;
    const padX = 90;
    const nodes = info.levels.map((lv, i) => {
      const x = padX + i * step;
      const y = 116 + (i % 2 === 0 ? 0 : -62) + Math.sin(i * 0.8) * 12;
      return { lv, i, x, y };
    });
    const width = padX * 2 + Math.max(0, info.levels.length - 1) * step;
    const pts = nodes.map((n) => `${n.x},${n.y + 28}`).join(" ");
    const svg = `<svg class="starmap-svg" width="${width}" height="300" viewBox="0 0 ${width} 300" preserveAspectRatio="none">
      <defs><linearGradient id="starline" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#6ee9ff"/><stop offset="55%" stop-color="#ff8be0"/><stop offset="100%" stop-color="#ffe27a"/></linearGradient></defs>
      <polyline points="${pts}" fill="none" stroke="url(#starline)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" opacity=".72" style="filter:drop-shadow(0 0 6px rgba(110,233,255,.65))"/>
    </svg>`;
    let lastChap = "";
    list.innerHTML = svg + nodes
      .map(({ lv, i, x, y }) => {
        const chapRaw = lv.name.includes("·") ? lv.name.split("·")[0].trim() : "";
        const shortName = lv.name.includes("·") ? lv.name.split("·").slice(1).join("·").trim() : lv.name;
        const chapTag = i > 0 && chapRaw !== lastChap ? `<span class="starmap-chap">${chapRaw}</span>` : "";
        lastChap = chapRaw;
        const cls = `lv-star starmap-node${lv.locked ? " locked" : ""}${lv.cleared ? " cleared" : ""}`;
        const meta = lv.locked ? "未解锁" : lv.cleared ? `已点亮 · 最高 ${lv.best}` : lv.best > 0 ? `最高 ${lv.best}` : "待通关";
        return `<button class="${cls}" data-idx="${i}" style="left:${x}px;top:${y}px" ${lv.locked ? "disabled" : ""}>
          ${chapTag}
          <span class="lv-star-ico"></span>
          <span class="lv-star-name">${shortName}</span>
          <span class="lv-star-meta">${meta}</span>
        </button>`;
      })
      .join("");
    const firstOpen = info.levels.findIndex((lv) => !lv.locked && !lv.cleared);
    const btns = list.querySelectorAll<HTMLButtonElement>(".starmap-node");
    if (firstOpen >= 0) btns[firstOpen]?.classList.add("current");
    const syncSlider = (): void => {
      const max = viewport.scrollWidth - viewport.clientWidth;
      slider.value = max > 0 ? String(Math.round((viewport.scrollLeft / max) * 1000)) : "0";
    };
    slider.oninput = () => {
      if (!slider.dataset.bound) {
        slider.dataset.bound = "1";
        viewport.addEventListener("scroll", syncSlider, { passive: true });
      }
      const max = viewport.scrollWidth - viewport.clientWidth;
      viewport.scrollLeft = (Number(slider.value) / 1000) * max;
    };
    viewport.addEventListener("scroll", syncSlider, { passive: true });
    syncSlider();
    requestAnimationFrame(() => {
      const cur = list.querySelector<HTMLButtonElement>(".starmap-node.current") ?? btns[firstOpen] ?? btns[0];
      cur?.scrollIntoView({ inline: "center", block: "nearest" });
      syncSlider();
    });
    btns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        if (Number.isNaN(idx) || info.levels[idx]?.locked) return;
        this.onUiClick?.();
        this.closeModalDom();
        this.modal = null;
        this.menuEl.classList.remove("open");
        this.onSelectLevel?.(idx);
      });
    });
  }

  // ---------- 图鉴 ----------
  private buildGallery(): void {
    const blocks = [
      { name: "轻浊晶", tag: "硬度 1 · 10 分", color: "linear-gradient(135deg,#dffaff,#83d9ec)", star: false, desc: "淡青白半透明小棱柱，初始净化耗时 0.55 秒，随累计破坏逐步下降，最低 0.18 秒。" },
      { name: "中浊晶", tag: "硬度 2 · 20 分", color: "linear-gradient(135deg,#ffd197,#bc773d)", star: false, desc: "琥珀色双层晶块，需净化等级 II（累计破坏 8 块）才能处理。初始 1.15 秒，最低 0.38 秒。" },
      { name: "重浊晶", tag: "硬度 3 · 40 分", color: "linear-gradient(135deg,#9678c7,#382954)", star: false, desc: "深紫厚棱晶，需净化等级 III（累计破坏 20 块）才能处理。初始 1.90 秒，最低 0.65 秒。" },
      { name: "虹彩晶", tag: "硬度 1 · 150 分", color: "linear-gradient(135deg,#6ee9ff,#a58bff 45%,#ff8be0 75%,#ffe27a)", star: false, desc: "多色渐变并带流动细线的高分晶簇。初始 0.10 秒，最低 0.045 秒；可自然出现或由星谜核、星潮共鸣临时转化。" },
      { name: "星谜核", tag: "硬度 1 · 30 分 · 星形", color: "linear-gradient(135deg,#fff3a6,#ffd23e)", star: true, desc: "金白六角星核。破碎后周围 3×3 晶体临时转为虹彩晶 5 秒。" },
      { name: "固核浊晶", tag: "不可破坏 · 路线障碍", color: "linear-gradient(145deg,#8b98a8,#4c5868)", star: false, desc: "灰黑石纹晶墙，普通净化无法破坏。星谜核效应能将其临时转化为虹彩晶。" },
    ];
    this.q("#gallery-blocks").innerHTML = blocks
      .map(
        (b) => `<div class="gal-card"><div class="gal-icon${b.star ? " star" : ""}" style="background:${b.color}"></div><div><div class="gal-name">${b.name}</div><div class="gal-tag">${b.tag}</div><div class="gal-desc">${b.desc}</div></div></div>`,
      )
      .join("");
  }

  // ---------- 设置 ----------
  updateSettings(s: Settings): void {
    this.settings = { ...s };
    this.refreshSettingsUi();
  }

  private refreshSettingsUi(): void {
    const s = this.settings;
    const vol = this.q("#set-volume") as HTMLInputElement;
    const shake = this.q("#set-shake") as HTMLInputElement;
    vol.value = String(Math.round(s.volume * 100));
    shake.value = String(Math.round(s.shake * 100));
    this.q("#set-volume-val").textContent = `${Math.round(s.volume * 100)}%`;
    this.q("#set-shake-val").textContent = `${Math.round(s.shake * 100)}%`;
    this.q("#set-mute").textContent = s.muted ? "已静音" : "关闭";
    this.q("#set-quality").querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.q === s.quality);
    });
  }

  /** ESC：依次关闭 启动/剧情/弹窗；没有可关的返回 false */
  handleEscape(): boolean {
    if (this.launchOpen) {
      return false;
    }
    if (this.storyOpen) {
      this.skipStory();
      return true;
    }
    if (this.modal) {
      this.closeModal();
      return true;
    }
    return false;
  }
}



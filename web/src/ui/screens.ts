import { CONFIG } from "../core/config";
import { STORIES } from "../core/story";
import type { StoryCard } from "../core/story";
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
type TutTab = "rules" | "blocks" | "buffs" | "skills" | "boss" | "ach";

/** 全屏剧情每张卡的强调色 */
const STORY_ACCENTS = ["#6ee9ff", "#ffd166", "#ff8be0", "#8dffd0", "#b39dff"];

/** 四角圆角星路径（节点大星用，配合 stroke-linejoin:round 圆角） */
const STAR_PATH =
  "M32 8 L39.5 24.5 L57.5 26.5 L44 39 L48 57 L32 47.5 L16 57 L20 39 L6.5 26.5 L24.5 24.5 Z";

/** 滑动条上的圆角星（SVG data URI） */
const SLIDER_STAR =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cpath d='M32 8 L39.5 24.5 L57.5 26.5 L44 39 L48 57 L32 47.5 L16 57 L20 39 L6.5 26.5 L24.5 24.5 Z' fill='%23ffd166' stroke='%23ffd166' stroke-width='11' stroke-linejoin='round'/%3E%3C/svg%3E\")";

/**
 * 屏幕层（2027-01-02 UI 大改）：
 * 启动 Logo 页 → 启动加载页 → 主菜单 → 剧情页 → 星图 / 教程 / 设置（含关于）。
 * 全中文、全圆角、返回统一「×」；玩法内 HUD 由 hud.ts 负责。
 */
export class Screens {
  private root: HTMLElement;
  private launchEl!: HTMLElement;
  private menuEl!: HTMLElement;
  private storyEl!: HTMLElement;
  private levelsEl!: HTMLElement;
  private galleryEl!: HTMLElement;
  private settingsEl!: HTMLElement;
  private menuInfo: MenuInfo | null = null;
  private settings: Settings;
  private modal: ModalName | null = null;

  private storyCards: StoryCard[] = [];
  private storyIndex = 0;
  private storyDone: (() => void) | null = null;
  private typeTimer: number | null = null;
  private typeFull = "";
  private typePos = 0;
  private typing = false;
  private cardShownAt = 0;
  private autoPlay = false;
  private autoTimer: number | null = null;
  private storySpeed = 1;
  private launchDone: (() => void) | null = null;
  private pendingHash: string | null = null;
  private starRaf: number | null = null;

  onStart: (() => void) | null = null;
  onSelectLevel: ((index: number) => void) | null = null;
  onSettingsChanged: ((s: Settings) => void) | null = null;
  onUiClick: (() => void) | null = null;

  constructor(container: HTMLElement, initialSettings: Settings) {
    this.settings = { ...initialSettings };
    const style = document.createElement("style");
    style.textContent = `
      #screens{position:fixed;inset:0;z-index:60;font-family:var(--font-game,"CrystalSans","CrystalSansCN","Source Han Sans CN","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif);color:#e8f1ff;pointer-events:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
      #screens button{font-family:inherit}
      #screens .screen{position:absolute;inset:0;display:none;box-sizing:border-box;pointer-events:auto}
      #screens .screen.open{display:flex}
      #screens .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:10px 22px;border-radius:14px;border:1px solid rgba(120,200,255,.4);background:rgba(20,34,60,.55);color:#e6f2ff;font-size:15px;cursor:pointer;touch-action:manipulation;transition:transform .08s ease,background .15s ease,border-color .15s ease,box-shadow .15s ease}
      #screens .btn:hover{background:rgba(40,70,120,.62);border-color:rgba(140,220,255,.7)}
      #screens .btn:active{transform:scale(.96)}
      #screens .btn.primary{background:linear-gradient(135deg,#2a9df4,#6ee9ff 55%,#ff8be0);border:none;color:#06101f;font-weight:800;box-shadow:0 8px 24px rgba(80,180,255,.28)}
      #screens .btn.primary:hover{filter:brightness(1.06)}
      #screens .btn.ghost{background:rgba(10,18,36,.6)}
      #screens .btn:disabled{opacity:.42;cursor:not-allowed;filter:grayscale(.4)}
      #screens .btn.small{min-height:44px;padding:8px 16px;font-size:13px}
      #screens .icon-x{width:48px;height:48px;min-width:48px;border-radius:50%;border:1px solid rgba(160,210,255,.35);background:rgba(10,20,40,.6);color:#eaf4ff;font-size:24px;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;touch-action:manipulation}
      #screens .icon-x:hover{background:rgba(40,70,120,.7)}
      #screens .icon-x:active{transform:scale(.93)}
      #screens button:focus-visible{outline:2px solid #9ff2ff;outline-offset:2px}

      /* ---------- 01 启动 Logo 页 / 02 启动加载页 ---------- */
      #screens .launch{justify-content:center;align-items:center;flex-direction:column;background:radial-gradient(ellipse at 50% 42%,#15223f 0%,#0a101f 55%,#04060c 100%);overflow:hidden}
      #screens .launch.loading{background:radial-gradient(ellipse at 20% 24%,#232f66 0%,#0b1226 46%,#04060c 100%)}
      #screens .launch.loading::before{content:"";position:absolute;right:-16vw;bottom:-24vh;width:min(72vw,860px);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 34% 30%,rgba(255,255,255,.16) 0%,transparent 26%),radial-gradient(circle at 50% 50%,rgba(110,190,255,.22) 0%,rgba(60,80,150,.14) 46%,rgba(4,8,18,0) 70%);box-shadow:0 0 120px rgba(110,180,255,.18);pointer-events:none}
      #screens .launch.loading::after{content:"";position:absolute;left:-8vw;top:-18vh;width:min(60vw,720px);aspect-ratio:1;border-radius:50%;border:34px solid rgba(160,220,255,.06);transform:rotate(-18deg);pointer-events:none}
      #screens .launch-stars{position:absolute;inset:0;pointer-events:none;overflow:hidden}
      #screens .launch-stars i{position:absolute;display:block;border-radius:50%;background:#ffffff;opacity:.8;animation:twinkle var(--d,3s) ease-in-out infinite alternate}
      @keyframes twinkle{from{opacity:.2;transform:scale(.85)}to{opacity:.95;transform:scale(1.12)}}
      #screens .meteors{position:absolute;inset:0;pointer-events:none;overflow:hidden}
      #screens .meteors i{position:absolute;display:block;width:170px;height:3px;border-radius:999px;background:linear-gradient(90deg,rgba(255,255,255,0),#fff3c4 45%,#ffd166 100%);filter:drop-shadow(0 0 6px rgba(255,209,102,.85));transform:rotate(-28deg);opacity:0;animation:meteor 10s linear infinite}
      #screens .meteors i:nth-child(1){top:8%;left:-16%;animation-delay:1.2s;animation-duration:9s}
      #screens .meteors i:nth-child(2){top:34%;left:18%;width:130px;animation-delay:5.4s;animation-duration:12s}
      #screens .meteors i:nth-child(3){top:62%;left:-10%;width:150px;animation-delay:8.2s;animation-duration:14s}
      @keyframes meteor{0%{opacity:0;transform:translate(0,0) rotate(-28deg)}4%{opacity:.95}18%{opacity:0;transform:translate(78vw,40vh) rotate(-28deg)}100%{opacity:0;transform:translate(78vw,40vh) rotate(-28deg)}}
      #screens .launch-stage{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:1}
      #screens .launch-stage[hidden]{display:none!important}
      #screens .launch-logo-text{font-size:clamp(64px,15vw,190px);font-weight:900;line-height:1;letter-spacing:.08em;text-indent:.08em;white-space:nowrap;background:linear-gradient(105deg,#6ee9ff 0%,#ffffff 30%,#ff8be0 66%,#ffe27a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 26px rgba(110,233,255,.32)) drop-shadow(0 10px 28px rgba(0,0,0,.5));animation:launchTitle .9s ease-out both;user-select:none;-webkit-user-select:none}
      #screens .launch-stage.loading .launch-logo-text{font-size:clamp(46px,10vw,120px);opacity:.95}
      @keyframes launchTitle{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
      #screens .launch-bar{position:absolute;left:50%;bottom:calc(62px + var(--sa-bottom,0px));transform:translateX(-50%);width:min(620px,56vw);height:12px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden}
      #screens .launch-bar i{display:block;height:100%;width:100%;border-radius:999px;background:#ffffff;transform-origin:left;transform:scaleX(0);box-shadow:0 0 18px rgba(255,255,255,.55)}

      /* ---------- 03 主菜单 ---------- */
      #screens .menu{align-items:stretch}
      body.menu-mode #app{background-image:linear-gradient(180deg,rgba(4,7,16,.58) 0%,rgba(4,7,16,.18) 32%,rgba(4,7,16,.20) 62%,rgba(4,7,16,.74) 100%),url('./galaxy-bg.svg');background-size:cover;background-position:center;background-repeat:no-repeat;background-color:#04060c}
      body.no-canvas #app canvas{visibility:hidden}
      body.modal-open::before{content:"";position:fixed;inset:0;z-index:55;background:rgba(3,6,14,.72);pointer-events:none}
      #screens .menu-wrap{position:relative;width:100%;height:100%;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:24px;padding:calc(36px + var(--sa-top,0px)) calc(62px + var(--sa-right,0px)) calc(36px + var(--sa-bottom,0px)) calc(62px + var(--sa-left,0px));box-sizing:border-box;background:linear-gradient(90deg,rgba(4,7,16,.5) 0%,rgba(4,7,16,.16) 40%,rgba(4,7,16,.08) 66%,rgba(4,7,16,.5) 100%)}
      #screens .menu-center{width:auto;max-width:min(560px,50vw);display:flex;flex-direction:column;align-items:flex-start}
      #screens .menu-title{font-size:clamp(50px,7.4vw,98px);font-weight:900;line-height:1.05;letter-spacing:.08em;margin:0;text-align:left;background:linear-gradient(135deg,#2a9df4 0%,#6ee9ff 45%,#ff8be0 80%,#ffe27a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 6px 26px rgba(80,180,255,.4)) drop-shadow(0 0 46px rgba(255,139,224,.22))}
      #screens .menu-center::after{content:"";width:min(280px,36vw);height:2px;margin-top:18px;border-radius:2px;background:linear-gradient(90deg,rgba(110,233,255,.9),rgba(255,139,224,.75),transparent);box-shadow:0 0 16px rgba(110,233,255,.6)}
      #screens .menu-actions{margin-top:0;display:flex;flex-direction:column;align-items:stretch;gap:14px;width:min(430px,44vw)}
      #screens .menu-row{display:flex;gap:12px;width:100%}
      #screens .menu-row .mbtn{flex:1;align-items:center;justify-content:center;text-align:center}
      #screens .mbtn{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:64px;padding:12px 22px;box-sizing:border-box;border-radius:18px;border:1px solid rgba(150,220,255,.42);background:linear-gradient(135deg,rgba(26,52,92,.55),rgba(10,20,42,.46));backdrop-filter:blur(16px) saturate(1.35);-webkit-backdrop-filter:blur(16px) saturate(1.35);box-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 10px 30px rgba(0,8,26,.48);color:#eaf4ff;font-size:19px;font-weight:700;text-align:left;cursor:pointer;touch-action:manipulation;transition:transform .08s ease,border-color .15s ease,background .15s ease,box-shadow .15s ease}
      #screens .mbtn::before{content:"";position:absolute;inset:0;border-radius:inherit;background:linear-gradient(125deg,rgba(255,255,255,.2) 0%,rgba(255,255,255,.04) 32%,transparent 55%);pointer-events:none}
      #screens .mbtn:hover{background:rgba(24,48,86,.8);border-color:rgba(130,225,255,.7)}
      #screens .mbtn:active{transform:scale(.97)}
      #screens .mbtn.primary{border:1px solid rgba(255,255,255,.45);background:linear-gradient(135deg,#2a9df4 0%,#6ee9ff 48%,#ff8be0 100%);color:#06101f;box-shadow:inset 0 2px 0 rgba(255,255,255,.55),0 12px 34px rgba(80,180,255,.42),0 0 30px rgba(110,233,255,.3);align-items:center;justify-content:center;text-align:center}
      #screens .mbtn.primary:hover{filter:brightness(1.06)}
      #screens .mbtn.big{min-height:92px;font-size:31px;border-radius:24px;letter-spacing:.22em;text-indent:.22em;text-shadow:0 1px 0 rgba(255,255,255,.35)}
      #screens .mbtn.big::after{content:"";position:absolute;top:-40%;left:-60%;width:40%;height:180%;transform:rotate(22deg);background:linear-gradient(90deg,transparent,rgba(255,255,255,.42),transparent);animation:btnShine 4.2s ease-in-out infinite}
      @keyframes btnShine{0%,55%{left:-60%}85%,100%{left:130%}}
      #screens .mbtn.corner{position:absolute;top:calc(14px + var(--sa-top,0px));right:calc(16px + var(--sa-right,0px));min-height:48px;padding:8px 20px;font-size:15px;border-radius:14px;align-items:center;justify-content:center}
      #screens .menu-foot{position:absolute;bottom:calc(8px + var(--sa-bottom,0px));left:0;right:0;text-align:center;font-size:11px;letter-spacing:.14em;color:#7e93b4;opacity:.72}

      /* ---------- 07 剧情页（上 2/3 画面 + 下 1/3 文字带） ---------- */
      #screens .story{flex-direction:column;background:#03050c;overflow:hidden;isolation:isolate}
      #screens .story-art{position:absolute;inset:0;z-index:-2;pointer-events:none;background:
        radial-gradient(ellipse 70% 60% at 72% 22%,color-mix(in srgb,var(--accent,#6ee9ff) 34%,transparent) 0%,transparent 62%),
        radial-gradient(ellipse 60% 50% at 16% 12%,rgba(255,139,224,.18) 0%,transparent 60%),
        radial-gradient(circle at 34% 46%,rgba(255,255,255,.9) 0 2px,transparent 3px),
        radial-gradient(circle at 48% 26%,rgba(255,255,255,.75) 0 1.5px,transparent 2.5px),
        radial-gradient(circle at 63% 38%,rgba(255,255,255,.7) 0 1.5px,transparent 2.5px),
        radial-gradient(circle at 78% 54%,rgba(255,233,184,.8) 0 2px,transparent 3px),
        radial-gradient(circle at 22% 18%,rgba(255,255,255,.8) 0 2px,transparent 3px),
        radial-gradient(circle at 88% 16%,rgba(255,255,255,.65) 0 1.5px,transparent 2.5px),
        radial-gradient(circle at 56% 10%,rgba(255,255,255,.6) 0 1.5px,transparent 2.5px),
        radial-gradient(ellipse 46% 40% at 58% 40%,rgba(120,190,255,.30) 0%,rgba(60,90,180,.12) 48%,transparent 72%),
        linear-gradient(160deg,#0a1428 0%,#060a16 52%,#03050b 100%);background-size:cover;background-position:center}
      #screens .story-art.has-img{background-image:var(--art,none);background-size:cover;background-position:center}
      #screens .story-art::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(4,7,16,.12) 0%,rgba(4,7,16,0) 40%,rgba(4,7,16,.35) 66%,rgba(4,7,16,.55) 100%)}
      #screens .story-play,#screens .story-menu-btn{position:absolute;top:calc(18px + var(--sa-top,0px));z-index:4;width:52px;height:52px;border-radius:50%;border:1px solid rgba(200,225,255,.3);background:rgba(8,14,28,.62);backdrop-filter:blur(10px);color:#eaf4ff;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;pointer-events:auto;touch-action:manipulation}
      #screens .story-play{left:calc(20px + var(--sa-left,0px))}
      #screens .story-play.on{background:linear-gradient(135deg,#2a9df4,#6ee9ff);color:#06101f;border-color:transparent}
      #screens .story-menu-btn{right:calc(20px + var(--sa-right,0px));flex-direction:column;gap:5px}
      #screens .story-menu-btn i{display:block;width:22px;height:3px;border-radius:999px;background:#eaf4ff}
      #screens .story-panel{position:absolute;top:calc(80px + var(--sa-top,0px));right:calc(20px + var(--sa-right,0px));z-index:5;width:min(320px,84vw);box-sizing:border-box;display:none;flex-direction:column;gap:12px;padding:16px 18px;border-radius:18px;background:rgba(8,14,28,.92);border:1px solid rgba(160,210,255,.28);box-shadow:0 20px 60px rgba(0,0,0,.5);pointer-events:auto;backdrop-filter:blur(14px)}
      #screens .story-panel.open{display:flex}
      #screens .sp-row{display:flex;flex-direction:column;gap:8px}
      #screens .sp-label{display:flex;align-items:center;justify-content:space-between;font-size:13px;color:#cfe0f3}
      #screens .sp-label b{color:#ffe27a;font-weight:700;font-variant-numeric:tabular-nums}
      #screens .sp-panel input[type=range]{width:100%;height:44px;accent-color:#ffd166;cursor:pointer}
      #screens .sp-seg{display:flex;border:1px solid rgba(120,200,255,.35);border-radius:12px;overflow:hidden}
      #screens .sp-seg button{flex:1;min-height:48px;border:none;background:rgba(10,20,40,.5);color:#cfe2f7;font-size:13px;cursor:pointer;touch-action:manipulation;padding:4px 6px}
      #screens .sp-seg button.on{background:linear-gradient(135deg,#2a9df4,#6ee9ff);color:#06101f;font-weight:700}
      #screens .sp-skip{width:100%;min-height:48px;border-radius:12px;border:1px solid rgba(255,140,160,.35);background:rgba(120,30,48,.3);color:#ffd9e0;font-size:14px;cursor:pointer;touch-action:manipulation;padding:6px 10px}
      #screens .story-band{position:absolute;left:0;right:0;bottom:0;height:33.34%;min-height:170px;box-sizing:border-box;z-index:2;display:flex;justify-content:center;background:rgba(9,11,15,.74);backdrop-filter:blur(8px);border-top:1px solid rgba(255,255,255,.08);pointer-events:none}
      #screens .story-inner{width:min(1080px,100%);padding:14px calc(38px + var(--sa-right,0px)) 12px calc(38px + var(--sa-left,0px));box-sizing:border-box;display:flex;flex-direction:column;gap:8px;overflow-y:auto}
      #screens .story-speaker{display:inline-flex;align-self:flex-start;align-items:center;gap:8px;font-size:13px;font-weight:700;color:#ffe27a;letter-spacing:.08em}
      #screens .story-speaker::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--accent,#6ee9ff);box-shadow:0 0 12px var(--accent,#6ee9ff)}
      #screens .story-title{margin:0;font-size:clamp(20px,2.5vw,30px);font-weight:800;line-height:1.2;letter-spacing:.03em;color:#ffffff}
      #screens .story-text{margin:0;font-size:clamp(14px,1.55vw,19px);line-height:1.75;letter-spacing:.02em;color:#d5e0f0}
      #screens .story-text.typing::after{content:"";display:inline;border-right:2px solid var(--accent,#6ee9ff);margin-left:3px;animation:storyCaret .9s steps(2) infinite}
      @keyframes storyCaret{0%,100%{opacity:1}50%{opacity:0}}
      #screens .story-tap{position:absolute;inset:0;z-index:1;border:none;background:transparent;cursor:pointer;padding:0}

      /* ---------- 弹窗面板（星图 / 教程 / 设置） ---------- */
      #screens .modal{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(3,6,14,.8);padding:14px;pointer-events:auto}
      #screens .modal.open{display:flex}
      #screens .panel{width:min(820px,94vw);max-height:90dvh;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;background:linear-gradient(165deg,rgba(18,30,54,.98),rgba(8,13,26,.98));border:1px solid rgba(120,210,255,.32);border-radius:24px;padding:20px 24px;box-shadow:0 24px 80px rgba(0,0,0,.6)}
      #screens .panel-head{display:flex;justify-content:space-between;align-items:center;gap:10px}
      #screens .panel-title{font-size:22px;font-weight:800;color:#fff;letter-spacing:.06em}
      #screens .panel-body{overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding-right:2px;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
      #screens .panel-hint{font-size:12px;color:#8fa9c8;line-height:1.55}

      /* 04 星图（全屏、星系、金黄圆角星、随机浮动、淡金连线） */
      #screens #scr-levels{padding:0;background:transparent}
      #screens #scr-levels .panel{width:100vw;height:100dvh;max-height:none;border-radius:0;border:0;padding:calc(16px + var(--sa-top,0px)) calc(30px + var(--sa-right,0px)) calc(14px + var(--sa-bottom,0px)) calc(30px + var(--sa-left,0px));gap:8px;justify-content:center;background:radial-gradient(ellipse at 50% 26%,rgba(30,56,104,.58) 0%,rgba(8,15,32,.97) 56%,rgba(4,7,16,.995) 100%);box-shadow:none}
      #screens #scr-levels .panel-head{flex:none;padding-top:4px}
      #screens .starmap-top{display:flex;align-items:center;gap:12px}
      #screens .starmap-progress{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#d6e8fb;background:rgba(10,24,46,.62);border:1px solid rgba(110,220,255,.28);border-radius:999px;padding:8px 16px;backdrop-filter:blur(10px)}
      #screens .starmap-progress b{color:#ffe27a}
      #screens .sp-galaxy{color:#ffd98a;font-weight:700;letter-spacing:.08em}
      #screens .sp-dot{opacity:.5}
      #screens .starmap-viewport{position:relative;overflow-x:auto;overflow-y:hidden;height:360px;margin-top:6px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
      #screens .starmap-viewport::-webkit-scrollbar{display:none}
      #screens .starmap-track{position:relative;height:100%;min-width:max-content}
      #screens .starmap-svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
      #screens .lv-star.starmap-node{position:absolute;z-index:1;width:170px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:none;color:#eaf4ff;cursor:pointer;padding:0;font-family:inherit}
      #screens .lv-star-ico{width:62px;height:62px;display:flex;align-items:center;justify-content:center}
      #screens .lv-star-svg{width:100%;height:100%;overflow:visible}
      #screens .lv-star-svg path{fill:url(#starGold);stroke:url(#starGold);stroke-width:9;stroke-linejoin:round;stroke-linecap:round;filter:drop-shadow(0 0 10px rgba(255,214,102,.6))}
      #screens .lv-star.cleared .lv-star-svg path{filter:drop-shadow(0 0 16px rgba(255,214,102,.9))}
      #screens .lv-star.current .lv-star-svg path{fill:url(#starSilver);stroke:url(#starSilver);filter:drop-shadow(0 0 8px rgba(200,214,232,.4))}
      #screens .lv-star.current .lv-star-ico{animation:starPulse 1.8s ease-in-out infinite}
      #screens .lv-star.locked .lv-star-svg path{fill:#636b7a;stroke:#636b7a;filter:none}
      #screens .lv-star.locked{cursor:not-allowed}
      #screens .lv-star-name{font-size:13px;font-weight:700;white-space:nowrap;max-width:164px;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 6px rgba(0,0,0,.75);color:#cfd8e6}
      #screens .lv-star.cleared .lv-star-name{color:#ffe9a8}
      #screens .lv-star.locked .lv-star-name{color:#8b93a1}
      @keyframes starPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.1)}}
      #screens .starmap-slider-wrap{display:flex;align-items:center;gap:12px;width:min(760px,86%);margin:8px auto 2px}
      #screens .starmap-slider-deco{width:10px;height:10px;border-radius:50%;background:#ffd166;box-shadow:0 0 10px rgba(255,209,102,.7);flex:none}
      #screens .starmap-slider{-webkit-appearance:none;appearance:none;flex:1;height:44px;border-radius:999px;outline:none;background:transparent;margin:0;cursor:pointer;touch-action:pan-x}
      #screens .starmap-slider::-webkit-slider-runnable-track{height:10px;border-radius:999px;background:linear-gradient(90deg,rgba(255,233,168,.25),rgba(255,209,102,.5),rgba(255,233,168,.25));box-shadow:inset 0 0 6px rgba(0,0,0,.55),0 0 14px rgba(255,209,102,.18)}
      #screens .starmap-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:36px;height:36px;margin-top:-13px;border:none;background:${SLIDER_STAR} center/contain no-repeat;cursor:grab;filter:drop-shadow(0 0 10px rgba(255,209,102,.85))}
      #screens .starmap-slider::-moz-range-track{height:10px;border-radius:999px;background:linear-gradient(90deg,rgba(255,233,168,.25),rgba(255,209,102,.5),rgba(255,233,168,.25));box-shadow:inset 0 0 6px rgba(0,0,0,.55)}
      #screens .starmap-slider::-moz-range-thumb{width:36px;height:36px;border:none;background:${SLIDER_STAR} center/contain no-repeat;cursor:grab}

      /* 05 教程（原图鉴改造：横排分类页签） */
      #screens .tut-tabs{display:flex;gap:8px;overflow-x:auto;padding:2px 0 4px;scrollbar-width:none;-webkit-overflow-scrolling:touch;flex:none}
      #screens .tut-tabs::-webkit-scrollbar{display:none}
      #screens .tut-tab{flex:none;min-height:48px;padding:6px 16px;border-radius:999px;border:1px solid rgba(130,200,255,.3);background:rgba(12,26,48,.6);color:#cfe0f3;font-size:14px;font-weight:700;cursor:pointer;touch-action:manipulation;white-space:nowrap}
      #screens .tut-tab.on{background:linear-gradient(135deg,#2a9df4,#6ee9ff);color:#06101f;border-color:transparent;font-weight:800}
      #screens .tut-pane{display:none;flex-direction:column;gap:10px}
      #screens .tut-pane.on{display:flex}
      #screens .tut-h{font-size:14px;font-weight:700;color:#ffe27a;letter-spacing:.04em}
      #screens .tut-list{margin:0;padding-left:1.1em;display:flex;flex-direction:column;gap:7px;color:#cbd9ea;font-size:13px;line-height:1.65}
      #screens .tut-card{padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:4px}
      #screens .tut-card .tt{font-size:14px;font-weight:700;color:#fff}
      #screens .tut-card .td{font-size:12px;line-height:1.6;color:#b9cbe2}
      #screens .gal-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      #screens .gal-card{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
      #screens .gal-icon{flex:none;width:42px;height:42px;border-radius:12px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.25),0 4px 12px rgba(0,0,0,.3)}
      #screens .gal-icon.star{border-radius:12px;background-image:radial-gradient(circle at 50% 40%,#fff6cc,#ffd166 55%,#e8a41c);clip-path:none}
      #screens .gal-name{font-size:14px;font-weight:700;color:#fff}
      #screens .gal-tag{font-size:11px;color:#ffe27a;margin:2px 0 4px}
      #screens .gal-desc{font-size:12px;line-height:1.55;color:#b9cbe2}

      /* 06 设置 */
      #screens .set-row{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08)}
      #screens .set-name{font-size:15px;font-weight:600}
      #screens .set-desc{font-size:11px;color:#8da8c8;margin-top:2px}
      #screens .set-ctl{display:flex;align-items:center;gap:10px;flex:none}
      #screens input[type=range]{width:min(240px,38vw);height:44px;accent-color:#6ee9ff;cursor:pointer}
      #screens .seg{display:flex;border:1px solid rgba(120,200,255,.35);border-radius:12px;overflow:hidden}
      #screens .seg button{min-height:48px;padding:6px 14px;border:none;background:rgba(10,20,40,.5);color:#cfe2f7;font-size:13px;cursor:pointer;touch-action:manipulation}
      #screens .seg button.on{background:linear-gradient(135deg,#2a9df4,#6ee9ff);color:#06101f;font-weight:700}
      #screens .set-about{margin-top:2px;padding:14px 16px;border-radius:16px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:4px}
      #screens .set-about[hidden]{display:none!important}
      #screens .about-title{font-size:20px;font-weight:900;background:linear-gradient(120deg,#6ee9ff,#ff8be0,#ffe27a);-webkit-background-clip:text;background-clip:text;color:transparent}
      #screens .about-line{font-size:13px;color:#cfe0f3;margin:2px 0}
      #screens .about-line.dim{color:#8fa9c8;font-size:12px}
      #screens .ach-note{font-size:13px;line-height:1.7;color:#b9cbe2;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}

      /* 小屏 / 手机横屏适配 */
      @media (max-width: 900px), (max-height: 540px){
        #screens .menu-wrap{padding:calc(26px + var(--sa-top,0px)) calc(24px + var(--sa-right,0px)) calc(26px + var(--sa-bottom,0px)) calc(24px + var(--sa-left,0px));gap:14px}
        #screens .menu-center{max-width:50vw}
        #screens .menu-title{font-size:clamp(38px,8vw,64px)}
        #screens .menu-actions{width:min(360px,44vw);gap:10px}
        #screens .mbtn{min-height:52px;font-size:16px;border-radius:16px}
        #screens .mbtn.big{min-height:72px;font-size:24px}
        #screens .mbtn.corner{min-height:48px;font-size:13px;padding:6px 14px}
        #screens .launch-logo-text{font-size:clamp(52px,14vw,140px)}
        #screens .launch-stage.loading .launch-logo-text{font-size:clamp(36px,9vw,92px)}
        #screens .launch-bar{height:10px;width:min(560px,60vw);bottom:calc(44px + var(--sa-bottom,0px))}
        #screens .story-play,#screens .story-menu-btn{width:48px;height:48px;top:calc(10px + var(--sa-top,0px))}
        #screens .story-play{left:calc(12px + var(--sa-left,0px))}
        #screens .story-menu-btn{right:calc(12px + var(--sa-right,0px))}
        #screens .story-panel{top:calc(62px + var(--sa-top,0px));right:calc(12px + var(--sa-right,0px))}
        #screens .story-band{min-height:150px}
        #screens .story-inner{padding:10px calc(20px + var(--sa-right,0px)) 8px calc(20px + var(--sa-left,0px));gap:5px}
        #screens .story-title{font-size:clamp(17px,3.6vw,24px)}
        #screens .story-text{font-size:clamp(12px,1.8vw,15px);line-height:1.62}
        #screens .panel{padding:14px 16px;gap:8px;max-height:92dvh;border-radius:20px}
        #screens .panel-title{font-size:18px}
        #screens .icon-x{width:48px;height:48px;min-width:48px;font-size:22px}
        #screens #scr-levels .panel{padding:calc(10px + var(--sa-top,0px)) calc(16px + var(--sa-right,0px)) calc(8px + var(--sa-bottom,0px)) calc(16px + var(--sa-left,0px))}
        #screens .starmap-viewport{height:320px}
        #screens .lv-star.starmap-node{width:118px}
        #screens .lv-star-name{font-size:12px;max-width:116px}
        #screens .lv-star-ico{width:56px;height:56px}
        #screens .gal-grid{grid-template-columns:1fr;gap:8px}
        #screens .gal-card{padding:9px 11px;gap:9px}
        #screens .gal-icon{width:34px;height:34px}
        #screens .set-row{padding:9px 11px}
        #screens .menu-foot{display:none}
      }
      @media(prefers-reduced-motion:reduce){#screens .launch-stars i,#screens .meteors i,#screens .mbtn.big::after,#screens .lv-star.current .lv-star-ico{animation:none!important}}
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

    this.buildLaunchStars();
    this.buildGallery();
    this.bindEvents();
    this.refreshSettingsUi();
  }

  private q(sel: string): HTMLElement {
    const el = this.root.querySelector(sel);
    if (!el) throw new Error("Screens 缺少元素 " + sel);
    return el as HTMLElement;
  }

  /** 启动页 / 加载页：随机白色圆角星点（JS 铺点，密度足够不空旷） */
  private buildLaunchStars(): void {
    const box = this.q("#launch-stars");
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 84; i++) {
      const s = document.createElement("i");
      const size = 2 + Math.random() * 3.2;
      s.style.left = (Math.random() * 100).toFixed(2) + "%";
      s.style.top = (Math.random() * 100).toFixed(2) + "%";
      s.style.width = size.toFixed(1) + "px";
      s.style.height = size.toFixed(1) + "px";
      s.style.setProperty("--d", (2.2 + Math.random() * 3.2).toFixed(2) + "s");
      s.style.animationDelay = (Math.random() * 3).toFixed(2) + "s";
      s.style.opacity = (0.35 + Math.random() * 0.6).toFixed(2);
      frag.appendChild(s);
    }
    box.appendChild(frag);
  }

  private markup(): string {
    const buffCards = Object.entries(CONFIG.buff.defs)
      .map(([id, d]) => {
        const factor = "factor" in d ? (d as { factor: number }).factor : 0.7;
        const step = "step" in d ? (d as { step: number }).step : 1;
        let extra = "";
        if (id === "drill") extra = `每级 ×${factor}：环扫光波充能 4 秒 → ${(4 * factor).toFixed(1)} 秒`;
        else if (id === "gearbox") extra = `每级 ×${factor}：光刃突进冷却 5 秒 → ${(5 * factor).toFixed(1)} 秒`;
        else if (id === "widen") extra = `每级 +${step} 像素：光刃突进作用范围`;
        else if (id === "spinSpeed") extra = `每级 +${step}：环扫光波充能上限`;
        else extra = "每级：环扫光波范围 +1 圈（3×3 → 5×5 → 7×7）";
        return `<div class="gal-card"><div class="gal-icon" style="background:linear-gradient(135deg,#9be7ff,#ffb3f0)"></div><div><div class="gal-name">${d.name}</div><div class="gal-tag">${d.desc} · 可叠加 ${d.maxLevel} 级</div><div class="gal-desc">${extra}</div></div></div>`;
      })
      .join("");
    return `
      <section class="screen launch" id="scr-launch" aria-label="启动">
        <div class="launch-stars" id="launch-stars" aria-hidden="true"></div>
        <div class="meteors" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="launch-stage" id="launch-stage-logo">
          <div class="launch-logo-text" role="img" aria-label="晶蚀航线">晶蚀航线</div>
        </div>
        <div class="launch-stage loading" id="launch-stage-loading" hidden>
          <div class="launch-logo-text" role="img" aria-label="晶蚀航线">晶蚀航线</div>
          <div class="launch-bar"><i id="launch-bar-fill"></i></div>
        </div>
      </section>

      <section class="screen menu" id="scr-menu">
        <button class="mbtn corner" id="menu-settings">设置</button>
        <div class="menu-wrap">
          <div class="menu-center">
            <h1 class="menu-title">晶蚀航线</h1>
          </div>
          <div class="menu-actions">
            <button class="mbtn primary big" id="menu-start">开始航行</button>
            <div class="menu-row">
              <button class="mbtn" id="menu-levels">星图</button>
              <button class="mbtn" id="menu-gallery">教程</button>
            </div>
            <div class="menu-row">
              <button class="mbtn" id="menu-ach">成就</button>
            </div>
          </div>
        </div>
        <div class="menu-foot">版本 0.1.0</div>
      </section>

      <section class="screen story" id="scr-story" aria-label="剧情">
        <div class="story-art" id="story-art"></div>
        <button class="story-tap" id="story-tap" aria-label="继续"></button>
        <button class="story-play" id="story-play" aria-label="自动播放">▶</button>
        <button class="story-menu-btn" id="story-menu-btn" aria-label="剧情选项"><i></i><i></i><i></i></button>
        <div class="story-panel" id="story-panel" role="dialog" aria-label="剧情选项">
          <div class="sp-row">
            <div class="sp-label"><span>主音量</span><b id="story-volume-val">80%</b></div>
            <input type="range" id="story-volume" min="0" max="100" step="1" aria-label="主音量" />
          </div>
          <div class="sp-row">
            <div class="sp-label"><span>播放速度</span></div>
            <div class="sp-seg" id="story-speed">
              <button type="button" data-speed="0.75">慢</button>
              <button type="button" data-speed="1" class="on">标准</button>
              <button type="button" data-speed="1.5">快</button>
            </div>
          </div>
          <button class="sp-skip" id="story-skip" type="button">跳过剧情</button>
        </div>
        <div class="story-band" id="story-band">
          <div class="story-inner">
            <div class="story-speaker" id="story-speaker"></div>
            <h2 class="story-title" id="story-title"></h2>
            <p class="story-text" id="story-text"></p>
          </div>
        </div>
      </section>

      <section class="modal" id="scr-levels" aria-label="星图">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">星图</div>
            <div class="starmap-top">
              <div class="starmap-progress" id="starmap-progress"></div>
              <button class="icon-x" id="levels-back" aria-label="关闭">×</button>
            </div>
          </div>
          <div class="starmap-viewport" id="starmap-viewport"><div class="starmap-track" id="screen-levels-list"></div></div>
          <div class="starmap-slider-wrap"><span class="starmap-slider-deco"></span><input type="range" class="starmap-slider" id="starmap-slider" min="0" max="1000" value="0" aria-label="星图滑动条" /><span class="starmap-slider-deco"></span></div>
        </div>
      </section>

      <section class="modal" id="scr-gallery" aria-label="教程">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">教程</div>
            <button class="icon-x" id="gallery-back" aria-label="关闭">×</button>
          </div>
          <div class="tut-tabs" id="tut-tabs" role="tablist">
            <button class="tut-tab on" data-tab="rules">玩法规则</button>
            <button class="tut-tab" data-tab="blocks">浊晶</button>
            <button class="tut-tab" data-tab="buffs">增幅</button>
            <button class="tut-tab" data-tab="skills">技能</button>
            <button class="tut-tab" data-tab="boss">首领</button>
            <button class="tut-tab" data-tab="ach">成就</button>
          </div>
          <div class="panel-body">
            <div class="tut-pane on" data-pane="rules">
              <ul class="tut-list">
                <li>每关的场地由浊晶铺满，场地随关卡推进而扩大。</li>
                <li>操纵「拾光者号」撞击并净化浊晶：持续撞击可逐步缩短净化时间；累计破坏会提升净化等级，从处理更硬的浊晶。</li>
                <li>清除浊晶获得星尘；星尘达到三档目标，即为本关的档位评价。</li>
                <li>将场上全部可打碎的浊晶清空即通关，点亮星图上对应的这颗星，并解锁下一颗星。</li>
                <li>星能会随净化恢复，充满后进入星潮共鸣：技能无冷却、净化更快；星能耗尽则本局失败。</li>
                <li>洁净覆盖全场、控制走位、挑选组成链的星谜核，比盲目冲撞更快清场。</li>
              </ul>
            </div>
            <div class="tut-pane" data-pane="blocks">
              <div class="tut-h">浊晶一览</div>
              <div class="gal-grid" id="gallery-blocks"></div>
            </div>
            <div class="tut-pane" data-pane="buffs">
              <div class="tut-h">净化增幅（触碰即可拾取，当前关卡有效，可叠加 2 级）</div>
              <div class="gal-grid" id="gallery-buffs">${buffCards}</div>
            </div>
            <div class="tut-pane" data-pane="skills">
              <div class="tut-h">技能与共鸣</div>
              <div class="tut-card"><div class="tt">环扫光波</div><div class="td">以拾光者号为中心清扫周围一圈浊晶。充能可叠加上限；每次充能沿按键转一圈，充满一格可释放一次。</div></div>
              <div class="tut-card"><div class="tt">光刃突进</div><div class="td">向面朝方向短促冲刺，穿过并切开沿途的晶层。使用后进入冷却，冷却沿按键转一圈，转满即可再次使用。</div></div>
              <div class="tut-card"><div class="tt">星潮共鸣</div><div class="td">星能充满后进入共鸣状态：技能无冷却、净化速度提升，适合在晶簇最密集时清场。</div></div>
              <div class="tut-card"><div class="tt">净化增幅</div><div class="td">场上发光晶体，触碰即拾取；只在本关生效，可叠加 2 级。效果见「增幅」页。</div></div>
            </div>
            <div class="tut-pane" data-pane="boss">
              <div class="tut-h">首领 · 雾噬巢心</div>
              <div class="tut-card"><div class="tt">雾噬巢心</div><div class="td">盘踞在第 1 星系终点的晶蚀巢核。它会在预警后释放雾蚀脉冲：红色警示区出现后立刻离开，等脉冲落下再贴近。用环扫光波与光刃突进命中巢心即可削减其生命；击败并清空全场即通关。</div></div>
            </div>
            <div class="tut-pane" data-pane="ach">
              <div class="tut-h">成就</div>
              <div class="ach-note">成就系统正在准备中，将在后续版本开放。届时这里会记录你在各个星系留下的航行纪录。</div>
            </div>
          </div>
        </div>
      </section>

      <section class="modal" id="scr-settings" aria-label="设置">
        <div class="panel">
          <div class="panel-head">
            <div class="panel-title">设置</div>
            <button class="icon-x" id="set-close" aria-label="关闭">×</button>
          </div>
          <div class="panel-body">
            <div class="set-row">
              <div><div class="set-name">主音量</div><div class="set-desc">全部提示音与音效的音量；调到 0 即静音</div></div>
              <div class="set-ctl"><input type="range" id="set-volume" min="0" max="100" step="1" /><span id="set-volume-val" style="font-size:12px;color:#bfe9ff;min-width:40px;text-align:right"></span></div>
            </div>
            <div class="set-row">
              <div><div class="set-name">画质档位</div><div class="set-desc">自动按设备识别；低端机建议选「低」</div></div>
              <div class="seg" id="set-quality">
                <button data-q="auto">自动</button><button data-q="high">高</button><button data-q="mid">中</button><button data-q="low">低</button>
              </div>
            </div>
            <div class="set-row">
              <div><div class="set-name">关于</div><div class="set-desc">版本信息、简介与版权</div></div>
              <div class="set-ctl"><button class="btn ghost small" id="set-about-btn" type="button">查看</button></div>
            </div>
            <div class="set-about" id="set-about-box" hidden>
              <div class="about-title">晶蚀航线</div>
              <div class="about-line">版本 0.1.0</div>
              <div class="about-line">驾驶清道舰「拾光者号」撞碎浊晶，点亮被晶蚀吞没的航道。</div>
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
    click("#menu-gallery", () => {
      this.switchTab("rules");
      this.openModal("gallery");
    });
    click("#menu-ach", () => {
      this.switchTab("ach");
      this.openModal("gallery");
    });
    click("#menu-settings", () => this.openModal("settings"));

    // 剧情页
    click("#story-play", () => this.toggleAuto());
    click("#story-menu-btn", () => {
      this.q("#story-panel").classList.toggle("open");
    });
    click("#story-tap", () => this.advanceStory());
    click("#story-skip", () => {
      this.q("#story-panel").classList.remove("open");
      this.skipStory();
    });
    this.q("#story-speed").querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.onUiClick?.();
        const v = Number(btn.dataset.speed);
        if (v > 0) {
          this.storySpeed = v;
          this.q("#story-speed").querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", b === btn));
        }
      });
    });
    const storyVol = this.q("#story-volume") as HTMLInputElement;
    storyVol.addEventListener("input", () => {
      this.setVolume(storyVol.valueAsNumber / 100);
    });
    // 点剧情面板内部不推进
    this.q("#story-panel").addEventListener("click", (e) => e.stopPropagation());

    // 弹窗遮罩空白处关闭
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

    // 教程页签
    this.q("#tut-tabs").querySelectorAll<HTMLButtonElement>(".tut-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.onUiClick?.();
        const t = btn.dataset.tab as TutTab | undefined;
        if (t) this.switchTab(t);
      });
    });

    // 星图滑动条
    const viewport = this.q("#starmap-viewport");
    viewport.addEventListener("scroll", () => {
      if (this.modal === "levels") this.syncStarSlider();
    }, { passive: true });
    const slider = this.q("#starmap-slider") as HTMLInputElement;
    slider.addEventListener("input", () => {
      const max = viewport.scrollWidth - viewport.clientWidth;
      viewport.scrollLeft = (Number(slider.value) / 1000) * Math.max(0, max);
    });

    // 设置控件
    const vol = this.q("#set-volume") as HTMLInputElement;
    vol.addEventListener("input", () => this.setVolume(vol.valueAsNumber / 100));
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
    click("#set-about-btn", () => {
      const box = this.q("#set-about-box");
      const open = box.hasAttribute("hidden");
      if (open) box.removeAttribute("hidden");
      else box.setAttribute("hidden", "");
      this.q("#set-about-btn").textContent = open ? "收起" : "查看";
    });

    // 剧情：Enter / 空格推进
    window.addEventListener("keydown", (e) => {
      if (!this.storyOpen) return;
      if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "BUTTON" || t.tagName === "INPUT")) return;
        e.preventDefault();
        this.onUiClick?.();
        this.advanceStory();
      }
    });
  }

  private setVolume(v: number): void {
    const val = Math.max(0, Math.min(1, v));
    this.settings.volume = val;
    this.refreshSettingsUi();
    this.emitSettings();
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
    if (canvas) canvas.style.visibility = name === null || name === "story" || name === "menu" ? "hidden" : "visible";
    document.body.classList.toggle("menu-mode", name === "menu");
    document.body.classList.toggle("no-canvas", name !== null);
    history.replaceState(null, "", name ? `#${name}` : "#play");
    this.stopStarAnim();
    this.closeModalDom();
    this.modal = null;
    if (name !== "story") {
      this.stopTyping();
      this.clearAutoTimer();
      this.autoPlay = false;
      this.updatePlayBtn();
      this.q("#story-panel").classList.remove("open");
      this.storyDone = null;
    }
  }

  private closeModalDom(): void {
    for (const el of [this.levelsEl, this.galleryEl, this.settingsEl]) {
      el.classList.remove("open");
    }
  }

  /** 进入玩法：隐藏所有屏幕，恢复画布显示并清掉菜单态 */
  hideAll(): void {
    for (const el of [this.launchEl, this.menuEl, this.storyEl, this.levelsEl, this.galleryEl, this.settingsEl]) {
      el.classList.remove("open");
    }
    const canvas = document.querySelector("#app canvas") as HTMLElement | null;
    if (canvas) canvas.style.visibility = "visible";
    document.body.classList.remove("menu-mode", "no-canvas", "modal-open");
    history.replaceState(null, "", "#play");
    this.stopTyping();
    this.clearAutoTimer();
    this.stopStarAnim();
    this.autoPlay = false;
    this.q("#story-panel")?.classList.remove("open");
    this.storyDone = null;
    this.modal = null;
  }

  // ---------- 启动页 / 加载页 ----------
  showLaunch(done: () => void): void {
    this.pendingHash = location.hash.startsWith("#") && location.hash.length > 1 ? location.hash : null;
    this.showScreen("launch");
    this.launchEl.classList.remove("loading");
    this.launchDone = done;
    const logo = this.q("#launch-stage-logo") as HTMLElement;
    const loading = this.q("#launch-stage-loading") as HTMLElement;
    logo.hidden = false;
    loading.hidden = true;
    const bar = this.q("#launch-bar-fill") as HTMLElement;
    bar.style.transform = "scaleX(0)";
    window.setTimeout(() => this.startLoadingPhase(), 1600);
  }

  /** 阶段一结束：Logo 停留 1.6 秒后进入加载页（纯白底部进度条至少 1.5 秒，不显示百分比） */
  private startLoadingPhase(): void {
    if (!this.launchEl.classList.contains("open") || !this.launchDone) return;
    const logo = this.q("#launch-stage-logo") as HTMLElement;
    const loading = this.q("#launch-stage-loading") as HTMLElement;
    const bar = this.q("#launch-bar-fill") as HTMLElement;
    logo.hidden = true;
    loading.hidden = false;
    this.launchEl.classList.add("loading");
    bar.style.transform = "scaleX(0)";
    const total = 1500;
    const t0 = performance.now();
    const step = (now: number): void => {
      if (!this.launchDone || !this.launchEl.classList.contains("open")) return;
      const p = Math.min(1, (now - t0) / total);
      bar.style.transform = `scaleX(${p.toFixed(4)})`;
      if (p >= 1) {
        const cb = this.launchDone;
        this.launchDone = null;
        this.launchEl.classList.remove("open", "loading");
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
    /* 主菜单只保留「开始航行 / 星图 / 教程 / 成就 / 设置」；进度信息移入星图页 */
  }

  // ---------- 剧情页 ----------
  showStory(id: string, done: () => void): void {
    const def = STORIES[id];
    if (!def) {
      done();
      return;
    }
    this.storyCards = def.cards;
    this.storyIndex = 0;
    this.storyDone = done;
    this.autoPlay = false;
    this.clearAutoTimer();
    this.updatePlayBtn();
    this.q("#story-panel").classList.remove("open");
    this.showScreen("story");
    this.renderStory();
  }

  private renderStory(): void {
    const card = this.storyCards[this.storyIndex];
    if (!card) return;
    const accent = STORY_ACCENTS[this.storyIndex % STORY_ACCENTS.length];
    this.storyEl.style.setProperty("--accent", accent);
    const art = this.q("#story-art");
    if (card.image) {
      art.classList.add("has-img");
      art.style.setProperty("--art", `url('${card.image}')`);
    } else {
      art.classList.remove("has-img");
      art.style.removeProperty("--art");
    }
    const sp = this.q("#story-speaker");
    if (card.speaker) {
      sp.style.display = "inline-flex";
      sp.textContent = card.speaker;
    } else {
      sp.style.display = "none";
      sp.textContent = "";
    }
    this.q("#story-title").textContent = card.title;
    const inner = this.q(".story-inner");
    if (inner) {
      inner.scrollTop = 0;
      inner.classList.remove("in");
      void (inner as HTMLElement).offsetWidth;
      inner.classList.add("in");
    }
    this.cardShownAt = performance.now();
    this.clearAutoTimer();
    this.startTyping(card.text);
  }

  private startTyping(text: string): void {
    this.stopTyping();
    this.typeFull = text;
    this.typePos = 0;
    const el = this.q("#story-text");
    el.classList.remove("done", "typing");
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || text.length === 0) {
      el.textContent = text;
      el.classList.add("done");
      this.scheduleAuto();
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
    this.scheduleAuto();
  }

  private stopTyping(): void {
    if (this.typeTimer !== null) {
      window.clearInterval(this.typeTimer);
      this.typeTimer = null;
    }
    this.typing = false;
  }

  private clearAutoTimer(): void {
    if (this.autoTimer !== null) {
      window.clearTimeout(this.autoTimer);
      this.autoTimer = null;
    }
  }

  private scheduleAuto(): void {
    this.clearAutoTimer();
    if (!this.autoPlay || !this.storyOpen) return;
    const delay = (1400 + this.typeFull.length * 55) / this.storySpeed;
    this.autoTimer = window.setTimeout(() => {
      this.autoTimer = null;
      if (this.autoPlay && this.storyOpen) this.storyNext();
    }, delay);
  }

  private updatePlayBtn(): void {
    const btn = this.q("#story-play");
    btn.textContent = this.autoPlay ? "Ⅱ" : "▶";
    btn.classList.toggle("on", this.autoPlay);
  }

  private toggleAuto(): void {
    if (!this.storyOpen) return;
    this.autoPlay = !this.autoPlay;
    this.updatePlayBtn();
    if (this.autoPlay) {
      if (!this.typing) this.scheduleAuto();
    } else {
      this.clearAutoTimer();
    }
  }

  /** 推进剧情：每条至少显示 0.5 秒才能翻到下一条（防连点）；打字中先补全文字 */
  advanceStory(): void {
    if (!this.storyOpen) return;
    if (performance.now() - this.cardShownAt < 500) return;
    if (this.typing) {
      this.finishTyping();
      return;
    }
    this.clearAutoTimer();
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
    this.clearAutoTimer();
    this.autoPlay = false;
    this.updatePlayBtn();
    this.q("#story-panel").classList.remove("open");
    this.storyEl.classList.remove("open");
    const cb = this.storyDone;
    this.storyDone = null;
    cb?.();
  }

  // ---------- 弹窗 ----------
  private switchTab(tab: TutTab): void {
    this.q("#tut-tabs").querySelectorAll<HTMLButtonElement>(".tut-tab").forEach((b) => {
      b.classList.toggle("on", b.dataset.tab === tab);
    });
    this.galleryEl.querySelectorAll<HTMLElement>(".tut-pane").forEach((p) => {
      p.classList.toggle("on", p.dataset.pane === tab);
    });
    const body = this.galleryEl.querySelector(".panel-body") as HTMLElement | null;
    if (body) body.scrollTop = 0;
  }

  private openModal(name: ModalName): void {
    if (name === "levels") this.renderLevels();
    if (name === "settings") this.refreshSettingsUi();
    if (name !== "levels") this.stopStarAnim();
    this.closeModalDom();
    this.modal = name;
    const el = name === "levels" ? this.levelsEl : name === "gallery" ? this.galleryEl : this.settingsEl;
    el.classList.add("open");
    document.body.classList.add("modal-open");
    history.replaceState(null, "", `#${name}`);
    // 弹窗期间隐藏主菜单文字层（保持 3D / 星系背景可见）
    this.menuEl.classList.remove("open");
  }

  closeModal(): void {
    if (!this.modal) return;
    this.modal = null;
    this.stopStarAnim();
    document.body.classList.remove("modal-open");
    history.replaceState(null, "", "#menu");
    this.closeModalDom();
    const box = this.q("#set-about-box");
    box.setAttribute("hidden", "");
    this.q("#set-about-btn").textContent = "查看";
    if (this.menuInfo) {
      this.menuEl.classList.add("open");
      this.renderMenuInfo();
    }
  }

  // ---------- 星图（星系 / 星星 / 随机浮动 / 淡金连线） ----------
  private stopStarAnim(): void {
    if (this.starRaf !== null) {
      cancelAnimationFrame(this.starRaf);
      this.starRaf = null;
    }
  }

  private syncStarSlider(): void {
    const vp = this.q("#starmap-viewport");
    const sl = this.q("#starmap-slider") as HTMLInputElement;
    const max = vp.scrollWidth - vp.clientWidth;
    sl.value = max > 0 ? String(Math.round((vp.scrollLeft / max) * 1000)) : "0";
  }

  private renderLevels(): void {
    this.stopStarAnim();
    const info = this.menuInfo;
    if (!info) return;
    const total = info.levels.length;
    const prog = this.q("#starmap-progress");
    prog.innerHTML = `<span class="sp-galaxy">第 1 星系</span><span class="sp-dot">·</span><span>已点亮 <b>${info.clearedCount}</b> / ${total} 颗星</span>`;

    const list = this.q("#screen-levels-list");
    const viewport = this.q("#starmap-viewport");
    // 按视口宽度自适应间距：窄屏（手机横屏）尽量让 7 颗星一屏排开，不把首尾星星切一半
    const vw = viewport.clientWidth || window.innerWidth || 1280;
    const padX = Math.max(64, Math.min(110, Math.round(vw * 0.085)));
    const step = total > 1 ? Math.max(92, Math.min(172, (vw - padX * 2) / (total - 1))) : 172;
    const nodes = info.levels.map((lv, i) => ({
      lv,
      i,
      x: padX + i * step,
      baseY: 126 + (i % 2 === 0 ? 0 : 58) + Math.sin(i * 0.9) * 14,
    }));
    const width = padX * 2 + Math.max(0, total - 1) * step;
    const centerOff = 31;
    const linePts = nodes.map((n) => `${n.x},${(n.baseY + centerOff).toFixed(1)}`).join(" ");
    const firstOpen = info.levels.findIndex((lv) => !lv.locked && !lv.cleared);

    const svgDefs = `<svg class="starmap-defs" width="0" height="0" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><defs>
      <linearGradient id="starGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fff3c4"/><stop offset="45%" stop-color="#ffd45e"/><stop offset="100%" stop-color="#f0a51e"/></linearGradient>
      <linearGradient id="starSilver" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#d8dee9"/><stop offset="100%" stop-color="#8d96a6"/></linearGradient>
      <linearGradient id="lineGold" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#ffe9a8"/><stop offset="50%" stop-color="#ffd166"/><stop offset="100%" stop-color="#ffe9a8"/></linearGradient>
    </defs></svg>`;

    const nodesHtml = nodes
      .map(({ lv, i, x, baseY }) => {
        const shortName = lv.name.includes("·") ? lv.name.split("·").slice(1).join("·").trim() : lv.name;
        const isCurrent = i === firstOpen;
        const cls = `lv-star starmap-node${lv.locked ? " locked" : ""}${lv.cleared ? " cleared" : ""}${isCurrent ? " current" : ""}`;
        return `<button class="${cls}" data-idx="${i}" style="left:${x}px;top:${baseY}px" ${lv.locked ? "disabled" : ""} aria-label="${lv.name}">
          <span class="lv-star-ico"><svg class="lv-star-svg" viewBox="0 0 64 64" aria-hidden="true"><path d="${STAR_PATH}"/></svg></span>
          <span class="lv-star-name">${shortName}</span>
        </button>`;
      })
      .join("");

    list.innerHTML =
      svgDefs +
      `<svg class="starmap-svg" width="${width}" height="360" viewBox="0 0 ${width} 360" aria-hidden="true">
        <polyline id="starmap-line" points="${linePts}" fill="none" stroke="url(#lineGold)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/>
      </svg>` +
      nodesHtml;

    // 星星上下随机浮动（幅度受限），连线跟着变长变短变位置
    const nodeEls = Array.from(list.querySelectorAll<HTMLButtonElement>(".starmap-node"));
    const lineEl = list.querySelector<SVGPolylineElement>("#starmap-line");
    const motion = nodes.map(() => ({
      amp: 8 + Math.random() * 7,
      speed: 0.0009 + Math.random() * 0.0007,
      phase: Math.random() * Math.PI * 2,
    }));
    const tick = (now: number): void => {
      if (this.modal !== "levels") {
        this.starRaf = null;
        return;
      }
      const pts: string[] = [];
      nodeEls.forEach((el, k) => {
        const n = nodes[k];
        const m = motion[k];
        const y = n.baseY + Math.sin(now * m.speed + m.phase) * m.amp;
        el.style.top = y.toFixed(1) + "px";
        pts.push(`${n.x},${(y + centerOff).toFixed(1)}`);
      });
      if (lineEl) lineEl.setAttribute("points", pts.join(" "));
      this.starRaf = requestAnimationFrame(tick);
    };
    this.starRaf = requestAnimationFrame(tick);

    requestAnimationFrame(() => {
      const viewportEl = this.q("#starmap-viewport");
      viewportEl.scrollLeft = 0;
      const cur = list.querySelector<HTMLButtonElement>(".starmap-node.current") ?? nodeEls[0];
      cur?.scrollIntoView({ inline: "center", block: "nearest" });
      this.syncStarSlider();
    });

    nodeEls.forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        if (Number.isNaN(idx) || info.levels[idx]?.locked) return;
        this.onUiClick?.();
        this.stopStarAnim();
        this.closeModalDom();
        this.modal = null;
        document.body.classList.remove("modal-open");
        this.menuEl.classList.remove("open");
        this.onSelectLevel?.(idx);
      });
    });
    void viewport;
  }

  // ---------- 教程（原图鉴改造） ----------
  private buildGallery(): void {
    const blocks = [
      { name: "轻浊晶", tag: "硬度 1 · 10 星尘", color: "linear-gradient(135deg,#dffaff,#83d9ec)", desc: "淡青白半透明晶块，初始净化耗时 0.55 秒，随累计破坏逐步缩短，最低 0.18 秒。" },
      { name: "中浊晶", tag: "硬度 2 · 20 星尘", color: "linear-gradient(135deg,#ffd197,#bc773d)", desc: "琥珀色双层晶块，需净化等级 II（累计破坏 8 块）才可处理；净化耗时 1.15 秒，最低 0.38 秒。" },
      { name: "重浊晶", tag: "硬度 3 · 40 星尘", color: "linear-gradient(135deg,#9678c7,#382954)", desc: "深紫厚晶块，需净化等级 III（累计破坏 20 块）才可处理；净化耗时 1.90 秒，最低 0.65 秒。" },
      { name: "虹彩晶", tag: "硬度 1 · 150 星尘", color: "linear-gradient(135deg,#6ee9ff,#a58bff 45%,#ff8be0 75%,#ffe27a)", desc: "带流动细线的高分晶簇，净化耗时 0.10 秒（最低 0.045 秒）。可自然出现，也可由星谜核或星潮共鸣临时转化。" },
      { name: "星谜核", tag: "硬度 1 · 30 星尘 · 星形", color: "linear-gradient(135deg,#fff3a6,#ffd23e)", star: true, desc: "金白色星核。击碎后，周围 3×3 的晶体临时转为虹彩晶，持续 5 秒。" },
      { name: "固核浊晶", tag: "不可破坏 · 路线障碍", color: "linear-gradient(145deg,#8b98a8,#4c5868)", desc: "灰黑晶墙，普通净化无法破坏，只能绕行。星谜核的效应可将其临时转化为虹彩晶。" },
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
    const pct = Math.round(s.volume * 100);
    const vol = this.q("#set-volume") as HTMLInputElement;
    vol.value = String(pct);
    this.q("#set-volume-val").textContent = `${pct}%`;
    this.q("#set-quality").querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.q === s.quality);
    });
    const sv = this.root.querySelector("#story-volume") as HTMLInputElement | null;
    if (sv) {
      sv.value = String(pct);
      this.q("#story-volume-val").textContent = `${pct}%`;
    }
  }

  /** ESC：依次关闭 剧情/弹窗；启动页不可关 */
  handleEscape(): boolean {
    if (this.launchOpen) {
      return false;
    }
    if (this.storyOpen) {
      if (this.q("#story-panel").classList.contains("open")) {
        this.q("#story-panel").classList.remove("open");
        return true;
      }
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

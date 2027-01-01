import { CONFIG } from "../core/config";
import type { Game } from "../core/game";
import type { BuffId, FxEvent, GameResult } from "../core/types";

/**
 * HUD（双模式）：
 * - PC：右下角两个方形技能卡（大号数值）+ 左上/顶部信息，键鼠文案
 * - 触控：左下虚拟摇杆、右下两个圆形技能钮（大号数值+冷却遮罩）、圆形暂停/声音键；
 *         暂停层提供「继续游戏 / 重新开始 / 关于」按钮，不出现 Esc / R / 左键 等键盘文案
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
  private settleText!: HTMLElement;
  private restartLabel!: HTMLElement;
  private pauseEl!: HTMLElement;
  private aboutEl!: HTMLElement;
  private soundBtn!: HTMLElement;
  private levelNameEl!: HTMLElement;
  private tutorialEl!: HTMLElement;
  private tutStepEl!: HTMLElement;
  private tutTextEl!: HTMLElement;
  private settleNextBtn!: HTMLElement;
  private bossBarEl!: HTMLElement;
  private bossPipsEl!: HTMLElement;
  private bossWarnEl!: HTMLElement;
  private bossPipsKey = "";
  private levelsEl!: HTMLElement;
  private levelsListEl!: HTMLElement;
  private levelInfos: { name: string; size?: string; locked: boolean; best: number }[] = [];

  // PC 技能卡
  private sweepCard!: HTMLElement;
  private dashCard!: HTMLElement;
  private sweepVal!: HTMLElement;
  private dashVal!: HTMLElement;

  // 触控技能钮
  private mSweepBtn!: HTMLElement;
  private mDashBtn!: HTMLElement;
  private mSweepVal!: HTMLElement;
  private mDashVal!: HTMLElement;

  private mode: "pc" | "touch";
  private settleShown = false;
  private lastScorePop = 0;

  get isTouch(): boolean {
    return this.mode === "touch";
  }
  onModeChange: ((mode: "pc" | "touch") => void) | null = null;
  onRestart: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onTouchSweep: (() => void) | null = null;
  onTouchDash: (() => void) | null = null;
  onTouchPause: (() => void) | null = null;
  onSoundToggle: (() => void) | null = null;
  onNextLevel: (() => void) | null = null;
  onSelectLevel: ((index: number) => void) | null = null;
  onExitToMenu: (() => void) | null = null;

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
      #hud{position:fixed;inset:0;pointer-events:none;font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#e6edf3;z-index:10;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
      #hud button{font-family:inherit}
      #hud:not(.touch) .touch-only{display:none!important}
      #hud.touch .pc-only{display:none!important}

      #hud .top{position:absolute;top:calc(10px + var(--sa-top,0px));left:0;right:0;display:flex;justify-content:center;gap:10px;flex-wrap:wrap;padding:0 200px;box-sizing:border-box}
      #hud .top .pill{background:rgba(8,12,24,.62);border:1px solid rgba(120,200,255,.2);border-radius:999px;padding:6px 14px;font-size:14px;white-space:nowrap}
      #hud.touch .top{gap:6px;padding:0 126px}
      #hud.touch .top .pill{font-size:12px;padding:4px 10px}
      #hud .top .pill.bump{animation:pillBump .16s ease-out}
      @keyframes pillBump{0%{transform:scale(1)}50%{transform:scale(1.09)}100%{transform:scale(1)}}

      #hud .top-actions{position:absolute;top:calc(8px + var(--sa-top,0px));right:calc(12px + var(--sa-right,0px));display:flex;gap:8px;align-items:center;pointer-events:auto}
      #hud .iconbtn{min-width:44px;height:44px;padding:0 12px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:rgba(8,12,24,.62);border:1px solid rgba(255,255,255,.22);font-size:13px;color:#e6edf3;pointer-events:auto;cursor:pointer;touch-action:manipulation;box-sizing:border-box}
      #hud button:focus-visible{outline:2px solid #9ff2ff;outline-offset:2px}
      #hud.touch .iconbtn{border-radius:50%;width:48px;height:48px;min-width:48px;padding:0;font-size:12px;background:rgba(8,12,24,.55)}
      #hud .iconbtn:active{transform:scale(.93)}
      #hud .iconbtn.muted{opacity:.55;color:#8aa0b8}
      #hud .iconbtn#pause-btn{border-color:rgba(140,220,255,.48);background:rgba(18,40,74,.72)}
      #hud.touch .iconbtn#pause-btn{border-color:rgba(255,255,255,.22);background:rgba(8,12,24,.55)}
      #hud .tutorial{position:absolute;top:calc(130px + var(--sa-top,0px));left:50%;transform:translateX(-50%);max-width:min(600px,84vw);box-sizing:border-box;display:none;align-items:center;justify-content:center;gap:10px;background:rgba(8,16,32,.86);border:1px solid rgba(110,220,255,.55);border-radius:12px;padding:8px 16px;font-size:14px;line-height:1.35;text-align:center;box-shadow:0 0 24px rgba(80,180,255,.22);pointer-events:none}
      #hud .tutorial b{color:#6ee9ff;font-weight:700;white-space:nowrap}
      #hud.touch .tutorial{top:calc(112px + var(--sa-top,0px));font-size:13px;padding:7px 12px}
      #hud .settle .btns{display:flex;gap:10px;justify-content:center;margin-top:16px}
      #hud .settle .btns button{margin-top:0}
      #hud .settle button.next{background:linear-gradient(180deg,#f0a92c,#d98016)}
      #hud .settle button.locked-btn{background:#39465c;color:#9fb2cc;cursor:not-allowed}
      #hud .levels{position:absolute;inset:0;display:none;justify-content:center;align-items:center;background:rgba(4,7,16,.72);pointer-events:auto;z-index:26}
      #hud .levels .box{background:#1b2230;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:20px 22px;width:min(460px,88vw);max-height:86vh;box-sizing:border-box;display:flex;flex-direction:column;gap:10px}
      #hud .levels .ptitle{font-size:19px;font-weight:600;text-align:center}
      #hud .levels .list{overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px;touch-action:pan-y;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
      #hud .lvl-item{display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%;min-height:46px;padding:8px 12px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(110,200,255,.35);background:rgba(47,129,247,.14);color:#e6f2ff;font-size:14px;text-align:left;cursor:pointer;touch-action:manipulation}
      #hud .lvl-item:active{transform:scale(.985)}
      #hud .lvl-item.current{border-color:rgba(255,210,120,.75);background:rgba(240,169,44,.16)}
      #hud .lvl-item.locked{opacity:.45;border-color:rgba(255,255,255,.14);background:rgba(255,255,255,.05);cursor:not-allowed}
      #hud .lvl-item .lvl-best{font-size:12px;color:#ffd98a;white-space:nowrap}
      #hud .lvl-item .lvl-size{font-style:normal;font-size:11px;color:#8fd4ff;opacity:.8;margin-left:6px}
      #hud .lvl-item.locked .lvl-best{color:#9fb2cc}

      #hud .buffs{position:absolute;top:calc(58px + var(--sa-top,0px));left:0;right:0;display:none;justify-content:center;gap:6px;flex-wrap:wrap;font-size:12px;pointer-events:none;padding:0 170px;box-sizing:border-box}
      #hud .buffs span{background:rgba(90,60,160,.62);border:1px solid rgba(200,170,255,.42);border-radius:999px;padding:3px 10px;white-space:nowrap}
      #hud.touch .buffs{top:calc(46px + var(--sa-top,0px));font-size:11px;padding:0 150px}
      #hud.touch .buffs span{padding:2px 8px}

      #hud .toast{position:absolute;top:calc(98px + var(--sa-top,0px));left:0;right:0;text-align:center;font-size:16px;font-weight:600;color:#ffe066;text-shadow:0 2px 8px rgba(0,0,0,.85);opacity:0;transition:opacity .2s;pointer-events:none;padding:0 12px}
      #hud.touch .toast{top:calc(84px + var(--sa-top,0px));font-size:14px}

      /* 章末首领血条与预警横幅（位于顶部信息下方） */
      #hud .bossbar{position:absolute;top:calc(42px + var(--sa-top,0px));left:50%;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:4px;pointer-events:none;z-index:12}
      #hud .bossbar .bname{font-size:13px;font-weight:700;color:#ffb3d9;letter-spacing:.08em;text-shadow:0 2px 8px rgba(0,0,0,.9)}
      #hud .bossbar .btrack{display:flex;gap:4px;padding:3px 5px;background:rgba(12,6,20,.72);border:1px solid rgba(255,107,214,.45);border-radius:999px}
      #hud .bossbar .bpip{width:26px;height:9px;border-radius:5px;background:linear-gradient(90deg,#ff5f9e,#ff9df0);box-shadow:0 0 8px rgba(255,107,214,.55);transition:opacity .2s,background .2s}
      #hud .bossbar .bpip.empty{background:rgba(255,255,255,.14);box-shadow:none}
      #hud .bossbar .bwarn{font-size:13px;font-weight:700;color:#fff;background:rgba(220,40,80,.9);border:1px solid rgba(255,210,220,.7);border-radius:8px;padding:2px 12px;opacity:0;transition:opacity .12s;animation:bossWarn .55s ease-in-out infinite alternate}
      #hud .bossbar .bwarn.on{opacity:1}
      @keyframes bossWarn{0%{transform:scale(1)}100%{transform:scale(1.06)}}
      #hud.touch .bossbar{top:calc(34px + var(--sa-top,0px))}
      #hud.touch .bossbar .bpip{width:20px;height:8px}

      #hud .bottom{position:absolute;left:0;right:0;bottom:calc(14px + var(--sa-bottom,0px));display:flex;flex-direction:column;align-items:center;gap:5px;pointer-events:none}
      #hud .ebar{width:min(520px,80vw);height:14px;background:rgba(0,0,0,.55);border-radius:8px;overflow:hidden;border:1px solid rgba(255,255,255,.12)}
      #hud .efill{height:100%;background:#f5c542;transition:width .1s linear}
      #hud .elabel{font-size:12px;opacity:.88;white-space:nowrap;font-variant-numeric:tabular-nums}
      #hud.touch .bottom{bottom:calc(18px + var(--sa-bottom,0px))}
      #hud.touch .ebar{width:min(420px,42vw);height:16px}
      #hud.resonance .ebar{box-shadow:0 0 20px rgba(255,180,255,.6),0 0 6px rgba(110,233,255,.6);border-color:rgba(255,220,150,.75)}
      #hud.resonance .elabel{color:#ffe9a8;font-weight:600}
      #hud.low .efill{background:#ff5f73!important;animation:lowPulse .7s ease-in-out infinite alternate}
      #hud.low .elabel{color:#ff8b9a;font-weight:600}
      @keyframes lowPulse{from{opacity:.55}to{opacity:1}}

      /* PC 方形技能卡：大号数值 */
      #hud .skills{position:absolute;right:18px;bottom:18px;display:flex;gap:10px;pointer-events:none}
      #hud .skill{min-width:124px;min-height:70px;box-sizing:border-box;background:rgba(8,12,24,.68);border:1px solid rgba(255,255,255,.2);border-radius:12px;padding:8px 14px;text-align:left}
      #hud .sk-head{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:14px;color:#cfe0f5}
      #hud .sk-key{font-size:11px;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.12);color:#9fb2cc}
      #hud .sk-val{font-size:28px;font-weight:700;line-height:1.15;color:#ffe27a;font-variant-numeric:tabular-nums;white-space:nowrap}
      #hud .skill.ready{border-color:rgba(110,233,255,.55);box-shadow:0 0 14px rgba(110,233,255,.15)}
      #hud .skill.cooling .sk-val{color:#a7b6cc}
      #hud .skill.over .sk-val{background:linear-gradient(90deg,#6ee9ff,#ff8be0,#ffe27a);-webkit-background-clip:text;background-clip:text;color:transparent}
      #hud .skill.pop{animation:skillPop .18s ease-out}
      #hud .skill.deny{animation:skillDeny .26s linear}
      @keyframes skillPop{0%{transform:scale(1)}45%{transform:scale(.92)}100%{transform:scale(1)}}
      @keyframes skillDeny{0%,100%{transform:translateX(0)}25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}

      /* 触控：摇杆与圆形技能钮 */
      #hud .joystick{position:absolute;left:calc(44px + var(--sa-left,0px));bottom:calc(38px + var(--sa-bottom,0px));width:140px;height:140px;border-radius:50%;background:rgba(120,200,255,.08);border:2px solid rgba(140,220,255,.3);display:block;pointer-events:none;touch-action:none;box-sizing:border-box}
      #hud .joystick.active{border-color:rgba(140,230,255,.72);background:rgba(120,200,255,.15);box-shadow:0 0 26px rgba(110,220,255,.28)}
      #hud .joystick .stick{position:absolute;left:50%;top:50%;width:58px;height:58px;border-radius:50%;background:rgba(120,200,255,.75);border:2px solid rgba(255,255,255,.55);transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 0 16px rgba(110,220,255,.35)}
      #hud .mSkills{position:absolute;right:calc(18px + var(--sa-right,0px));bottom:calc(24px + var(--sa-bottom,0px));display:flex;gap:18px;align-items:flex-end}
      #hud .mskill{position:relative;width:100px;height:100px;box-sizing:border-box;border-radius:50%;background:rgba(8,14,28,.66);border:2px solid rgba(120,200,255,.45);display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:auto;touch-action:none;overflow:hidden;box-shadow:0 0 18px rgba(80,180,255,.16)}
      #hud .mskill::before{content:"";position:absolute;inset:0;border-radius:50%;background:conic-gradient(rgba(2,5,12,.72) calc(var(--p,0)*1%), transparent 0);pointer-events:none}
      #hud .mskill .mlabel{position:relative;font-size:17px;font-weight:600;letter-spacing:1px}
      #hud .mskill em{position:relative;font-style:normal;font-size:22px;font-weight:700;color:#ffe27a;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.15}
      #hud .mskill.cooling em{color:#a7b6cc}
      #hud .mskill.empty em{color:#ff7b93}
      #hud .mskill.over em{background:linear-gradient(90deg,#6ee9ff,#ff8be0,#ffe27a);-webkit-background-clip:text;background-clip:text;color:transparent}
      #hud .mskill:active{transform:scale(.94)}
      #hud .mskill.pop{animation:skillPop .18s ease-out}
      #hud .mskill.deny{animation:skillDeny .26s linear}

      /* 暂停 / 结算 / 关于 */
      #hud .pause{position:absolute;inset:0;display:none;justify-content:center;align-items:center;background:rgba(4,7,16,.62);pointer-events:auto;z-index:20}
      #hud .pause .box{background:#1b2230;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:22px 30px;text-align:center;min-width:min(260px,84vw);max-height:92dvh;overflow-y:auto;box-sizing:border-box;touch-action:pan-y;pointer-events:auto}
      #hud .ptitle{font-size:21px;font-weight:600;margin-bottom:6px}
      #hud .pause-hint{font-size:13px;opacity:.75;margin-bottom:6px}
      #hud .pbtn{display:flex;width:100%;min-height:46px;margin-top:10px;align-items:center;justify-content:center;background:rgba(47,129,247,.16);border:1px solid rgba(110,200,255,.45);border-radius:10px;color:#e6f2ff;font-size:16px;cursor:pointer;pointer-events:auto;touch-action:manipulation}
      #hud .pbtn.primary{background:linear-gradient(180deg,#2f81f7,#2567d8);border-color:rgba(150,210,255,.6);font-weight:600}
      #hud .pbtn:active{transform:scale(.97)}

      #hud .settle{position:absolute;inset:0;display:none;justify-content:center;align-items:center;background:rgba(4,7,16,.66);pointer-events:auto;z-index:20}
      #hud .settle .box{background:#1b2230;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:26px 34px;text-align:center;min-width:min(320px,84vw);max-height:92dvh;overflow-y:auto;box-sizing:border-box;touch-action:pan-y}
      #hud .settle .title{font-size:22px;font-weight:600;margin-bottom:12px}
      #hud .settle .line{font-size:14px;margin:6px 0;opacity:.92}
      #hud .settle button{margin-top:16px;pointer-events:auto;background:linear-gradient(180deg,#2f81f7,#2567d8);border:none;border-radius:10px;color:#fff;padding:11px 26px;font-size:16px;cursor:pointer;min-height:46px}
      #hud .settle button:active{transform:scale(.97)}

      #hud .about{position:absolute;inset:0;display:none;justify-content:center;align-items:center;background:rgba(4,7,16,.68);pointer-events:auto;z-index:30}
      #hud .about .box{background:#1b2230;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:24px 32px;text-align:center;min-width:min(280px,84vw);max-height:92dvh;overflow-y:auto;box-sizing:border-box;touch-action:pan-y}
      #hud .about .title{font-size:20px;font-weight:600;margin-bottom:10px}
      #hud .about .line{font-size:13px;margin:5px 0;opacity:.9}
      #hud .about button{margin-top:14px;background:linear-gradient(180deg,#2f81f7,#2567d8);border:none;border-radius:10px;color:#fff;padding:10px 24px;font-size:15px;min-height:44px;cursor:pointer;touch-action:manipulation}

      /* 矮屏（手机横屏）压缩暂停/结算/关于面板，避免按钮溢出屏幕 */
      @media (max-height: 520px){
        #hud .pause .box{padding:12px 20px}
        #hud .pause .ptitle{font-size:17px;margin-bottom:2px}
        #hud .pause-hint{font-size:11px;margin-bottom:2px}
        #hud .pbtn{min-height:40px;margin-top:6px;font-size:14px}
        #hud .settle .box{padding:14px 20px}
        #hud .settle .title{font-size:18px;margin-bottom:6px}
        #hud .settle .line{font-size:12px;margin:3px 0}
        #hud .settle button{padding:8px 16px;min-height:40px;margin-top:10px;font-size:14px}
        #hud .about .box{padding:14px 20px}
        #hud .about .title{font-size:17px;margin-bottom:6px}
        #hud .about .line{font-size:12px;margin:3px 0}
        #hud .about button{padding:8px 18px;min-height:40px;font-size:14px;margin-top:8px}
      }

      #hud .pickup-fly{position:absolute;left:50%;bottom:150px;transform:translateX(-50%);font-size:16px;font-weight:700;color:#c9b6ff;text-shadow:0 2px 10px rgba(0,0,0,.8);pointer-events:none;animation:pickupFly .8s ease-out forwards;white-space:nowrap}
      @keyframes pickupFly{0%{opacity:0;transform:translate(-50%,18px) scale(.8)}20%{opacity:1;transform:translate(-50%,0) scale(1.05)}100%{opacity:0;transform:translate(-50%,-80px) scale(1)}}

      /* 统一运行 HUD：保留航段与得分、两个同款操作入口和暂停。 */
      #hud .top{top:calc(14px + var(--sa-top,0px));left:calc(14px + var(--sa-left,0px));right:auto;justify-content:flex-start;gap:7px;flex-wrap:nowrap;padding:0}
      #hud .top .pill{padding:7px 11px;border-radius:10px;background:rgba(5,12,25,.56);border-color:rgba(185,220,255,.14);backdrop-filter:blur(8px);font-size:12px}
      #hud .top #tier{display:block;max-width:min(30vw,220px);overflow:hidden;text-overflow:ellipsis}
      #hud .top-actions{top:calc(12px + var(--sa-top,0px));right:calc(14px + var(--sa-right,0px))}
      #hud .top-actions #sound-btn,#hud .top-actions #about-btn{display:none!important}
      #hud .iconbtn#pause-btn,#hud.touch .iconbtn#pause-btn{width:42px;height:42px;min-width:42px;border-radius:13px;padding:0;background:rgba(5,12,25,.58);border:1px solid rgba(185,220,255,.24);backdrop-filter:blur(8px);font-size:0}
      #hud .iconbtn#pause-btn::before{content:'Ⅱ';font-size:20px;color:#e7f3ff}
      #hud .skills{right:calc(16px + var(--sa-right,0px));bottom:calc(18px + var(--sa-bottom,0px));display:flex;gap:8px;pointer-events:auto}
      #hud .skill{width:76px;min-width:76px;min-height:62px;padding:7px 8px;text-align:center;border-radius:15px;background:rgba(5,12,25,.66);border-color:rgba(185,220,255,.2);backdrop-filter:blur(8px);color:#eef5ff;cursor:pointer;pointer-events:auto}
      #hud .sk-head{justify-content:center;font-size:12px}
      #hud .sk-key{display:block;margin-top:3px;padding:0;background:none;color:#91a9c4;font-size:10px}
      #hud .sk-val{font-size:17px;line-height:1.15;margin-top:2px}
      #hud .skill.ready{border-color:rgba(110,233,255,.36);box-shadow:none}
      #hud.touch .skills{right:calc(12px + var(--sa-right,0px));bottom:calc(14px + var(--sa-bottom,0px));gap:6px}
      #hud.touch .skill{width:68px;min-width:68px;min-height:58px;border-radius:14px}
      #hud.touch .sk-head{font-size:11px}
      #hud.touch .sk-key{font-size:9px}
      #hud .joystick{left:calc(22px + var(--sa-left,0px));bottom:calc(22px + var(--sa-bottom,0px));width:108px;height:108px;border:1px solid rgba(170,215,255,.2);background:rgba(8,18,35,.16)}
      #hud .joystick .stick{width:44px;height:44px;background:rgba(115,185,235,.35);border:1px solid rgba(220,240,255,.4);box-shadow:none}
      #hud .bottom{left:50%;right:auto;transform:translateX(-50%);bottom:calc(16px + var(--sa-bottom,0px));width:min(310px,34vw);gap:4px}
      #hud .ebar{width:100%;height:7px;border-color:rgba(255,255,255,.14);background:rgba(3,8,18,.42)}
      #hud .elabel{font-size:10px;color:rgba(230,240,255,.76)}
      #hud.touch .bottom{bottom:calc(13px + var(--sa-bottom,0px));width:min(220px,28vw)}
      #hud.touch .ebar{width:100%;height:6px}
      #hud .tutorial{top:calc(68px + var(--sa-top,0px));padding:8px 13px;border-radius:10px;background:rgba(5,12,25,.78);border-color:rgba(155,220,255,.28);box-shadow:0 8px 26px rgba(0,0,0,.18);backdrop-filter:blur(8px);font-size:13px}
      #hud.touch .tutorial{top:calc(62px + var(--sa-top,0px));font-size:12px}
      #hud .pause{background:rgba(3,7,15,.52);backdrop-filter:blur(5px)}
      #hud .pause .box{width:min(350px,88vw);padding:22px 24px;border-radius:18px;background:linear-gradient(160deg,rgba(17,29,50,.97),rgba(8,14,27,.98));border-color:rgba(170,215,255,.2);box-shadow:0 24px 90px rgba(0,0,0,.4)}
      #hud .pause .ptitle{margin-bottom:4px;font-size:19px;letter-spacing:.02em}
      #hud .pause-hint{margin-bottom:12px;color:#a8bad0}
      #hud .pbtn{min-height:44px;margin-top:7px;border-color:rgba(150,200,245,.15);background:rgba(255,255,255,.045);font-size:14px}
      #hud .pbtn.primary{background:rgba(69,155,224,.2);border-color:rgba(110,205,255,.38)}
      #hud .pause-audio{display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding:10px 12px;border-top:1px solid rgba(180,210,245,.12);color:#aebfd3;font-size:12px}
      #hud .pause-audio button{min-width:78px;min-height:34px;border:1px solid rgba(150,200,245,.2);border-radius:9px;background:rgba(255,255,255,.05);color:#e8f2ff;font:inherit;cursor:pointer}
      @media(max-width:700px){#hud .top{top:calc(10px + var(--sa-top,0px));left:calc(10px + var(--sa-left,0px))}#hud .top .pill{font-size:10px;padding:6px 8px}#hud .top #level-name{max-width:34vw;overflow:hidden;text-overflow:ellipsis}#hud .top #tier{max-width:23vw}#hud .top-actions{top:calc(9px + var(--sa-top,0px));right:calc(10px + var(--sa-right,0px))}}
    `;
    document.head.appendChild(style);

    this.root = document.createElement("div");
    this.root.id = "hud";
    this.root.innerHTML = `
      <div class="top">
        <div class="pill" id="level-name">序章 · 启航</div>
        <div class="pill" id="score">星尘 0</div>
        <div class="pill" id="tier">目标 ${CONFIG.tiers.join(" / ")}</div>
      </div>
      <div class="top-actions">
        <button type="button" class="iconbtn" id="sound-btn" aria-label="声音开关" title="静音 (M)">声</button>
        <button type="button" class="iconbtn pc-only" id="about-btn">关于</button>
        <button type="button" class="iconbtn" id="pause-btn" aria-label="暂停" title="暂停 (Esc)">暂停</button>
      </div>
      <div class="bossbar" id="bossbar">
        <div class="bname" id="boss-name">雾噬巢心</div>
        <div class="btrack" id="boss-pips"></div>
        <div class="bwarn" id="boss-warn">危险 · 离开红色警示区</div>
      </div>
      <div class="buffs" id="buffs"></div>
      <div class="toast" id="toast"></div>
      <div class="tutorial" id="tutorial" role="status" aria-live="polite"><b id="tut-step">教学 1/8</b><span id="tut-text"></span></div>
      <div class="bottom">
        <div class="ebar"><div class="efill" id="efill"></div></div>
        <div class="elabel" id="elabel">星能 50%</div>
      </div>
      <div class="skills">
        <button type="button" class="skill" id="sk-sweep" aria-label="环扫光波">
          <div class="sk-head"><span>环扫光波</span><span class="sk-key">左键</span></div>
          <div class="sk-val" id="sk-sweep-val">3/3</div>
        </button>
        <button type="button" class="skill" id="sk-dash" aria-label="光刃突进">
          <div class="sk-head"><span>光刃突进</span><span class="sk-key">右键</span></div>
          <div class="sk-val" id="sk-dash-val">就绪</div>
        </button>
      </div>
      <div class="joystick touch-only" id="joystick"><div class="stick" id="stick"></div></div>
      <div class="pause" id="pause">
        <div class="box">
          <div class="ptitle">已暂停</div>
          <div class="pause-hint pc-only">WASD 移动 · 左键环扫光波 · 右键光刃突进</div>
          <div class="pause-hint touch-only">左侧移动 · 右侧环扫光波与光刃突进</div>
          <button class="pbtn primary" id="resume-btn">继续游戏</button>
          <button class="pbtn" id="pause-restart">重新开始</button>
          <button class="pbtn" id="pause-levels">关卡选择</button>
          <button class="pbtn" id="pause-menu">返回主菜单</button>
          <div class="pause-audio"><span>游戏音效</span><button type="button" id="pause-sound">开启</button></div>
        </div>
      </div>
      <div class="settle" id="settle">
        <div class="box">
          <div class="title">航段完成</div>
          <div class="line" id="settle-text"></div>
          <div class="btns">
            <button id="restart"><span id="restart-label">再次起航</span></button>
            <button id="next-level" class="next" style="display:none">下一关</button>
            <button id="settle-menu" style="background:rgba(30,46,72,.92)">返回主菜单</button>
          </div>
        </div>
      </div>
      <div class="levels" id="levels">
        <div class="box">
          <div class="ptitle">关卡选择</div>
          <div class="list" id="levels-list"></div>
          <button class="pbtn primary" id="levels-close">返回</button>
        </div>
      </div>
      <div class="about" id="about">
        <div class="box">
          <div class="title">晶蚀航线</div>
          <div class="line">版本 0.1.0</div>
          <div class="line">开发者 / 版权：Dylan Ling</div>
          <div class="line">© 2026 Dylan Ling</div>
          <div class="line">引擎：Three.js + Electron + Capacitor</div>
          <button id="about-close">关闭</button>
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
    this.settleText = this.q("#settle-text");
    this.restartLabel = this.q("#restart-label");
    this.pauseEl = this.q("#pause");
    this.aboutEl = this.q("#about");
    this.soundBtn = this.q("#sound-btn");
    this.levelNameEl = this.q("#level-name");
    this.tutorialEl = this.q("#tutorial");
    this.tutStepEl = this.q("#tut-step");
    this.tutTextEl = this.q("#tut-text");
    this.settleNextBtn = this.q("#next-level");
    this.bossBarEl = this.q("#bossbar");
    this.bossPipsEl = this.q("#boss-pips");
    this.bossWarnEl = this.q("#boss-warn");
    this.levelsEl = this.q("#levels");
    this.levelsListEl = this.q("#levels-list");
    this.sweepCard = this.q("#sk-sweep");
    this.dashCard = this.q("#sk-dash");
    this.sweepVal = this.q("#sk-sweep-val");
    this.dashVal = this.q("#sk-dash-val");
    this.mSweepBtn = this.sweepCard;
    this.mDashBtn = this.dashCard;
    this.mSweepVal = this.sweepVal;
    this.mDashVal = this.dashVal;

    this.q("#restart").addEventListener("click", () => this.onRestart?.());
    this.q("#resume-btn").addEventListener("click", () => this.onResume?.());
    this.q("#pause-restart").addEventListener("click", () => this.onRestart?.());
    this.q("#about-btn").addEventListener("click", () => {
      this.aboutEl.style.display = this.aboutEl.style.display === "flex" ? "none" : "flex";
    });
    this.q("#about-close").addEventListener("click", () => {
      this.aboutEl.style.display = "none";
    });
    this.soundBtn.addEventListener("click", () => this.onSoundToggle?.());
    this.q("#pause-sound").addEventListener("click", () => this.onSoundToggle?.());
    this.q("#pause-btn").addEventListener("click", () => this.onTouchPause?.());
    this.sweepCard.addEventListener("click", () => this.onTouchSweep?.());
    this.dashCard.addEventListener("click", () => this.onTouchDash?.());
    this.settleNextBtn.addEventListener("click", () => this.onNextLevel?.());
    this.q("#pause-levels").addEventListener("click", () => this.openLevels());
    this.q("#pause-menu").addEventListener("click", () => this.onExitToMenu?.());
    this.q("#settle-menu").addEventListener("click", () => this.onExitToMenu?.());
    this.q("#levels-close").addEventListener("click", () => this.hideLevels());
    // 暂停层：点击遮罩空白处（触屏/鼠标皆可）等同「继续游戏」
    this.pauseEl.addEventListener("click", (e) => {
      if (e.target === this.pauseEl) this.onResume?.();
    });
    // 关卡选择层：点击遮罩空白处返回暂停面板
    this.levelsEl.addEventListener("click", (e) => {
      if (e.target === this.levelsEl) this.hideLevels();
    });
    // 关于层：点击遮罩空白处关闭
    this.aboutEl.addEventListener("click", (e) => {
      if (e.target === this.aboutEl) this.aboutEl.style.display = "none";
    });

    this.joyEl = this.q("#joystick");
    this.stickEl = this.q("#stick");

    // 浮动虚拟摇杆：触屏在左半屏任意位置按下 → 摇杆圆心移到按下点并以此为基准；
    // 即使按在摇杆原位，也把圆心重置到按下位置；松开后回到原位。
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType === "mouse") return;
        if (this.mode !== "touch" || this.paused || this.settleShown || this.levelsEl.style.display === "flex") return;
        if (this.joyActive !== null) return;
        if (e.clientX > window.innerWidth / 2) return;
        const target = e.target as HTMLElement | null;
        if (target && target.closest("button,.iconbtn,.mskill,.pbtn,.about,.settle,.pause,.levels")) return;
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
        const max = (this.joyEl.offsetWidth || 140) / 2;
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
    this.restartLabel.textContent = this.mode === "touch" ? "再次起航" : "再次起航 (R)";
    this.q("#sk-sweep .sk-key").textContent = this.mode === "touch" ? "触按" : "左键";
    this.q("#sk-dash .sk-key").textContent = this.mode === "touch" ? "触按" : "右键";
    if (this.mode === "pc") this.resetJoystick();
  }

  /** 显示 / 隐藏整套玩法 HUD（主菜单、启动页、剧情界面时隐藏） */
  setVisible(visible: boolean): void {
    this.root.style.display = visible ? "block" : "none";
    if (!visible) {
      this.levelsEl.style.display = "none";
      this.aboutEl.style.display = "none";
      this.pauseEl.style.display = "none";
      this.settleEl.style.display = "none";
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

  setLevelInfos(list: { name: string; size?: string; locked: boolean; best: number }[]): void {
    this.levelInfos = list;
    this.renderLevels();
  }

  private renderLevels(): void {
    this.levelsListEl.innerHTML = this.levelInfos
      .map((lv, i) => {
        const cls = lv.locked ? "lvl-item locked" : "lvl-item";
        const right = lv.locked ? "未解锁" : lv.best > 0 ? `最高 ${lv.best}` : "未通关";
        const size = lv.size ? `<em class="lvl-size">${lv.size}</em>` : "";
        return `<button class="${cls}" data-idx="${i}" ${lv.locked ? "disabled" : ""}><span class="lvl-name">${lv.name}${size}</span><span class="lvl-best">${right}</span></button>`;
      })
      .join("");
    this.levelsListEl.querySelectorAll<HTMLButtonElement>(".lvl-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.idx);
        if (Number.isNaN(idx) || this.levelInfos[idx]?.locked) return;
        this.hideLevels();
        this.onSelectLevel?.(idx);
      });
    });
  }

  openLevels(): void {
    this.renderLevels();
    this.levelsEl.style.display = "flex";
  }

  hideLevels(): void {
    this.levelsEl.style.display = "none";
  }

  setSoundMuted(muted: boolean): void {
    this.soundBtn.textContent = muted ? "静" : "声";
    this.soundBtn.classList.toggle("muted", muted);
    const pauseSound = this.q("#pause-sound");
    pauseSound.textContent = muted ? "已静音" : "开启";
    pauseSound.setAttribute("aria-pressed", String(muted));
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pauseEl.style.display = paused ? "flex" : "none";
    if (!paused) this.aboutEl.style.display = "none";
    if (paused) this.resetJoystick();
  }

  /** 摇杆复位：圆心回到基础位置（left 44px / bottom 38px），方向归零 */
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
        this.pulse(this.mSweepBtn);
        this.pulse(this.sweepCard);
        break;
      case "sweep-denied":
        this.deny(this.mSweepBtn);
        this.deny(this.sweepCard);
        break;
      case "dash-start":
        this.pulse(this.mDashBtn);
        this.pulse(this.dashCard);
        break;
      case "dash-denied":
        this.deny(this.mDashBtn);
        this.deny(this.dashCard);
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
          this.scoreEl.classList.remove("bump");
          void this.scoreEl.offsetWidth;
          this.scoreEl.classList.add("bump");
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

  update(game: Game): void {
    this.scoreEl.textContent = `星尘 ${game.score}`;
    const pct = Math.round((game.energy.current / game.energy.max) * 100);
    this.energyFill.style.width = pct + "%";
    const ov = game.energy.overloadRemaining > 0;
    this.energyFill.style.background = ov ? "linear-gradient(90deg,#6ee9ff,#ff8be0,#ffe27a)" : "#f5c542";
    this.energyText.textContent = ov
      ? `星潮共鸣 ${game.energy.overloadRemaining.toFixed(1)}s · 技能无冷却`
      : `星能 ${pct}%`;
    this.root.classList.toggle("resonance", ov);
    this.root.classList.toggle("low", !ov && pct < 20);

    const reached = game.phase === "playing" ? this.tierCount(game) : 0;
    const nextTier = game.tiers[reached];
    this.tierEl.textContent = nextTier === undefined
      ? `全档达成 · 净化 Lv.${game.player.purifyLevel}`
      : `下一档 ${nextTier} · 净化 Lv.${game.player.purifyLevel}`;

    const p = game.player;
    const maxCharges = game.sweepMaxCharges();
    const sweepTxt = ov ? "无冷却" : `${p.sweepCharges}/${maxCharges}`;
    const dashCd = p.dashCooldown;
    const dashTxt = ov ? "无冷却" : dashCd > 0 ? `${dashCd.toFixed(1)}s` : "就绪";

    this.sweepVal.textContent = sweepTxt;
    this.dashVal.textContent = dashTxt;
    this.mSweepVal.textContent = sweepTxt;
    this.mDashVal.textContent = dashTxt;

    // PC 三态
    this.sweepCard.classList.toggle("over", ov);
    this.sweepCard.classList.toggle("ready", !ov && p.sweepCharges > 0);
    this.sweepCard.classList.toggle("cooling", !ov && p.sweepCharges <= 0);
    this.dashCard.classList.toggle("over", ov);
    this.dashCard.classList.toggle("ready", !ov && dashCd <= 0);
    this.dashCard.classList.toggle("cooling", !ov && dashCd > 0);

    // 触控按钮状态与环形冷却/充能遮罩
    this.mSweepBtn.classList.toggle("over", ov);
    this.mSweepBtn.classList.toggle("empty", !ov && p.sweepCharges <= 0);
    this.mDashBtn.classList.toggle("over", ov);
    this.mDashBtn.classList.toggle("cooling", !ov && dashCd > 0);
    let sweepP = 0;
    if (!ov && p.sweepCharges < maxCharges) {
      const total = game.sweepRechargeSec();
      sweepP = total > 0 ? Math.max(0, Math.min(1, 1 - p.sweepRecharge / total)) * 100 : 0;
    }
    const dashTotal = game.dashCooldownSec();
    const dashP = !ov && dashCd > 0 && dashTotal > 0 ? Math.min(1, dashCd / dashTotal) * 100 : 0;
    this.mSweepBtn.style.setProperty("--p", sweepP.toFixed(0));
    this.mDashBtn.style.setProperty("--p", dashP.toFixed(0));

    // 净化增幅列表
    const ids = Object.keys(game.buffs) as BuffId[];
    const active = ids.filter((id) => game.buffs[id] > 0);
    this.buffsEl.style.display = active.length > 0 ? "flex" : "none";
    this.buffsEl.innerHTML = active
      .map((id) => `<span>${CONFIG.buff.defs[id].name} Lv.${game.buffs[id]}</span>`)
      .join("");

    // 章末首领血条与预警横幅
    const boss = game.boss;
    if (boss && boss.phase !== "defeated") {
      this.bossBarEl.style.display = "flex";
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

  showSettle(
    r: GameResult,
    opts: { levelName?: string; totalTiers?: number; hasNext?: boolean } = {},
  ): void {
    if (this.settleShown) return;
    this.settleShown = true;
    this.resetJoystick();
    const total = opts.totalTiers ?? CONFIG.tiers.length;
    const prefix = opts.levelName ? `${opts.levelName} · ` : "";
    const why = r.reason === "cleared" ? "航道净化完成" : "星能耗尽 · 航行中断";
    this.settleText.textContent =
      `${why} · ${prefix}得分 ${r.score} · 达标 ${r.tiersReached}/${total} 档 · 用时 ${r.timeSec.toFixed(0)} 秒`;
    this.settleNextBtn.style.display = opts.hasNext ? "inline-flex" : "none";
    this.settleEl.style.display = "flex";
  }

  hideSettle(): void {
    this.settleShown = false;
    this.settleEl.style.display = "none";
    this.resetJoystick();
  }
}



import { Game } from "./core/game";
import { Keyboard } from "./input/keyboard";
import { Renderer } from "./render/renderer";
import { Hud } from "./ui/hud";
import { Screens } from "./ui/screens";
import type { LevelListItem, MenuInfo } from "./ui/screens";
import { Sfx } from "./audio/sfx";
import { CONFIG } from "./core/config";
import { LEVELS, levelSize } from "./core/levels";
import type { LevelDef } from "./core/levels";
import { loadProgress, saveProgress } from "./core/progress";
import type { Progress } from "./core/progress";
import { STORIES } from "./core/story";
import { loadSettings, saveSettings } from "./core/settings";
import type { Settings } from "./core/settings";
import type { FxEvent } from "./core/types";

/** 手机浏览器（非 APK）首次触控时进入全屏并尝试锁横屏；APK 内由 MainActivity 原生沉浸式处理 */
function setupMobileFullscreen(): void {
  const ua = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const native = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
  if (!ua || native) return;
  const go = (): void => {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
    const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (orient && typeof orient.lock === "function") {
      orient.lock("landscape").catch(() => {});
    }
  };
  window.addEventListener("pointerdown", go, { once: true });
}

type AppState = "launch" | "menu" | "playing";

function maxTier(lv: LevelDef): number {
  const tiers = lv.tiers ?? CONFIG.tiers;
  return Math.max(...tiers);
}

/** 关卡简称（去掉「雾蚀航道 · 」前缀） */
function shortLevelName(lv: LevelDef): string {
  const parts = lv.name.split("·");
  return parts.length > 1 ? parts.slice(1).join("·").trim() : lv.name;
}

/** 星系名：序章 / 第 N 星系 */
function galaxyNameFor(lv: LevelDef): string {
  return lv.chapter === 0 ? "序章" : `第 ${lv.chapter} 星系`;
}

async function boot(): Promise<void> {
  const root = document.getElementById("app");
  if (!root) throw new Error("未找到 #app 挂载点");

  setupMobileFullscreen();

  const settings: Settings = loadSettings();
  const renderer = new Renderer();
  await renderer.init(root);
  const hud = new Hud(document.body);
  const screens = new Screens(document.body, settings);
  const sfx = new Sfx();

  // 首发切片：先按 chapter <= 1 过滤为 7 关（序章 + 1-1~1-6）；郑上线 LAUNCH_LEVELS 后切换为读该导出
  const levels = LEVELS.filter((lv) => lv.chapter <= 1);
  let progress: Progress = loadProgress();
  let appState: AppState = "launch";
  let levelIndex = Math.max(0, Math.min(progress.unlocked, levels.length - 1));
  let level: LevelDef = levels[levelIndex];
  let game = new Game(Math.random, level);
  let paused = false;
  let settledHandled = false;
  let lastPurifyLevel: number = game.player.purifyLevel;

  // 教学状态（仅带 tutorial 的关卡）
  let tutStep = 0;
  let tutDone = true;
  let tutStart = { x: game.player.x, y: game.player.y };
  /** 本局是否已触发过星潮共鸣（教学第 7 步用状态判断，避免共鸣先于该步触发导致卡步） */
  let resonanceSeen = false;

  // ---------- 设置 ----------
  let lastVolume = settings.volume > 0 ? settings.volume : 0.8;
  function applySettings(): void {
    sfx.applySettings(settings.volume, settings.volume <= 0);
    hud.setVolume(settings.volume);
    renderer.setUserSettings(settings.quality);
  }
  applySettings();

  /** M 键快捷静音：音量降到 0 / 恢复到上次音量（界面里以音量滑块为准，不再有独立静音开关） */
  function toggleMute(): void {
    if (settings.volume > 0) {
      lastVolume = settings.volume;
      settings.volume = 0;
    } else {
      settings.volume = lastVolume;
    }
    saveSettings(settings);
    applySettings();
    screens.updateSettings(settings);
  }

  // ---------- 菜单 / 关卡信息 ----------
  function buildMenuInfo(): MenuInfo {
    const list: LevelListItem[] = levels.map((lv, i) => {
      const sz = levelSize(lv);
      const best = progress.best[lv.id] ?? 0;
      return {
        name: lv.name,
        size: `${sz.cols}×${sz.rows}`,
        locked: i > progress.unlocked,
        best,
        cleared: best >= maxTier(lv),
      };
    });
    const clearedCount = list.filter((l) => l.cleared).length;
    const bestTotal = levels.reduce((s, lv) => s + (progress.best[lv.id] ?? 0), 0);
    const idx = Math.min(progress.unlocked, levels.length - 1);
    const hasSave =
      progress.unlocked > 0 ||
      clearedCount > 0 ||
      Object.keys(progress.best).length > 0 ||
      Object.values(progress.storySeen).some(Boolean);
    return {
      levels: list,
      clearedCount,
      totalLevels: levels.length,
      bestTotal,
      hasSave,
      resumeName: levels[idx].name,
    };
  }

  /** 按当前设备模式（PC 键鼠 / 触控）选取教学步骤文案 */
  function tutorialText(step: { text: string; touchText?: string }): string {
    return hud.isTouch && step.touchText ? step.touchText : step.text;
  }

  function refreshTutorialText(): void {
    const steps = level.tutorial;
    if (!steps || tutDone || tutStep >= steps.length) return;
    hud.setTutorial(tutStep, steps.length, tutorialText(steps[tutStep]));
  }

  // ---------- 教学 ----------
  function setupTutorial(): void {
    const steps = level.tutorial;
    if (steps && steps.length > 0) {
      tutStep = 0;
      tutDone = false;
      tutStart = { x: game.player.x, y: game.player.y };
      hud.setTutorial(0, steps.length, tutorialText(steps[0]));
    } else {
      tutStep = 0;
      tutDone = true;
      hud.setTutorial(null, 0, "");
    }
  }

  function advanceTutorial(events: FxEvent[]): void {
    const steps = level.tutorial;
    if (!steps || tutDone) return;
    if (events.some((e) => e.type === "resonance-start")) resonanceSeen = true;
    while (tutStep < steps.length) {
      const id = steps[tutStep].id;
      let done = false;
      if (id === "move") {
        done = Math.hypot(game.player.x - tutStart.x, game.player.y - tutStart.y) > 28;
      } else if (id === "crush") {
        done = events.some((e) => e.type === "block-destroyed");
      } else if (id === "sweep") {
        done = events.some((e) => e.type === "sweep");
      } else if (id === "dash") {
        done = events.some((e) => e.type === "dash-start");
      } else if (id === "boost") {
        done = events.some((e) => e.type === "boost-picked");
      } else if (id === "star") {
        done = events.some((e) => e.type === "star-core");
      } else if (id === "resonance") {
        done = resonanceSeen || game.energy.overloadRemaining > 0;
      } else if (id === "settle") {
        done = game.phase === "settled";
      }
      if (!done) break;
      tutStep++;
      if (tutStep >= steps.length) {
        tutDone = true;
        hud.setTutorial(null, 0, "");
        break;
      }
      hud.setTutorial(tutStep, steps.length, tutorialText(steps[tutStep]));
    }
  }

  // ---------- 关卡启动与状态切换 ----------
  function startLevel(index: number): void {
    levelIndex = index;
    level = levels[index];
    game = new Game(Math.random, level);
    paused = false;
    settledHandled = false;
    hud.setPaused(false);
    hud.hideSettle();
    hud.setLevelName(level.name);
    renderer.reset(level);
    resonanceSeen = false;
    lastPurifyLevel = game.player.purifyLevel;
    setupTutorial();
  }

  /** 进入某关前应播的剧情（已看过则返回 null）；首发切片只触发 2 张：序章开场 + 1-6 章末收尾 */
  function storyForEnter(index: number): string | null {
    if (index === 0 && STORIES.prologue && !progress.storySeen.prologue) return "prologue";
    const currentLevel = levels[index];
    // 各星系开篇（chapterN-start）的数据已备好，首发切片（仅第 1 星系）不触发，留待第 2 星系开放
    if (currentLevel.index === 1 && currentLevel.chapter > 1) {
      const key = `chapter${currentLevel.chapter}-start`;
      if (STORIES[key] && !progress.storySeen[key]) return key;
    }
    return null;
  }

  function markStorySeen(id: string): void {
    progress.storySeen[id] = true;
    saveProgress(progress);
    screens.updateMenuInfo(buildMenuInfo());
  }

  /** 真正开始游玩：隐藏菜单/剧情，显示 HUD，切回跟随镜头 */
  function beginPlaying(index: number): void {
    screens.hideAll();
    startLevel(index);
    appState = "playing";
    paused = false;
    hud.setVisible(true);
    hud.setPaused(false);
    renderer.setMenuMode(false);
  }

  /** 从主菜单进入某一关（按需先播剧情） */
  function enterFromMenu(index: number): void {
    const sid = storyForEnter(index);
    if (sid) {
      screens.showStory(sid, () => {
        markStorySeen(sid);
        beginPlaying(index);
      });
    } else {
      beginPlaying(index);
    }
  }

  /** 玩法内切换关卡（下一关 / 关卡选择） */
  function continueToLevel(index: number): void {
    hud.hideSettle();
    const sid = storyForEnter(index);
    const go = (): void => {
      startLevel(index);
    };
    if (sid) {
      screens.showStory(sid, () => {
        markStorySeen(sid);
        go();
      });
    } else {
      go();
    }
  }

  function exitToMenu(): void {
    paused = false;
    settledHandled = false;
    hud.setPaused(false);
    hud.hideSettle();
    hud.setVisible(false);
    renderer.setMenuMode(true);
    appState = "menu";
    screens.showMenu(buildMenuInfo());
  }

  function setPaused(v: boolean): void {
    // 仅游玩中允许暂停；结算后不再弹暂停
    if (appState !== "playing" || game.phase === "settled") return;
    paused = v;
    hud.setPaused(paused);
  }
  function resume(): void {
    if (!paused) return;
    paused = false;
    hud.setPaused(false);
  }

  // ---------- Screens 回调 ----------
  screens.onStart = () => {
    if (appState === "menu") enterFromMenu(0);
  };
  screens.onSelectLevel = (idx) => {
    if (appState === "menu" && idx >= 0 && idx < levels.length && idx <= progress.unlocked) enterFromMenu(idx);
  };
  screens.onSettingsChanged = (s) => {
    settings.volume = s.volume;
    settings.quality = s.quality;
    if (settings.volume > 0) lastVolume = settings.volume;
    saveSettings(settings);
    applySettings();
  };
  screens.onUiClick = () => sfx.click();

  // ---------- HUD 回调 ----------
  hud.onRestart = () => {
    if (appState === "playing" && !screens.storyOpen) startLevel(levelIndex);
  };
  hud.onResume = () => resume();
  hud.onNextLevel = () => {
    if (appState !== "playing") return;
    const nextIdx = levelIndex + 1;
    if (nextIdx < levels.length) {
      paused = false;
      hud.setPaused(false);
      continueToLevel(nextIdx);
    }
  };
  hud.onExitToMenu = () => exitToMenu();
  hud.onVolumeChange = (v) => {
    settings.volume = v;
    if (v > 0) lastVolume = v;
    saveSettings(settings);
    applySettings();
    screens.updateSettings(settings);
  };
  hud.onTouchSweep = () => {
    if (canControl()) game.trySweep();
  };
  hud.onTouchDash = () => {
    if (canControl()) game.tryDash();
  };
  hud.onTouchPause = () => {
    if (appState === "playing") {
      if (screens.storyOpen) screens.handleEscape();
      else setPaused(!paused);
    }
  };

  function canControl(): boolean {
    return appState === "playing" && !paused && !screens.storyOpen;
  }

  // 按设备模式开关画布鼠标技能：PC 模式左键环扫光波/右键光刃突进，触控模式交给屏幕按钮
  const kb = new Keyboard();
  kb.mouseEnabled = !hud.isTouch;
  hud.onModeChange = (mode) => {
    kb.mouseEnabled = mode === "pc";
    refreshTutorialText();
  };
  kb.onSweep = () => {
    if (canControl()) game.trySweep();
  };
  kb.onDash = () => {
    if (canControl()) game.tryDash();
  };
  kb.onPause = () => {
    if (appState === "playing") {
      if (screens.storyOpen) screens.handleEscape();
      else setPaused(!paused);
    } else {
      screens.handleEscape();
    }
  };
  kb.onRestart = () => {
    if (appState === "playing" && !screens.storyOpen) startLevel(levelIndex);
  };
  kb.attach();

  // 仅开发服务器（import.meta.env.DEV）暴露只读诊断，用于自动化回归；生产构建中不启用
  const devEnv = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
  if (devEnv?.DEV) {
    (window as unknown as { __crDev?: unknown }).__crDev = {
      state: () => ({
        x: Math.round(game.player.x * 100) / 100,
        y: Math.round(game.player.y * 100) / 100,
        moveX: kb.moveX,
        moveY: kb.moveY,
        phase: game.phase,
        score: game.score,
        tutStep,
        tutDone,
        breakables: game.breakableRemaining(),
        appState,
        paused,
      }),
    };
  }

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    if (e.key === "m" || e.key === "M") toggleMute();
  });

  // ---------- 结算 ----------
  function handleSettle(): void {
    if (game.phase !== "settled" || !game.result || settledHandled) return;
    settledHandled = true;
    if (!tutDone) {
      tutDone = true;
      hud.setTutorial(null, 0, "");
    }
    const res = game.result;
    const cleared = res.reason === "cleared";
    const prevBest = progress.best[level.id] ?? 0;
    const newBest = res.score > prevBest && res.score > 0;
    progress.best[level.id] = Math.max(prevBest, res.score);
    const nextIdx = levelIndex + 1;
    const hasNext = nextIdx < levels.length;
    // 仅清场通关解锁下一关；星能耗尽=失败，不解锁
    if (cleared && hasNext && progress.unlocked < nextIdx) progress.unlocked = nextIdx;
    saveProgress(progress);
    screens.updateMenuInfo(buildMenuInfo());
    const show = (): void => {
      // 结算音与结算面板同步：通关=上行和弦，失败=下行低音
      sfx.settle(cleared);
      // 下一关按钮仅在清场通关且确有下一关时出现
      hud.showSettle(res, {
        levelName: shortLevelName(level),
        galaxyName: galaxyNameFor(level),
        totalTiers: game.tiers.length,
        hasNext: cleared && hasNext,
        newBest,
      });
    };
    // 章节 Boss 关首次清场通关：先播收尾剧情，再展示结算面板；星能耗尽不播
    const chapterEndStory = `chapter${level.chapter}-end`;
    if (cleared && level.bossSlot && STORIES[chapterEndStory] && !progress.storySeen[chapterEndStory]) {
      screens.showStory(chapterEndStory, () => {
        markStorySeen(chapterEndStory);
        show();
      });
    } else {
      show();
    }
  }

  // ---------- 启动流程 ----------
  setupTutorial();
  renderer.reset(level);
  renderer.setMenuMode(true);
  hud.setVisible(false);
  appState = "launch";
  screens.showLaunch(() => {
    if (appState !== "launch") return;
    appState = "menu";
    screens.showMenu(buildMenuInfo());
  });

  let last = performance.now();
  function frame(now: number): void {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const active = appState === "playing" && !paused && !screens.storyOpen;
    if (active) {
      const moveX = kb.moveX !== 0 ? kb.moveX : hud.joyX;
      const moveY = kb.moveY !== 0 ? kb.moveY : hud.joyY;
      game.tick(dt, { moveX, moveY });
      // 净化等级提升提示音（视觉由 HUD 净化等级/破碎提速体现）
      if (game.player.purifyLevel > lastPurifyLevel) {
        lastPurifyLevel = game.player.purifyLevel;
        sfx.purifyUp();
      }
      // 星能低于 20% 的低电量提醒（节流，避免连续响）
      const energyRatio = game.energy.max > 0 ? game.energy.current / game.energy.max : 0;
      if (game.phase === "playing" && energyRatio > 0 && energyRatio < 0.2) sfx.lowEnergy();
    }
    if (appState === "playing") {
      const events = game.consumeEvents();
      for (const ev of events) {
        renderer.handleEvent(ev, game);
        hud.handleEvent(ev);
        const combo =
          ev.type === "block-destroyed" && (ev.kind === "dazzle" || ev.kind === "starCore")
            ? renderer.comboCount
            : 1;
        sfx.handleEvent(ev, combo);
      }
      if (active) advanceTutorial(events);
    } else {
      game.consumeEvents();
    }
    renderer.render(game, dt);
    if (appState === "playing") {
      hud.update(game);
      handleSettle();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  document.body.innerText = "启动失败：" + String(err);
});



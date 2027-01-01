/**
 * 键位：移动 WASD/方向键；左键=九宫格环扫光波（充能）；右键=光刃突进（冷却）；
 * 暂停=Esc，重开=R；M=静音。
 * 前方碰撞撞碎为自动（持续顶住方块即按硬度计时撞碎），无需按键。
 * 结算为自动触发（清空全部可打碎方块或星能归零），不提供手动/提前结算键。
 *
 * 输入健壮性：
 * - 移动键按物理键位（e.code）归并为 up/down/left/right 四个方向，
 *   不受大小写/输入法/键盘布局影响，也不依赖 e.key 字符串；
 * - 窗口失焦 / 标签页切到后台 / 页面隐藏时清空全部按键状态：
 *   切标签或 Alt+Tab 时提前松开的按键收不到 keyup，若不清空会一直“按住”，
 *   表现为反方向按不动（例如一直往下走到边界、上键失效）。
 */
type Dir = "up" | "down" | "left" | "right";

const KEY_DIR: Record<string, Dir> = {
  KeyW: "up",
  ArrowUp: "up",
  KeyS: "down",
  ArrowDown: "down",
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
};

function dirOf(e: KeyboardEvent): Dir | null {
  const byCode = KEY_DIR[e.code];
  if (byCode) return byCode;
  const k = e.key;
  if (k === "w" || k === "W" || k === "ArrowUp") return "up";
  if (k === "s" || k === "S" || k === "ArrowDown") return "down";
  if (k === "a" || k === "A" || k === "ArrowLeft") return "left";
  if (k === "d" || k === "D" || k === "ArrowRight") return "right";
  return null;
}

export class Keyboard {
  moveX = 0;
  moveY = 0;
  /** 触控设备上关闭 canvas 鼠标技能（改由触控按钮） */
  mouseEnabled = true;
  onSweep: () => void = () => {};
  onDash: () => void = () => {};
  onPause: () => void = () => {};
  onRestart: () => void = () => {};

  private down = new Set<Dir>();

  attach(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("pagehide", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  detach(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("pagehide", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.clear();
  }

  /** 清空所有按下状态（失焦/切标签/重开时调用），避免按键“粘住” */
  clear(): void {
    if (this.down.size === 0 && this.moveX === 0 && this.moveY === 0) return;
    this.down.clear();
    this.moveX = 0;
    this.moveY = 0;
  }

  private onBlur = (): void => {
    this.clear();
  };

  private onVisibility = (): void => {
    if (document.hidden) this.clear();
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.mouseEnabled) return;
    const target = e.target as HTMLElement | null;
    if (!target || target.tagName !== "CANVAS") return;
    if (e.button === 0) this.onSweep();
    else if (e.button === 2) this.onDash();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const k = e.key;
    if (k === "Escape") {
      this.onPause();
      return;
    }
    if (k === "r" || k === "R") {
      this.onRestart();
      return;
    }
    // 带 Ctrl/Alt/Meta 的组合键不当作移动（避免 Ctrl+S、Alt+Tab 等误触）
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = dirOf(e);
    if (!dir) return;
    this.down.add(dir);
    this.updateMove();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const dir = dirOf(e);
    if (!dir) return;
    this.down.delete(dir);
    this.updateMove();
  };

  private updateMove(): void {
    this.moveX = (this.down.has("right") ? 1 : 0) - (this.down.has("left") ? 1 : 0);
    this.moveY = (this.down.has("down") ? 1 : 0) - (this.down.has("up") ? 1 : 0);
  }
}



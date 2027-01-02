import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CONFIG } from "../core/config";
import type { Game } from "../core/game";
import type { LevelDef } from "../core/levels";
import { levelSize } from "../core/levels";
import type { BlockKind, BuffId, FxEvent } from "../core/types";
import { FxSystem } from "./fx";
import { detectQuality, profileFor, type QualityProfile } from "./quality";
import type { QualitySetting } from "../core/settings";

/** 普通浊晶颜色：越深硬度越高 */
const BLOCK_COLORS: Record<BlockKind, number> = {
  light: 0xffd166, // 浅黄
  medium: 0xc98a4b, // 棕
  heavy: 0x7a5236, // 深褐
  dazzle: 0xffffff, // 虹彩晶（用虹彩渐变贴图）
  starCore: 0xffe066, // 星谜核
  stubborn: 0x6b7785, // 固核浊晶（用灰岩星纹贴图）
};

const BURST_COLORS: Record<BlockKind, number> = {
  light: 0xffd166,
  medium: 0xc98a4b,
  heavy: 0x7a5236,
  dazzle: 0xff9df0,
  starCore: 0xffe066,
  stubborn: 0x6b7785,
};

const BUFF_COLORS: Record<BuffId, number> = {
  drill: 0xffd75e,
  gearbox: 0xff8a4c,
  widen: 0x7dffb0,
  spinSpeed: 0x6bd5ff,
  torque: 0xff6bd6,
};

interface BlockEntry {
  mesh: THREE.Mesh;
  kind: BlockKind;
  /** 新生弹入动画起始时间（0 表示已结束） */
  bornAt: number;
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export class Renderer {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera!: THREE.PerspectiveCamera;
  private blocks = new Map<string, BlockEntry>();
  private boostMeshes = new Map<string, { group: THREE.Group; baseY: number }>();
  private ship!: THREE.Group;
  private fx!: FxSystem;
  private quality!: QualityProfile;
  private crackLight!: THREE.Texture;
  private crackHeavy!: THREE.Texture;
  private dazzleTex!: THREE.Texture;
  private stubbornTex!: THREE.Texture;
  private camDist = 820;
  private camTarget = { x: 0, z: 0 };
  private readonly camYaw = 0; // 正视角：网格正对屏幕，不斜 45°
  private readonly camPitch = (50 * Math.PI) / 180;
  /** 当前关卡场地尺寸（随关卡变化） */
  private fieldCols: number = CONFIG.field.cols;
  private fieldRows: number = CONFIG.field.rows;
  private fieldW: number = CONFIG.field.cols * CONFIG.field.cell;
  private fieldH: number = CONFIG.field.rows * CONFIG.field.cell;
  private platformBase: THREE.Mesh | null = null;
  private platformGrid: THREE.GridHelper | null = null;
  private platformRim = new THREE.Group();
  private backdrop = new THREE.Group();
  private backgroundStars: THREE.Points | null = null;
  private backgroundDust: THREE.Points | null = null;
  private rimFlowTexture: THREE.CanvasTexture | null = null;
  /** 连破计数（仅供表现层音效/飘字） */
  comboCount = 0;
  private comboAt = 0;
  private trailTimer = 0;
  private menuMode = false;
  private menuT = 0;
  /** 章末首领「雾噬巢心」视觉对象 */
  private bossGroup: THREE.Group | null = null;
  private bossCoreMesh: THREE.Mesh | null = null;

  async init(root: HTMLElement): Promise<void> {
    this.quality = detectQuality();
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(this.quality.dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setClearColor(0x0a0a14);
    root.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / Math.max(1, window.innerHeight),
      10,
      6000,
    );

    this.scene.add(new THREE.AmbientLight(0x8899cc, 1.0));
    const dir = new THREE.DirectionalLight(0xffffff, 2.0);
    dir.position.set(300, 600, 300);
    this.scene.add(dir);
    const cyanFill = new THREE.PointLight(0x35d6ff, 1.1, 2200, 2);
    cyanFill.position.set(-900, 700, -650);
    this.scene.add(cyanFill);
    const violetFill = new THREE.PointLight(0xff70d8, 0.75, 1800, 2);
    violetFill.position.set(900, 500, -1100);
    this.scene.add(violetFill);

    this.buildBackdrop();

    this.crackLight = this.makeCrackTexture(4);
    this.crackHeavy = this.makeCrackTexture(9);
    this.dazzleTex = this.makeDazzleTexture();
    this.stubbornTex = this.makeStubbornTexture();

    this.buildPlatform();
    this.ship = this.buildShip();
    this.scene.add(this.ship);

    this.fx = new FxSystem(this.scene, this.camera, document.body, this.quality);

    window.addEventListener("wheel", this.onWheel);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("orientationchange", this.onResize);
    window.addEventListener("fullscreenchange", this.onResize);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", this.onResize);
    this.updateCamera();
  }

  /** 供 main 每帧分发语义事件（核心 → 特效） */
  handleEvent(ev: FxEvent, game: Game): void {
    const cell = CONFIG.field.cell;
    const [sx, sz] = this.toWorldFloat(game.player.x, game.player.y);

    switch (ev.type) {
      case "block-destroyed": {
        const [x, z] = this.toWorld(ev.col, ev.row);
        const now = performance.now();
        const high = ev.kind === "dazzle" || ev.kind === "starCore";
        // 连破只给高价值方块（虹彩晶 / 星谜核）；普通方块按自身分值给分级撞击/破碎反馈
        if (high) {
          if (now - this.comboAt <= 1500) this.comboCount++;
          else this.comboCount = 1;
          this.comboAt = now;
        } else if (now - this.comboAt > 1500) {
          this.comboCount = 0;
        }

        if (ev.kind === "dazzle") {
          this.fx.spawnBurst(x, 28, z, 0xff8be0, 8, 330, 11, 0.8);
          this.fx.spawnBurst(x, 28, z, 0x6ee9ff, 8, 330, 11, 0.85);
          this.fx.spawnBurst(x, 28, z, 0xffe27a, 6, 300, 10, 0.9);
          this.fx.spawnRing(x, z, 0xffe27a, 64, 0.42, 14);
          this.fx.flash("255,240,180", 0.1, 160);
          this.fx.shake(1.2, 0.12);
          this.fx.spawnText(x, 46, z, `+${ev.score}`, "#ffe27a", 24);
        } else if (ev.kind === "starCore") {
          this.fx.spawnBurst(x, 30, z, 0xffe066, 16, 360, 10, 0.9);
          this.fx.spawnBurst(x, 30, z, 0xffffff, 8, 280, 8, 0.7);
          this.fx.spawnRing(x, z, 0xffe066, 80, 0.45, 14);
          this.fx.shake(2.4, 0.16);
          this.fx.spawnText(x, 50, z, `+${ev.score}`, "#ffe27a", 20);
        } else if (ev.kind === "heavy") {
          // 40 分：最重的一档
          this.fx.spawnBurst(x, 26, z, BURST_COLORS.heavy, 16, 300, 13, 0.9);
          this.fx.spawnBurst(x, 26, z, 0x8c6a4c, 6, 150, 9, 0.85);
          this.fx.spawnBurst(x, 26, z, 0xffd166, 5, 240, 7, 0.6);
          this.fx.spawnRing(x, z, 0xc98a4b, 60, 0.42, 12);
          this.fx.spawnRing(x, z, 0xffd166, 36, 0.3, 8);
          this.fx.flash("255,210,140", 0.06, 140);
          this.fx.shake(2.5, 0.18);
          this.fx.spawnText(x, 46, z, `+${ev.score}`, "#f0b97a", 22);
        } else if (ev.kind === "medium") {
          // 20 分：中档
          this.fx.spawnBurst(x, 24, z, BURST_COLORS.medium, 12, 260, 11, 0.78);
          this.fx.spawnBurst(x, 24, z, 0x8c6a4c, 4, 130, 7, 0.7);
          this.fx.spawnRing(x, z, 0xc98a4b, 46, 0.34, 10);
          this.fx.shake(1.2, 0.1);
          this.fx.spawnText(x, 44, z, `+${ev.score}`, "#e6b07a", 18);
        } else if (ev.kind === "light") {
          // 10 分：轻快小爆
          this.fx.spawnBurst(x, 24, z, BURST_COLORS.light, 7, 220, 8, 0.66);
          this.fx.spawnRing(x, z, 0xffd166, 26, 0.28, 8);
          this.fx.shake(0.4, 0.06);
          this.fx.spawnText(x, 42, z, `+${ev.score}`, "#ffe6a8", 14);
        } else {
          this.fx.spawnBurst(x, 24, z, BURST_COLORS[ev.kind], 6, 200, 8, 0.6);
        }

        if (high && this.comboCount >= 2) {
          this.fx.spawnText(x, 76, z, `连破 ×${this.comboCount}`, "#ff9df0", 16 + Math.min(10, this.comboCount));
        }
        break;
      }
      case "crush-hit": {
        // 持续顶撞过程中的阶段撞击（25% / 50% / 75%）：按方块分值给不同力度
        const [x, z] = this.toWorld(ev.col, ev.row);
        const color = BURST_COLORS[ev.kind];
        if (ev.kind === "heavy") {
          this.fx.spawnBurst(x, 26, z, color, 4, 180, 9, 0.42);
          this.fx.spawnRing(x, z, 0xc98a4b, 24, 0.24, 6);
          this.fx.shake(0.5, 0.07);
        } else if (ev.kind === "medium") {
          this.fx.spawnBurst(x, 26, z, color, 3, 150, 7, 0.36);
          this.fx.shake(0.25, 0.05);
        } else if (ev.kind === "dazzle") {
          this.fx.spawnBurst(x, 26, z, 0xfff2b0, 3, 170, 6, 0.34);
        } else {
          this.fx.spawnBurst(x, 26, z, color, 2, 120, 5, 0.32);
        }
        break;
      }
      case "sweep": {
        const [x, z] = this.toWorld(ev.col, ev.row);
        const reach = (ev.radius + 0.5) * cell;
        this.fx.spawnRing(x, z, 0x6ee9ff, reach * 1.55, 0.42, 16);
        this.fx.spawnRing(x, z, 0xff8be0, reach * 1.35, 0.55, 12);
        this.fx.spawnBurst(x, 20, z, 0x6ee9ff, 10, 260, 8, 0.5);
        this.fx.shake(0.8, 0.1);
        break;
      }
      case "dash-start": {
        this.fx.spawnRing(sx, sz, 0x35d6ff, 96, 0.34, 12);
        this.fx.spawnBurst(sx, 24, sz, 0x9ff5ff, 10, 190, 8, 0.45);
        this.fx.shake(1.6, 0.12);
        this.trailTimer = 0;
        break;
      }
      case "dash-end": {
        const [x, z] = this.toWorldFloat(game.player.x, game.player.y);
        this.fx.spawnRing(x, z, 0x6ee9ff, 112, 0.5, 10);
        this.fx.spawnRing(x, z, 0xffe27a, 80, 0.38, 8);
        this.fx.spawnBurst(x, 26, z, 0x9ff5ff, 12, 300, 9, 0.5);
        this.fx.shake(1.2, 0.1);
        break;
      }
      case "boost-picked": {
        const [x, z] = this.toWorld(ev.col, ev.row);
        const color = BUFF_COLORS[ev.buff];
        this.fx.spawnBeam(x, z, color, 26, 150, 0.75);
        this.fx.spawnRing(x, z, color, 70, 0.55, 12);
        this.fx.spawnBurst(x, 30, z, color, 14, 240, 8, 0.7);
        this.fx.flash("200,180,255", 0.08, 160);
        this.fx.spawnText(x, 78, z, CONFIG.buff.defs[ev.buff].name, "#ffffff", 18);
        break;
      }
      case "star-core": {
        const [x, z] = this.toWorld(ev.col, ev.row);
        const size = (ev.radius * 2 + 1) * cell;
        this.fx.spawnZone(x, z, size, CONFIG.starCore.duration, 0xffd75e);
        this.fx.spawnRing(x, z, 0xffe066, size * 0.68, 0.55, 22);
        this.fx.spawnBurst(x, 34, z, 0xfff2b0, 20, 420, 11, 0.9);
        this.fx.flash("255,230,140", 0.16, 220);
        this.fx.shake(3.2, 0.2);
        this.fx.spawnText(x, 88, z, "3×3 虹彩晶化", "#ffe27a", 20);
        break;
      }
      case "resonance-start": {
        this.fx.flash("190,235,255", 0.3, 300);
        this.fx.spawnRing(sx, sz, 0x6ee9ff, 560, 0.9, 24);
        this.fx.spawnRing(sx, sz, 0xff8be0, 380, 0.72, 16);
        this.fx.spawnBurst(sx, 32, sz, 0xffffff, 24, 380, 10, 0.9);
        this.fx.shake(3.2, 0.3);
        break;
      }
      case "resonance-end": {
        this.fx.flash("160,220,255", 0.1, 200);
        this.fx.spawnRing(sx, sz, 0xffe27a, 320, 0.6, 16);
        this.fx.shake(1, 0.15);
        break;
      }
      case "boss-telegraph": {
        // 危险区：地面红色警示框 + 飘字 + 轻微闪光（不单靠颜色，配文字可读）
        const [x, z] = this.toWorld(ev.col, ev.row);
        const size = (ev.radius * 2 + 1) * cell;
        this.fx.spawnZone(x, z, size, ev.duration + 0.15, 0xff3b6b);
        this.fx.spawnText(x, 72, z, "危险 · 雾蚀脉冲", "#ff6b8b", 20);
        this.fx.flash("255,60,100", 0.1, 140);
        break;
      }
      case "boss-strike": {
        const [x, z] = this.toWorld(ev.col, ev.row);
        const size = (ev.radius * 2 + 1) * cell;
        if (ev.hit) {
          this.fx.spawnBurst(x, 28, z, 0xff3b6b, 18, 340, 11, 0.85);
          this.fx.spawnRing(x, z, 0xff3b6b, size * 0.9, 0.45, 16);
          this.fx.flash("255,70,100", 0.24, 220);
          this.fx.shake(3.2, 0.2);
          this.fx.spawnText(x, 58, z, `星能 -${ev.damage}%`, "#ff7b9b", 20);
        } else {
          this.fx.spawnRing(x, z, 0x6ee9ff, size * 0.7, 0.4, 12);
          this.fx.spawnText(x, 58, z, "闪避成功", "#6ee9ff", 18);
        }
        break;
      }
      case "boss-hurt": {
        const b = game.boss;
        if (b) {
          const [x, z] = this.toWorldFloat(b.x, b.y);
          this.fx.spawnBurst(x, 52, z, 0xff6b8b, 12, 300, 9, 0.75);
          this.fx.spawnRing(x, z, 0xff9df0, 96, 0.4, 14);
          this.fx.shake(1.8, 0.12);
          this.fx.spawnText(x, 82, z, `巢心 ${ev.hp}/${ev.maxHp}`, "#ffe27a", 20);
        }
        break;
      }
      case "boss-defeated": {
        const b = game.boss;
        const [x, z] = b ? this.toWorldFloat(b.x, b.y) : [0, 0];
        this.fx.spawnBurst(x, 60, z, 0xffe066, 28, 440, 12, 1.0);
        this.fx.spawnBurst(x, 60, z, 0xff6b8b, 20, 380, 11, 0.9);
        this.fx.spawnRing(x, z, 0xffffff, 320, 0.8, 24);
        this.fx.flash("255,240,180", 0.3, 280);
        this.fx.shake(4.2, 0.3);
        this.fx.spawnText(x, 100, z, "巢心击破 · 雾蚀平息", "#ffe27a", 22);
        break;
      }
      case "sweep-denied":
      case "dash-denied":
        break;
      default:
        break;
    }
  }

  /** 重开/切换关卡时：按关卡尺寸重建场地平台、清空残留特效与旧方块 */
  reset(level?: LevelDef): void {
    const sz = levelSize(level);
    this.setFieldSize(sz.cols, sz.rows);
    for (const [, entry] of this.blocks) {
      this.scene.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
    }
    this.blocks.clear();
    for (const [, entry] of this.boostMeshes) {
      this.scene.remove(entry.group);
      this.disposeGroup(entry.group);
    }
    this.boostMeshes.clear();
    this.clearBoss();
    this.fx.clear();
    this.comboCount = 0;
    this.comboAt = 0;
    // 地图越大，初始镜头适当拉远（仍可用滚轮缩放）
    this.camDist = Math.max(560, Math.min(1500, Math.max(this.fieldW, this.fieldH) * 0.85));
    this.camTarget = { x: 0, z: 0 };
    this.updateCamera();
  }

  /** 主菜单背景模式：镜头缓慢环绕整个场地，隐藏舰体，不参与玩法镜头跟随 */
  setMenuMode(on: boolean): void {
    if (this.menuMode === on) return;
    this.menuMode = on;
    if (this.ship) this.ship.visible = !on;
    if (on) {
      this.fx.clear();
      this.comboCount = 0;
      this.comboAt = 0;
    } else {
      this.camTarget = { x: 0, z: 0 };
    }
  }

  /** 应用用户设置：画质档（DPR / 粒子上限）与震屏强度倍率 */
  setUserSettings(quality: QualitySetting): void {
    const base = profileFor(quality);
    Object.assign(this.quality, base);
    if (this.backgroundStars) {
      const count = this.quality.tier === "high" ? 360 : this.quality.tier === "mid" ? 220 : 120;
      this.backgroundStars.geometry.setDrawRange(0, count);
      (this.backgroundStars.material as THREE.PointsMaterial).size = this.quality.tier === "low" ? 3 : 4;
    }
    if (this.backgroundDust) {
      const count = this.quality.tier === "high" ? 72 : this.quality.tier === "mid" ? 42 : 20;
      this.backgroundDust.geometry.setDrawRange(0, count);
      (this.backgroundDust.material as THREE.PointsMaterial).size = this.quality.tier === "low" ? 2 : 2.6;
    }
    if (this.renderer) {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(this.quality.dpr);
      this.renderer.setSize(w, h);
    }
  }

  /** 更新场地尺寸并在变化时重建平台 */
  private setFieldSize(cols: number, rows: number): void {
    if (cols === this.fieldCols && rows === this.fieldRows) return;
    this.fieldCols = cols;
    this.fieldRows = rows;
    this.fieldW = cols * CONFIG.field.cell;
    this.fieldH = rows * CONFIG.field.cell;
    this.buildPlatform();
  }

  render(game: Game, dt: number): void {
    this.syncBlocks(game);
    this.syncBoosts(game, dt);
    this.syncBoss(game, dt);
    const now = performance.now();
    this.backdrop.rotation.y += dt * 0.002;
    if (this.rimFlowTexture) this.rimFlowTexture.offset.x = (this.rimFlowTexture.offset.x + dt * 0.12) % 1;
    const pulse = 0.78 + Math.sin(now * 0.0012) * 0.16;
    this.platformRim.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        obj.material.emissiveIntensity = pulse;
      }
    });

    // 主菜单背景：环绕全场的慢速镜头，展示完整铺满的晶块场地
    if (this.menuMode) {
      this.menuT += dt;
      const radius = Math.max(460, Math.max(this.fieldW, this.fieldH) * 0.82);
      const ang = this.menuT * 0.085 + 0.55;
      this.camera.position.set(Math.cos(ang) * radius, radius * 0.76, Math.sin(ang) * radius);
      this.camera.lookAt(0, 26, 0);
      for (const entry of this.blocks.values()) {
        if (entry.kind === "starCore") entry.mesh.rotation.y += dt * 0.9;
        if (entry.bornAt > 0) {
          const k = Math.min(1, (now - entry.bornAt) / 220);
          if (k >= 1) {
            entry.mesh.scale.setScalar(1);
            entry.bornAt = 0;
          } else {
            entry.mesh.scale.setScalar(Math.max(0.01, easeOutBack(k)));
          }
        }
      }
      this.fx.update(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const p = game.player;
    const [sx, sz] = this.toWorldFloat(p.x, p.y);
    this.ship.position.set(sx, 18, sz);
    this.ship.rotation.y = Math.atan2(p.facing.x, p.facing.y);

    // 光刃突进拉伸 + 拖尾
    const targetStretch = p.dashActive ? 1.28 : 1;
    this.ship.scale.z += (targetStretch - this.ship.scale.z) * Math.min(1, dt * 18);
    if (p.dashActive) {
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.028;
        this.fx.spawnBurst(sx, 16, sz, 0x9ff5ff, 2, 40, 8, 0.32);
      }
    }

    // 镜头平滑跟随机关
    this.camTarget.x += (sx - this.camTarget.x) * 0.15;
    this.camTarget.z += (sz - this.camTarget.z) * 0.15;
    this.updateCamera();

    this.applyCrush(game);

    // 星谜核缓慢旋转 + 新方块弹入
    for (const entry of this.blocks.values()) {
      if (entry.kind === "starCore") entry.mesh.rotation.y += dt * 0.9;
      if (entry.bornAt > 0) {
        const k = Math.min(1, (now - entry.bornAt) / 220);
        if (k >= 1) {
          entry.mesh.scale.setScalar(1);
          entry.bornAt = 0;
        } else {
          entry.mesh.scale.setScalar(Math.max(0.01, easeOutBack(k)));
        }
      }
    }

    this.fx.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private buildPlatform(): void {
    if (this.platformBase) {
      this.scene.remove(this.platformBase);
      this.platformBase.geometry.dispose();
      (this.platformBase.material as THREE.Material).dispose();
      this.platformBase = null;
    }
    if (this.platformGrid) {
      this.scene.remove(this.platformGrid);
      this.platformGrid.geometry.dispose();
      const gm = this.platformGrid.material as THREE.Material | THREE.Material[];
      if (Array.isArray(gm)) gm.forEach((m) => m.dispose());
      else gm.dispose();
      this.platformGrid = null;
    }
    this.scene.remove(this.platformRim);
    this.disposeGroup(this.platformRim);
    this.platformRim = new THREE.Group();
    const base = new THREE.Mesh(
      new RoundedBoxGeometry(this.fieldW + 60, 16, this.fieldH + 60, 2, 5),
      new THREE.MeshStandardMaterial({ color: 0x14182a, roughness: 0.85, metalness: 0.25 }),
    );
    base.position.y = -8;
    this.platformBase = base;
    this.scene.add(base);

    const grid = new THREE.GridHelper(
      Math.max(this.fieldW, this.fieldH),
      Math.max(this.fieldCols, this.fieldRows),
      0x2a3a6a,
      0x1d2748,
    );
    grid.position.y = 1;
    this.platformGrid = grid;
    this.scene.add(grid);

    // 金属外框与冷暖双层能量线，按关卡尺寸重建。
    const halfW = this.fieldW / 2 + 27;
    const halfH = this.fieldH / 2 + 27;
    this.rimFlowTexture?.dispose();
    const flowCanvas = document.createElement("canvas");
    flowCanvas.width = 128; flowCanvas.height = 32;
    const flowCtx = flowCanvas.getContext("2d")!;
    flowCtx.fillStyle = "#090c16"; flowCtx.fillRect(0, 0, 128, 32);
    const flowGradient = flowCtx.createLinearGradient(0, 0, 128, 0);
    flowGradient.addColorStop(0, "#07121b"); flowGradient.addColorStop(0.42, "#287c94");
    flowGradient.addColorStop(0.52, "#b4f8ff"); flowGradient.addColorStop(0.62, "#21637f"); flowGradient.addColorStop(1, "#090c16");
    flowCtx.fillStyle = flowGradient; flowCtx.fillRect(0, 7, 128, 18);
    for (let x = 0; x < 128; x += 32) {
      flowCtx.fillStyle = "rgba(220,250,255,.88)"; flowCtx.fillRect(x + 5, 11, 3, 10);
    }
    this.rimFlowTexture = new THREE.CanvasTexture(flowCanvas);
    this.rimFlowTexture.colorSpace = THREE.SRGBColorSpace;
    this.rimFlowTexture.wrapS = THREE.RepeatWrapping;
    this.rimFlowTexture.wrapT = THREE.RepeatWrapping;
    this.rimFlowTexture.repeat.set(4, 1);
    const cyan = new THREE.MeshStandardMaterial({
      color: 0x0e5269, emissive: 0x20d7ff, emissiveIntensity: 0.82,
      emissiveMap: this.rimFlowTexture, metalness: 0.72, roughness: 0.28,
    });
    const violet = new THREE.MeshStandardMaterial({
      color: 0x56234f, emissive: 0xff55cb, emissiveIntensity: 0.66,
      emissiveMap: this.rimFlowTexture, metalness: 0.68, roughness: 0.3,
    });
    const addBar = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const bar = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(h, d) * 0.42), mat);
      bar.position.set(x, y, z);
      this.platformRim.add(bar);
    };
    addBar(this.fieldW + 50, 3, 5, 0, 3, -halfH, cyan);
    addBar(this.fieldW + 50, 3, 5, 0, 3, halfH, violet);
    addBar(5, 3, this.fieldH + 50, -halfW, 3, 0, violet);
    addBar(5, 3, this.fieldH + 50, halfW, 3, 0, cyan);
    // 角部短灯带帮助玩家读出场地边界。
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      addBar(30, 5, 9, sx * halfW, 4, sz * halfH, sx === sz ? cyan : violet);
    }
    this.scene.add(this.platformRim);
  }

  /** 纯程序化星云底色、远景天体与轻量星尘，不依赖外部素材。 */
  private buildBackdrop(): void {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, "#08142b");
    gradient.addColorStop(0.48, "#090d20");
    gradient.addColorStop(1, "#03050d");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const hazeA = ctx.createRadialGradient(270, 190, 8, 270, 190, 270);
    hazeA.addColorStop(0, "rgba(35,116,190,.36)");
    hazeA.addColorStop(1, "rgba(35,116,190,0)");
    ctx.fillStyle = hazeA; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const hazeB = ctx.createRadialGradient(790, 320, 5, 790, 320, 250);
    hazeB.addColorStop(0, "rgba(164,54,147,.24)");
    hazeB.addColorStop(1, "rgba(164,54,147,0)");
    ctx.fillStyle = hazeB; ctx.fillRect(0, 0, canvas.width, canvas.height);
    let seed = 0x51a7;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
    for (let i = 0; i < 260; i++) {
      const x = random() * canvas.width; const y = random() * canvas.height;
      const r = 0.45 + random() * 1.15;
      ctx.fillStyle = i % 7 === 0 ? "rgba(255,221,164,.78)" : "rgba(200,231,255,.72)";
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const bg = new THREE.CanvasTexture(canvas);
    bg.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = bg;

    const profile = this.quality ?? detectQuality();
    const count = profile.tier === "high" ? 360 : profile.tier === "mid" ? 220 : 120;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = random() * 2 - 1; const a = random() * Math.PI * 2;
      const radius = 1750 + random() * 800; const planar = Math.sqrt(1 - u * u);
      positions[i * 3] = Math.cos(a) * planar * radius;
      positions[i * 3 + 1] = u * radius * 0.62;
      positions[i * 3 + 2] = Math.sin(a) * planar * radius;
      const tint = i % 3 === 0 ? [0.52, 0.82, 1] : i % 3 === 1 ? [1, 0.57, 0.84] : [1, 0.84, 0.53];
      colors.set(tint, i * 3);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    starGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
      size: profile.tier === "low" ? 3 : 4, vertexColors: true, transparent: true, opacity: 0.78,
      sizeAttenuation: false, depthWrite: false,
    }));
    this.backgroundStars = stars;
    this.backdrop.add(stars);
    const dustCount = profile.tier === "high" ? 72 : profile.tier === "mid" ? 42 : 20;
    const dustPositions = new Float32Array(dustCount * 3);
    const dustColors = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (random() - 0.5) * 1900;
      dustPositions[i * 3 + 1] = 35 + random() * 300;
      dustPositions[i * 3 + 2] = (random() - 0.5) * 1500;
      const tint = i % 2 === 0 ? [0.44, 0.87, 1] : [1, 0.48, 0.8];
      dustColors.set(tint, i * 3);
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    dustGeometry.setAttribute("color", new THREE.BufferAttribute(dustColors, 3));
    this.backgroundDust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({
      size: profile.tier === "low" ? 2 : 2.6, vertexColors: true, transparent: true,
      opacity: 0.32, sizeAttenuation: false, depthWrite: false,
    }));
    this.backdrop.add(this.backgroundDust);

    const addPlanet = (x: number, y: number, z: number, radius: number, color: number, ringColor?: number) => {
      const group = new THREE.Group();
      const sphere = new THREE.Mesh(
        new THREE.IcosahedronGeometry(radius, profile.tier === "low" ? 1 : 2),
        new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.08, emissive: color, emissiveIntensity: 0.12 }),
      );
      group.add(sphere);
      if (ringColor !== undefined) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radius * 1.48, Math.max(3, radius * 0.018), 5, 64),
          new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.48 }),
        );
        ring.rotation.x = Math.PI * 0.39; group.add(ring);
      }
      group.position.set(x, y, z); this.backdrop.add(group);
    };
    addPlanet(-1480, 700, -2050, 210, 0x294e82, 0x59d9ff);
    addPlanet(1620, -250, -1800, 145, 0x5b315f, 0xff8be0);
    addPlanet(1100, 1050, 1600, 95, 0x655334);
    this.scene.add(this.backdrop);
  }

  private buildShip(): THREE.Group {
    const g = new THREE.Group();
    // 圆润纺锤形船身：全程圆角轮廓（尾→机头沿 +Z），替代原先的尖角五棱锥
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x28bfe8, roughness: 0.28, metalness: 0.72, emissive: 0x06384b, emissiveIntensity: 0.35 });
    const profile: THREE.Vector2[] = [];
    const hullSeg = 20;
    const halfLen = 21;
    const maxR = 13;
    for (let i = 0; i <= hullSeg; i++) {
      const t = i / hullSeg;
      const y = -halfLen + t * halfLen * 2;
      const r = Math.max(0.01, maxR * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.62));
      profile.push(new THREE.Vector2(r, y));
    }
    const hullGeo = new THREE.LatheGeometry(profile, 20);
    hullGeo.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(hullGeo, hullMat);
    g.add(body);
    const cockpit = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xc8f7ff, emissive: 0x4edfff, emissiveIntensity: 0.7, metalness: 0.55, roughness: 0.18 }),
    );
    cockpit.scale.set(0.8, 0.55, 1.15); cockpit.position.set(0, 7, 2); g.add(cockpit);
    const finMat = new THREE.MeshStandardMaterial({ color: 0xff6fcf, emissive: 0x621b50, emissiveIntensity: 0.5, metalness: 0.55, roughness: 0.32 });
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(new RoundedBoxGeometry(3, 13, 16, 2, 1.4), finMat);
      fin.position.set(side * 9.5, 0, -8);
      fin.rotation.z = side * -0.4;
      g.add(fin);
    }
    const engine = new THREE.Mesh(new THREE.SphereGeometry(5.5, 16, 12), new THREE.MeshBasicMaterial({ color: 0x9ff5ff }));
    engine.position.set(0, 0, -19); g.add(engine);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(11, 1.2, 8, 28), new THREE.MeshBasicMaterial({ color: 0x35d6ff, transparent: true, opacity: 0.62 }));
    halo.rotation.x = Math.PI / 2; halo.position.y = -5; g.add(halo);
    return g;
  }

  /** 圆角宝石体（旋转体：上下圆润收尖），用于首领核心、增幅拾取物等需要圆角的立体图案 */
  private makeGemGeometry(radius: number, stretch = 1.25, radialSegments = 10): THREE.LatheGeometry {
    const pts: THREE.Vector2[] = [];
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const s = Math.max(0, Math.sin(Math.PI * t));
      const r = radius * Math.pow(s, 0.58);
      pts.push(new THREE.Vector2(Math.max(0.01, r), (t * 2 - 1) * radius * stretch));
    }
    return new THREE.LatheGeometry(pts, radialSegments);
  }

  /** 程序化裂纹纹理 */
  private makeCrackTexture(lines: number): THREE.Texture {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "rgba(16,18,30,0.9)";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    const cx = size / 2;
    const cy = size / 2;
    for (let i = 0; i < lines; i++) {
      const ang = (i / lines) * Math.PI * 2 + Math.random() * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      let x = cx;
      let y = cy;
      for (let j = 0; j < 4; j++) {
        x += Math.cos(ang + (Math.random() - 0.5) * 0.9) * (size / 6);
        y += Math.sin(ang + (Math.random() - 0.5) * 0.9) * (size / 6);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** 虹彩晶：青/粉/金虹彩渐变 + 闪点 */
  private makeDazzleTexture(): THREE.Texture {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, "#6ee9ff");
    g.addColorStop(0.35, "#a58bff");
    g.addColorStop(0.65, "#ff8be0");
    g.addColorStop(1, "#ffe27a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const s = 2 + Math.random() * 4;
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** 固核浊晶：深灰蓝石纹 + 星形暗纹 */
  private makeStubbornTexture(): THREE.Texture {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, "#7d8b9c");
    g.addColorStop(1, "#4f5a68");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "rgba(20,26,34,0.65)";
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, size - 12, size - 12);
    ctx.fillStyle = "rgba(24,30,40,0.55)";
    ctx.beginPath();
    const cx = size / 2;
    const cy = size / 2;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 78 : 34;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** 五角星几何体（平躺，厚度向上，顶点圆润） */
  private makeStarGeometry(outer: number): THREE.ExtrudeGeometry {
    const shape = new THREE.Shape();
    const inner = outer * 0.45;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
    }
    // 圆角：在每个尖角处用二次贝塞尔绕行，半径随星形尺寸缩放
    const round = Math.min(outer * 0.16, inner * 0.38);
    for (let i = 0; i < 10; i++) {
      const prev = pts[(i + 9) % 10];
      const cur = pts[i];
      const next = pts[(i + 1) % 10];
      const p1 = cur.clone().sub(prev).setLength(round).add(prev);
      const p2 = next.clone().sub(cur).setLength(round).add(cur);
      if (i === 0) shape.moveTo(p1.x, p1.y);
      else shape.lineTo(p1.x, p1.y);
      shape.quadraticCurveTo(cur.x, cur.y, p2.x, p2.y);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: outer * 0.35, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.center();
    return geo;
  }

  private makeBlockMaterial(kind: BlockKind): THREE.MeshStandardMaterial {
    if (kind === "dazzle") {
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.dazzleTex,
        emissive: 0xffffff,
        emissiveMap: this.dazzleTex,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.2,
      });
    }
    if (kind === "stubborn") {
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.stubbornTex,
        roughness: 0.65,
        metalness: 0.35,
        emissive: 0x1b2230,
        emissiveIntensity: 0.15,
      });
    }
    return new THREE.MeshStandardMaterial({
      color: BLOCK_COLORS[kind],
      roughness: 0.4,
      metalness: 0.12,
      emissive: BLOCK_COLORS[kind],
      emissiveIntensity: 0.15,
    });
  }

  private toWorld(col: number, row: number): [number, number] {
    return [
      col * CONFIG.field.cell - this.fieldW / 2 + CONFIG.field.cell / 2,
      row * CONFIG.field.cell - this.fieldH / 2 + CONFIG.field.cell / 2,
    ];
  }

  private toWorldFloat(x: number, y: number): [number, number] {
    return [x - this.fieldW / 2, y - this.fieldH / 2];
  }

  /** 同步方块：新增/移除网格 */
  private syncBlocks(game: Game): void {
    const alive = new Map<string, { col: number; row: number; kind: BlockKind }>();
    for (const col of game.field) {
      for (const b of col) {
        if (b) alive.set(b.id, { col: b.col, row: b.row, kind: b.kind });
      }
    }
    for (const [id, entry] of this.blocks) {
      if (!alive.has(id)) {
        this.scene.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        this.blocks.delete(id);
      }
    }

    const cell = CONFIG.field.cell;
    const now = performance.now();
    for (const [id, info] of alive) {
      if (this.blocks.has(id)) continue;
      const [x, z] = this.toWorld(info.col, info.row);
      let mesh: THREE.Mesh;
      if (info.kind === "starCore") {
        const geo = this.makeStarGeometry(cell * 0.46);
        const mat = new THREE.MeshStandardMaterial({
          color: 0xffe066,
          emissive: 0xffb800,
          emissiveIntensity: 0.9,
          roughness: 0.3,
          metalness: 0.4,
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, cell * 0.62, z);
      } else {
        const geo = new RoundedBoxGeometry(cell, cell * 0.8, cell, 2, cell * 0.12);
        const mat = this.makeBlockMaterial(info.kind);
        mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, cell * 0.4, z);
      }
      mesh.scale.setScalar(0.01);
      this.blocks.set(id, { mesh, kind: info.kind, bornAt: now });
      this.scene.add(mesh);
    }
  }

  /** 清理首领视觉对象（重开/切关） */
  private clearBoss(): void {
    if (!this.bossGroup) return;
    this.scene.remove(this.bossGroup);
    this.disposeGroup(this.bossGroup);
    this.bossGroup = null;
    this.bossCoreMesh = null;
  }

  /** 同步章末首领「雾噬巢心」：暗紫八面体核心 + 旋转双环，预警时加剧脉动 */
  private syncBoss(game: Game, dt: number): void {
    const b = game.boss;
    if (!b || b.phase === "defeated") {
      this.clearBoss();
      return;
    }
    if (!this.bossGroup) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        this.makeGemGeometry(CONFIG.field.cell * 0.62, 1.15, 8),
        new THREE.MeshStandardMaterial({
          color: 0x8b2f6e,
          emissive: 0xff3b8b,
          emissiveIntensity: 0.7,
          roughness: 0.28,
          metalness: 0.5,
        }),
      );
      this.bossCoreMesh = core;
      g.add(core);
      for (const [rad, col, tilt] of [
        [CONFIG.field.cell * 0.82, 0xff6bd6, 0.4],
        [CONFIG.field.cell * 0.98, 0x6ee9ff, 1.15],
      ] as [number, number, number][]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(rad, 3.5, 6, 28),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72 }),
        );
        ring.rotation.x = tilt;
        g.add(ring);
      }
      const [x, z] = this.toWorldFloat(b.x, b.y);
      g.position.set(x, CONFIG.field.cell * 0.95, z);
      this.scene.add(g);
      this.bossGroup = g;
    }
    const warn = b.phase === "telegraph";
    this.bossGroup.rotation.y += dt * (warn ? 3.0 : 1.1);
    if (this.bossCoreMesh) {
      const mat = this.bossCoreMesh.material as THREE.MeshStandardMaterial;
      const pulse = warn ? 0.7 + Math.abs(Math.sin(performance.now() * 0.012)) * 1.2 : 0.7;
      mat.emissiveIntensity = pulse;
      const hurt = b.hitCooldown > 0 ? 1.18 : 1;
      this.bossCoreMesh.scale.setScalar(hurt);
    }
  }

  /** 同步净化增幅拾取物 */
  private syncBoosts(game: Game, dt: number): void {
    const alive = new Set(game.boosts.map((b) => b.id));
    for (const [id, entry] of this.boostMeshes) {
      if (!alive.has(id)) {
        this.disposeGroup(entry.group);
        this.scene.remove(entry.group);
        this.boostMeshes.delete(id);
      }
    }
    const cell = CONFIG.field.cell;
    for (const item of game.boosts) {
      let entry = this.boostMeshes.get(item.id);
      if (!entry) {
        const group = new THREE.Group();
        const color = BUFF_COLORS[item.buff];
        const mesh = new THREE.Mesh(
          this.makeGemGeometry(cell * 0.26, 1.35, 8),
          new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.85,
            roughness: 0.25,
            metalness: 0.2,
          }),
        );
        group.add(mesh);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(cell * 0.32, 2.5, 8, 24),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.62 }),
        );
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
        // 底部光晕环
        const halo = new THREE.Mesh(
          new THREE.RingGeometry(cell * 0.3, cell * 0.42, 32),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.22,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = -cell * 0.8;
        group.add(halo);
        const [x, z] = this.toWorldFloat(item.x, item.y);
        const baseY = cell * 0.95;
        group.position.set(x, baseY, z);
        this.scene.add(group);
        entry = { group, baseY };
        this.boostMeshes.set(item.id, entry);
      }
      entry.group.rotation.y += dt * 1.6;
      entry.group.position.y =
        entry.baseY + Math.sin(performance.now() * 0.003 + item.col) * 5;
    }
  }

  /** 撞碎裂纹阶段：完整 → 轻裂纹 → 重裂纹 → 散开（粒子） */
  private applyCrush(game: Game): void {
    for (const col of game.field) {
      for (const b of col) {
        if (!b) continue;
        const entry = this.blocks.get(b.id);
        if (!entry) continue;
        const mat = entry.mesh.material as THREE.MeshStandardMaterial;
        let base: THREE.Texture | null = null;
        if (b.kind === "dazzle") base = this.dazzleTex;
        else if (b.kind === "stubborn") base = this.stubbornTex;
        let target: THREE.Texture | null = base;
        if (b.crush > 0 && b.crush < 0.5) target = this.crackLight;
        else if (b.crush >= 0.5) target = this.crackHeavy;
        if (mat.map !== target) {
          mat.map = target;
          mat.needsUpdate = true;
        }
      }
    }
  }

  private disposeGroup(group: THREE.Group): void {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
  }

  private updateCamera(): void {
    const d = this.camDist;
    const pitch = this.camPitch;
    const yaw = this.camYaw;
    const [ox, oz] = this.fx ? this.fx.getShakeOffset() : [0, 0];
    this.camera.position.set(
      this.camTarget.x + d * Math.cos(pitch) * Math.sin(yaw) + ox,
      d * Math.sin(pitch),
      this.camTarget.z + d * Math.cos(pitch) * Math.cos(yaw) + oz,
    );
    this.camera.lookAt(this.camTarget.x, 0, this.camTarget.z);
  }

  private onWheel = (e: WheelEvent): void => {
    this.camDist = Math.max(420, Math.min(1800, this.camDist + e.deltaY * 0.5));
    this.updateCamera();
  };

  private onResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.quality.dpr);
    this.renderer.setSize(w, h);
  };
}



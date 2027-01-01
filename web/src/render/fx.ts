import * as THREE from "three";
import type { QualityProfile } from "./quality";

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  r0: number;
  r1: number;
  active: boolean;
}

interface Beam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  height: number;
  active: boolean;
}

interface Zone {
  group: THREE.Group;
  mats: THREE.MeshBasicMaterial[];
  t: number;
  dur: number;
  x: number;
  z: number;
}

/** 统一特效系统：对象池粒子、冲击环、光柱、3×3 区域框、飘字、全屏闪、镜头震动 */
export class FxSystem {
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private beams: Beam[] = [];
  private zones: Zone[] = [];
  private textPool: HTMLDivElement[] = [];
  private activeTexts = 0;
  private layer: HTMLDivElement;
  private flashEl: HTMLDivElement;
  private flashAnim: Animation | null = null;
  private shakeT = 0;
  private shakeDur = 0.001;
  private shakeAmp = 0;

  private readonly shardGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly ringGeo = new THREE.RingGeometry(0.84, 1, 48);
  private readonly beamGeo = new THREE.CylinderGeometry(0.72, 1, 1, 16, 1, true);

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    root: HTMLElement,
    readonly quality: QualityProfile,
  ) {
    this.layer = document.createElement("div");
    this.layer.className = "fx-layer";
    root.appendChild(this.layer);

    this.flashEl = document.createElement("div");
    this.flashEl.className = "fx-flash";
    this.layer.appendChild(this.flashEl);

    this.flashEl.addEventListener("animationend", () => {
      this.flashEl.style.opacity = "0";
    });
  }

  // ---------- 生成接口 ----------

  /** 彩色碎片爆散（对象池，超过上限自动丢弃多余粒子） */
  spawnBurst(
    x: number,
    y: number,
    z: number,
    color: number,
    count = 8,
    speed = 260,
    size = 9,
    life = 0.8,
  ): void {
    const n = this.quality.tier === "low" ? Math.max(4, Math.round(count * 0.6)) : count;
    for (let i = 0; i < n; i++) {
      const p = this.acquireParticle();
      if (!p) return;
      p.mat.color.setHex(color);
      p.mat.opacity = 1;
      p.mesh.visible = true;
      p.mesh.position.set(
        x + (Math.random() - 0.5) * 10,
        y + (Math.random() - 0.5) * 10,
        z + (Math.random() - 0.5) * 10,
      );
      const ang = Math.random() * Math.PI * 2;
      const horiz = speed * (0.35 + Math.random() * 0.85);
      p.vel.set(Math.cos(ang) * horiz, 120 + Math.random() * speed * 0.9, Math.sin(ang) * horiz);
      p.rot.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      p.maxLife = life * (0.75 + Math.random() * 0.5);
      p.life = p.maxLife;
      p.active = true;
      const s = size * (0.6 + Math.random() * 0.8);
      p.mesh.scale.setScalar(s);
    }
  }

  /** 平面冲击环（地面扩散） */
  spawnRing(
    x: number,
    z: number,
    color: number,
    maxRadius: number,
    duration = 0.45,
    startRadius = 10,
  ): void {
    const r = this.acquireRing();
    if (!r) return;
    r.mat.color.setHex(color);
    r.mat.opacity = 0.85;
    r.mesh.position.set(x, 6, z);
    r.mesh.visible = true;
    r.t = 0;
    r.dur = duration;
    r.r0 = startRadius;
    r.r1 = maxRadius;
    r.active = true;
  }

  /** 光柱（增幅拾取 / 共鸣） */
  spawnBeam(x: number, z: number, color: number, radius: number, height: number, duration = 0.7): void {
    const b = this.acquireBeam();
    if (!b) return;
    b.mat.color.setHex(color);
    b.mat.opacity = 0.55;
    b.mesh.position.set(x, height / 2, z);
    b.mesh.scale.set(radius, 1, radius);
    b.mesh.visible = true;
    b.t = 0;
    b.dur = duration;
    b.height = height;
    b.active = true;
  }

  /** 星谜核 3×3 区域光框（持续 duration 秒，末段闪烁） */
  spawnZone(x: number, z: number, size: number, duration: number, color: number): void {
    const group = new THREE.Group();
    const mats: THREE.MeshBasicMaterial[] = [];
    const thick = 5;
    const h = 8;
    const edges: [number, number, number, number][] = [
      [size + thick, h, 0, size / 2],
      [size + thick, h, 0, -size / 2],
      [thick, h, size / 2, 0],
      [thick, h, -size / 2, 0],
    ];
    for (const [w, d, ox, oz] of edges) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 });
      const m = new THREE.Mesh(this.shardGeo, mat);
      m.scale.set(w, h, d);
      m.position.set(ox, 8, oz);
      group.add(m);
      mats.push(mat);
    }
    const floorMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    });
    const floor = new THREE.Mesh(this.shardGeo, floorMat);
    floor.scale.set(size, 1, size);
    floor.position.y = 2;
    group.add(floor);
    mats.push(floorMat);
    group.position.set(x, 0, z);
    this.scene.add(group);
    this.zones.push({ group, mats, t: 0, dur: duration, x, z });
  }

  /** 立体空间飘字（投影到屏幕 DOM） */
  spawnText(x: number, y: number, z: number, text: string, color: string, size = 18): void {
    if (this.activeTexts >= 14) return;
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1 || v.z < -1) return;
    const sx = (v.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-v.y * 0.5 + 0.5) * window.innerHeight;
    let el = this.textPool.pop();
    if (!el) {
      el = document.createElement("div");
      el.className = "fx-text";
      this.layer.appendChild(el);
    }
    el.textContent = text;
    el.style.color = color;
    el.style.fontSize = size + "px";
    el.style.left = sx + "px";
    el.style.top = sy + "px";
    el.style.display = "block";
    el.style.opacity = "1";
    this.activeTexts++;
    const anim = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.7)", opacity: 0.2 },
        { transform: "translate(-50%, -90%) scale(1.15)", opacity: 1, offset: 0.25 },
        { transform: "translate(-50%, -170%) scale(1)", opacity: 0 },
      ],
      { duration: 780, easing: "cubic-bezier(0.22, 0.8, 0.36, 1)" },
    );
    anim.onfinish = () => {
      el!.style.display = "none";
      this.activeTexts--;
      if (this.textPool.length < 12) this.textPool.push(el!);
      else el!.remove();
    };
  }

  /** 全屏径向闪光（白/青等），强度受质量档限制 */
  flash(colorRgb: string, strength = 0.22, duration = 200): void {
    const s = strength * this.quality.flashScale;
    this.flashAnim?.cancel();
    this.flashEl.style.background =
      `radial-gradient(circle at 50% 55%, rgba(${colorRgb}, ${s.toFixed(3)}) 0%, rgba(${colorRgb}, 0) 68%)`;
    this.flashEl.style.opacity = "1";
    this.flashAnim = this.flashEl.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration, easing: "ease-out" },
    );
  }

  /** 镜头震动：幅度按端限制（PC ≤6px，手机按质量缩放） */
  shake(amp: number, duration = 0.16): void {
    const cap = this.quality.tier === "high" ? 6 : 3;
    const a = Math.min(cap, amp * this.quality.shakeScale);
    if (a > this.shakeAmp || this.shakeT <= 0) {
      this.shakeAmp = a;
      this.shakeDur = duration;
      this.shakeT = duration;
    }
  }

  /** 取当前帧镜头偏移（由 Renderer 叠加到相机位置） */
  getShakeOffset(): [number, number] {
    if (this.shakeT <= 0) return [0, 0];
    const k = this.shakeT / this.shakeDur;
    const amp = this.shakeAmp * k;
    return [(Math.random() - 0.5) * 2 * amp, (Math.random() - 0.5) * 2 * amp];
  }

  // ---------- 更新 ----------

  update(dt: number): void {
    if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);

    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 640 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rot.x * dt;
      p.mesh.rotation.y += p.rot.y * dt;
      const k = p.life / p.maxLife;
      const s = Math.max(0.05, k * p.mesh.scale.x);
      p.mesh.scale.setScalar(s);
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      const ease = 1 - Math.pow(1 - k, 3);
      const rad = r.r0 + (r.r1 - r.r0) * ease;
      r.mesh.scale.set(rad, rad, rad);
      r.mat.opacity = 0.85 * (1 - k);
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
      }
    }

    for (const b of this.beams) {
      if (!b.active) continue;
      b.t += dt;
      const k = Math.min(1, b.t / b.dur);
      b.mesh.scale.y = b.height * (0.35 + 0.65 * Math.min(1, k * 2.2));
      b.mat.opacity = 0.55 * (1 - k);
      if (k >= 1) {
        b.active = false;
        b.mesh.visible = false;
      }
    }

    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.t += dt;
      const remain = z.dur - z.t;
      if (remain <= 0) {
        this.scene.remove(z.group);
        for (const m of z.mats) m.dispose();
        this.zones.splice(i, 1);
        continue;
      }
      const pulse = 0.55 + 0.3 * Math.sin(z.t * 7);
      const endBlink = remain < 1 ? 0.4 + 0.6 * Math.abs(Math.sin(z.t * 14)) : 1;
      for (const m of z.mats) m.opacity = Math.min(0.9, pulse * endBlink * Math.min(1, z.t * 6));
    }
  }

  clear(): void {
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const b of this.beams) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const z of this.zones) {
      this.scene.remove(z.group);
      for (const m of z.mats) m.dispose();
    }
    this.zones.length = 0;
    this.shakeT = 0;
  }

  // ---------- 对象池 ----------

  private acquireParticle(): Particle | null {
    for (const p of this.particles) if (!p.active) return p;
    if (this.particles.length >= this.quality.maxParticles) return null;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
    const mesh = new THREE.Mesh(this.shardGeo, mat);
    mesh.visible = false;
    this.scene.add(mesh);
    const p: Particle = {
      mesh,
      mat,
      vel: new THREE.Vector3(),
      rot: new THREE.Vector3(),
      life: 0,
      maxLife: 1,
      active: false,
    };
    this.particles.push(p);
    return p;
  }

  private acquireRing(): Ring | null {
    for (const r of this.rings) if (!r.active) return r;
    if (this.rings.length >= 24) return null;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    this.scene.add(mesh);
    const r: Ring = { mesh, mat, t: 0, dur: 0.45, r0: 10, r1: 60, active: false };
    this.rings.push(r);
    return r;
  }

  private acquireBeam(): Beam | null {
    for (const b of this.beams) if (!b.active) return b;
    if (this.beams.length >= 8) return null;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.beamGeo, mat);
    mesh.visible = false;
    this.scene.add(mesh);
    const b: Beam = { mesh, mat, t: 0, dur: 0.7, height: 120, active: false };
    this.beams.push(b);
    return b;
  }
}



"use client";
import React from "react";
import * as THREE from "three";

export type SceneModule = { key: string; label: string; hint: string; color: string };

export const SYSTEM_MODULES: SceneModule[] = [
  { key: "attendance", label: "حضور و غیاب", hint: "ثبت تردد، مرخصی و ماموریت", color: "#38bdf8" },
  { key: "tickets", label: "تیکت و پشتیبانی", hint: "ثبت و پیگیری درخواست‌ها", color: "#f472b6" },
  { key: "messaging", label: "پیام‌رسان", hint: "گفتگوی لحظه‌ای سازمانی", color: "#34d399" },
  { key: "accounting", label: "حسابداری", hint: "اسناد و گزارش‌های مالی", color: "#fbbf24" },
  { key: "assets", label: "اموال و تجهیزات", hint: "ساختمان، اتاق و دارایی‌ها", color: "#a78bfa" },
  { key: "ai", label: "هوش مصنوعی", hint: "دستیار و عامل‌های هوشمند", color: "#22d3ee" },
  { key: "analytics", label: "تحلیل و گزارش", hint: "داشبورد و شاخص‌های عملکرد", color: "#fb923c" },
  { key: "workflow", label: "گردش کار", hint: "فرایندها و تأییدیه‌ها", color: "#60a5fa" },
  { key: "work-log", label: "گزارش کار", hint: "ثبت فعالیت و کارنامه", color: "#4ade80" },
  { key: "biosecurity", label: "پایش امنیت زیستی", hint: "نقشه رویداد و هشدارها", color: "#2dd4bf" },
];

type Props = {
  onLabels?: (items: { key: string; x: number; y: number; z: number; visible: boolean }[]) => void;
  activeKey?: string | null;
  className?: string;
};

/**
 * Three.js hero: a glowing "core" (the ERP) with the system's modules orbiting
 * it on tilted rings, connected by energy lines, over a drifting particle field.
 * Reports projected 2D positions of each module so React can render crisp labels.
 */
export default function ThreeScene({ onLabels, activeKey, className }: Props) {
  const mountRef = React.useRef<HTMLDivElement>(null);
  const activeRef = React.useRef<string | null>(activeKey ?? null);
  const labelsCb = React.useRef(onLabels);
  activeRef.current = activeKey ?? null;
  labelsCb.current = onLabels;

  React.useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return; // WebGL unavailable — the CSS background still shows
    }
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%";

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050b1f, 0.045);
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
    camera.position.set(0, 0.6, 11);

    const root = new THREE.Group();
    scene.add(root);

    // ---- Core -------------------------------------------------------------
    const core = new THREE.Group();
    root.add(core);
    const coreMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.25, 2),
      new THREE.MeshBasicMaterial({ color: 0x2563eb, wireframe: true, transparent: true, opacity: 0.55 })
    );
    const coreInner = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.85, 1),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, wireframe: true, transparent: true, opacity: 0.9 })
    );
    const coreGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 32, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    core.add(coreMesh, coreInner, coreGlow);

    // soft halo sprite
    const haloCanvas = document.createElement("canvas");
    haloCanvas.width = haloCanvas.height = 128;
    const hctx = haloCanvas.getContext("2d")!;
    const grad = hctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(125,211,252,0.9)");
    grad.addColorStop(0.35, "rgba(59,130,246,0.35)");
    grad.addColorStop(1, "rgba(59,130,246,0)");
    hctx.fillStyle = grad;
    hctx.fillRect(0, 0, 128, 128);
    const haloTex = new THREE.CanvasTexture(haloCanvas);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.scale.set(6.5, 6.5, 1);
    core.add(halo);

    // ---- Orbits + modules -------------------------------------------------
    type Node = { key: string; mesh: THREE.Mesh; glow: THREE.Sprite; line: THREE.Line; pivot: THREE.Group; radius: number; speed: number; phase: number; base: THREE.Color };
    const nodes: Node[] = [];
    const orbitMats: THREE.Material[] = [];
    const geoms: THREE.BufferGeometry[] = [];
    const count = SYSTEM_MODULES.length;
    const rings = [3.1, 4.4, 5.7];
    SYSTEM_MODULES.forEach((m, i) => {
      const ringIdx = i % rings.length;
      const radius = rings[ringIdx];
      const pivot = new THREE.Group();
      pivot.rotation.x = (ringIdx - 1) * 0.42 + 0.25;
      pivot.rotation.z = ringIdx * 0.55 - 0.3;
      root.add(pivot);
      const color = new THREE.Color(m.color);
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2, 0),
        new THREE.MeshBasicMaterial({ color })
      );
      const glowMat = new THREE.SpriteMaterial({ map: haloTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 });
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(1.3, 1.3, 1);
      mesh.add(glow);
      pivot.add(mesh);
      const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      geoms.push(lineGeo);
      const lineMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28 });
      orbitMats.push(lineMat);
      const line = new THREE.Line(lineGeo, lineMat);
      line.frustumCulled = false;
      root.add(line);
      nodes.push({ key: m.key, mesh, glow, line, pivot, radius, speed: 0.18 + (ringIdx === 1 ? -0.05 : 0.04) * (ringIdx + 1) * (ringIdx === 1 ? -1 : 1) + (i % 3) * 0.015, phase: (i / count) * Math.PI * 2, base: color });
    });
    // orbit rings
    rings.forEach((r, ringIdx) => {
      const pts: THREE.Vector3[] = [];
      for (let a = 0; a <= 128; a++) { const t = (a / 128) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(t) * r, 0, Math.sin(t) * r)); }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      geoms.push(g);
      const mat = new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.16 });
      orbitMats.push(mat);
      const ring = new THREE.LineLoop(g, mat);
      const pivotRef = nodes.find((n) => n.radius === r)!.pivot;
      pivotRef.add(ring);
    });

    // ---- Particle field ---------------------------------------------------
    const pCount = 900;
    const pos = new Float32Array(pCount * 3);
    const pcol = new Float32Array(pCount * 3);
    const palette = [new THREE.Color("#60a5fa"), new THREE.Color("#a78bfa"), new THREE.Color("#22d3ee"), new THREE.Color("#ffffff")];
    for (let i = 0; i < pCount; i++) {
      const r = 6 + Math.random() * 14;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.7;
      pos[i * 3 + 2] = r * Math.cos(ph);
      const c = palette[(Math.random() * palette.length) | 0];
      pcol[i * 3] = c.r; pcol[i * 3 + 1] = c.g; pcol[i * 3 + 2] = c.b;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute("color", new THREE.BufferAttribute(pcol, 3));
    const pMat = new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
    const points = new THREE.Points(pGeo, pMat);
    scene.add(points);

    // ---- Data pulses travelling core -> node -------------------------------
    const pulseGeo = new THREE.SphereGeometry(0.05, 8, 8);
    geoms.push(pulseGeo);
    const pulses = nodes.map((n) => {
      const m = new THREE.Mesh(pulseGeo, new THREE.MeshBasicMaterial({ color: n.base, transparent: true, opacity: 0.95 }));
      root.add(m);
      return { m, t: Math.random() };
    });

    // ---- Sizing / interaction ---------------------------------------------
    let w = 1, h = 1;
    const resize = () => {
      w = mount.clientWidth || 1; h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = w / h < 0.9 ? 15 : 11;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    const target = { x: 0, y: 0 };
    const cur = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      const r = mount.getBoundingClientRect();
      target.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
      target.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    window.addEventListener("pointermove", onMove);

    let raf = 0;
    let visible = true;
    const onVis = () => { visible = !document.hidden; if (visible) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    document.addEventListener("visibilitychange", onVis);

    const tmp = new THREE.Vector3();
    let last = performance.now();
    let time = 0;
    let frame = 0;

    const tick = (now: number) => {
      if (!visible) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      time += reduceMotion ? 0 : dt;
      frame++;

      cur.x += (target.x - cur.x) * 0.05;
      cur.y += (target.y - cur.y) * 0.05;
      root.rotation.y = time * 0.07 + cur.x * 0.35;
      root.rotation.x = cur.y * 0.18;
      points.rotation.y = -time * 0.02;
      core.rotation.y = time * 0.35;
      core.rotation.x = time * 0.22;
      coreInner.rotation.y = -time * 0.8;
      const pulse = 1 + Math.sin(time * 2) * 0.06;
      coreGlow.scale.setScalar(pulse);
      halo.scale.setScalar(6.2 + Math.sin(time * 1.6) * 0.35);

      const active = activeRef.current;
      const labels: { key: string; x: number; y: number; z: number; visible: boolean }[] = [];
      nodes.forEach((n, i) => {
        const a = n.phase + time * n.speed;
        n.mesh.position.set(Math.cos(a) * n.radius, 0, Math.sin(a) * n.radius);
        n.mesh.rotation.x += dt * 1.2; n.mesh.rotation.y += dt * 0.9;
        const isActive = active === n.key;
        const s = isActive ? 1.9 : 1;
        n.mesh.scale.lerp(tmp.set(s, s, s), 0.12);
        (n.line.material as THREE.LineBasicMaterial).opacity += ((isActive ? 0.85 : 0.22) - (n.line.material as THREE.LineBasicMaterial).opacity) * 0.1;

        const world = n.mesh.getWorldPosition(new THREE.Vector3());
        const attr = n.line.geometry.getAttribute("position") as THREE.BufferAttribute;
        attr.setXYZ(0, 0, 0, 0); attr.setXYZ(1, world.x, world.y, world.z);
        // line lives in root space (root has rotation) -> convert world -> root local
        root.worldToLocal(tmp.copy(world)); attr.setXYZ(1, tmp.x, tmp.y, tmp.z);
        attr.needsUpdate = true;

        const pl = pulses[i];
        pl.t = (pl.t + dt * (0.25 + (i % 4) * 0.05)) % 1;
        pl.m.position.set(tmp.x * pl.t, tmp.y * pl.t, tmp.z * pl.t);
        (pl.m.material as THREE.MeshBasicMaterial).opacity = Math.sin(pl.t * Math.PI);

        if (frame % 2 === 0 || isActive) {
          const p = world.clone().project(camera);
          labels.push({ key: n.key, x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, z: p.z, visible: p.z < 1 });
        }
      });
      if (labels.length === nodes.length) labelsCb.current?.(labels);

      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      ro.disconnect();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose()); else mat?.dispose?.();
      });
      geoms.forEach((g) => g.dispose());
      orbitMats.forEach((m) => m.dispose());
      haloTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mountRef} className={className} aria-hidden="true" />;
}

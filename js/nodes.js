/* ==========================================================================
   nodes.js — interactive glowing nodes: raycast hover highlight,
   HTML label follow, info-card population on click.
   ========================================================================== */

import * as THREE from 'three';

/** Soft radial sprite texture (glow halo around each node). */
function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.14)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNodes(cfg) {
  const group = new THREE.Group();
  group.name = 'nodes';
  const glowTex = makeGlowTexture();
  const pickTargets = []; // meshes for the raycaster
  const items = [];

  for (const n of cfg.nodes) {
    const pos = n.orbit
      ? new THREE.Vector3(
          Math.cos(n.orbit.angle) * n.orbit.radius,
          n.orbit.y ?? 0,
          Math.sin(n.orbit.angle) * n.orbit.radius
        )
      : new THREE.Vector3(...n.position);

    const color = new THREE.Color(n.color);

    // bright core
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 24, 24),
      new THREE.MeshBasicMaterial({ color })
    );
    core.position.copy(pos);
    core.userData.node = n;
    core.userData.baseScale = 1;

    // wide additive halo (reads beautifully through bloom)
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.85,
      })
    );
    halo.position.copy(pos);
    halo.scale.setScalar(1.7);

    // invisible but raycastable hit proxy (bigger = easier to tap on mobile)
    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 12, 12),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.copy(pos);
    hit.userData.node = n;
    hit.userData.core = core;
    hit.userData.halo = halo;

    group.add(core, halo, hit);
    pickTargets.push(hit);
    items.push({ data: n, core, halo, hit, baseHalo: 1.7, hover: 0 });
  }

  group.tick = (t) => {
    for (const it of items) {
      // ease hover amount toward target
      const target = it.hover;
      it.hoverAmt = it.hoverAmt ?? 0;
      it.hoverAmt += (target - it.hoverAmt) * 0.15;
      const s = 1 + it.hoverAmt * 0.55;
      it.core.scale.setScalar(s);
      it.halo.scale.setScalar(it.baseHalo * (1 + it.hoverAmt * 0.7));
      it.halo.material.opacity = 0.85 + it.hoverAmt * 0.15;
      // gentle breathing even when idle
      it.halo.scale.multiplyScalar(1 + Math.sin(t * 2.0 + it.data.id.length) * 0.04);
    }
  };

  return { group, pickTargets, items };
}

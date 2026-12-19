/* ==========================================================================
   cameraRig.js — smooth eased camera transitions (fly-to-node, reset)
   layered on top of OrbitControls damping.
   ========================================================================== */

import * as THREE from 'three';

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class CameraRig {
  constructor(camera, controls) {
    this.camera = camera;
    this.controls = controls;
    this.anim = null;

    // any manual drag cancels an in-flight transition (feels natural)
    controls.addEventListener('start', () => { this.anim = null; });
  }

  /**
   * Fly to a world-space target.
   * @param {THREE.Vector3} lookAt      point to orbit around
   * @param {THREE.Vector3} [approach]  direction hint for camera position
   * @param {number} [distance]         how far to sit from the target
   */
  flyTo(lookAt, approach = null, distance = 4.5, duration = 1500) {
    const fromPos = this.camera.position.clone();
    const fromTarget = this.controls.target.clone();

    // choose an approach direction: hinted, else keep current view vector
    const dir = approach
      ? approach.clone().normalize()
      : fromPos.clone().sub(fromTarget).normalize();
    if (dir.lengthSq() < 1e-6) dir.set(0, 0.4, 1).normalize();

    const toPos = lookAt.clone().addScaledVector(dir, distance);
    toPos.y = Math.max(toPos.y, lookAt.y + 1.1); // never dive under the disc

    this.anim = {
      t0: performance.now(),
      duration,
      fromPos,
      toPos,
      fromTarget: fromTarget.clone(),
      toTarget: lookAt.clone(),
    };
  }

  reset(startPos, startTarget, duration = 1300) {
    this.flyTo(
      new THREE.Vector3(...startTarget),
      new THREE.Vector3(...startPos).sub(new THREE.Vector3(...startTarget)),
      new THREE.Vector3(...startPos).distanceTo(new THREE.Vector3(...startTarget)),
      duration
    );
  }

  update() {
    const a = this.anim;
    if (!a) return;

    const raw = Math.min((performance.now() - a.t0) / a.duration, 1);
    const k = easeInOutCubic(raw);

    this.camera.position.lerpVectors(a.fromPos, a.toPos, k);
    this.controls.target.lerpVectors(a.fromTarget, a.toTarget, k);

    if (raw >= 1) this.anim = null;
  }
}

import { MathUtils, PerspectiveCamera } from 'three';

const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class WalkControls {
  readonly camera = new PerspectiveCamera(70, 1, .035, 100);
  active = false;
  private keys = new Set<string>();
  private frame = 0;
  private lastTime = 0;
  private drag?: { id: number; x: number; y: number; yaw: number; pitch: number };
  private dragged = false;

  constructor(private canvas: HTMLCanvasElement, private redraw: () => void) {
    this.camera.rotation.order = 'YXZ';
    canvas.addEventListener('keydown', event => {
      if (!this.active || event.metaKey || event.ctrlKey || event.altKey || !movement.has(event.code)) return;
      event.preventDefault();
      this.keys.add(event.code);
      if (!this.frame) {
        this.lastTime = performance.now();
        this.frame = requestAnimationFrame(this.step);
      }
    });
    canvas.addEventListener('keyup', event => this.keys.delete(event.code));
    canvas.addEventListener('blur', () => this.stop());
    window.addEventListener('blur', () => this.stop());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); });
    canvas.addEventListener('pointerdown', event => {
      if (!this.active || event.button !== 0 || !event.isPrimary) return;
      canvas.focus({ preventScroll: true });
      this.dragged = false;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
        yaw: this.camera.rotation.y, pitch: this.camera.rotation.x };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!this.drag || event.pointerId !== this.drag.id) return;
      const dx = event.clientX - this.drag.x;
      const dy = event.clientY - this.drag.y;
      if (!this.dragged && Math.hypot(dx, dy) < 4) return;
      this.dragged = true;
      this.camera.rotation.y = this.drag.yaw - dx * .005;
      this.camera.rotation.x = MathUtils.clamp(this.drag.pitch - dy * .005, -1.45, 1.45);
      this.redraw();
    });
    canvas.addEventListener('lostpointercapture', () => { this.drag = undefined; });
    canvas.addEventListener('click', event => {
      if (this.active && this.dragged) event.stopImmediatePropagation();
    }, true);
  }

  placeAt(z: number, pitch: number) {
    this.camera.position.set(0, 1.24, z);
    this.camera.rotation.set(pitch, 0, 0, 'YXZ');
  }

  stop() {
    this.keys.clear();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.drag && this.canvas.hasPointerCapture(this.drag.id)) this.canvas.releasePointerCapture(this.drag.id);
    this.drag = undefined;
  }

  private step = (now: number) => {
    this.frame = 0;
    if (!this.keys.size || !this.active) return;
    const dt = Math.min((now - this.lastTime) / 1000, .05);
    this.lastTime = now;
    const key = (code: string) => Number(this.keys.has(code));
    const forward = Number(this.keys.has('KeyW') || this.keys.has('ArrowUp')) - Number(this.keys.has('KeyS') || this.keys.has('ArrowDown'));
    const side = key('KeyD') - key('KeyA');
    this.camera.rotation.y += (key('ArrowLeft') - key('ArrowRight')) * dt * 1.7;
    const yaw = this.camera.rotation.y;
    const speed = 2.5 * dt / Math.max(1, Math.hypot(forward, side));
    const pos = this.camera.position;
    pos.x += (side * Math.cos(yaw) - forward * Math.sin(yaw)) * speed;
    pos.z -= (forward * Math.cos(yaw) + side * Math.sin(yaw)) * speed;
    const radius = Math.hypot(pos.x, pos.z - 4);
    if (radius > 10.2) {
      pos.x *= 10.2 / radius;
      pos.z = 4 + (pos.z - 4) * 10.2 / radius;
    }
    this.redraw();
    this.frame = requestAnimationFrame(this.step);
  };
}

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { beaconGeometry, installObservatory, silhouetteFor } from './observatory';
import { attentionMark } from './types';
import { WalkControls } from './navigation';
import { neighbors, type NeighborhoodNode } from './neighborhoods';
import { agentSculpture, sculptureModel } from './sculptures';

type Marker = { position: THREE.Vector3; label: HTMLElement; cellWidth?: number };
export interface SceneNode extends NeighborhoodNode {
  kind: 'agent' | 'chat' | 'group';
  state?: string;
  attention?: string;
}
export type Layout = 'front' | 'around';

export class SpatialScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private overview = new THREE.OrthographicCamera(-8, 8, 5, -5, .1, 100);
  private walk: WalkControls;
  private layout: Layout = 'front';
  private origin?: THREE.Mesh;
  private width = 0;
  private height = 0;
  private objects = new THREE.Group();
  private picks: THREE.InstancedMesh[] = [];
  private hoverLabels = new Map<string, HTMLElement>();
  private hovered: HTMLElement | undefined;
  private markers: Marker[] = [];
  private ray = new THREE.Raycaster();
  private resize: ResizeObserver;
  private contactShadow: THREE.CanvasTexture;

  constructor(private host: HTMLElement, private labels: HTMLElement, private select: (id: string) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = .82;
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('aria-label', 'Навигация по обсерватории');
    canvas.setAttribute('aria-describedby', 'map-hint');
    this.walk = new WalkControls(canvas, () => this.draw());
    host.prepend(canvas);
    const environment = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = generator.fromScene(environment, .04).texture;
    this.scene.environmentIntensity = .32;
    environment.dispose();
    generator.dispose();
    const shadow = document.createElement('canvas');
    shadow.width = shadow.height = 64;
    const ctx = shadow.getContext('2d')!;
    const shade = ctx.createRadialGradient(32, 32, 10, 32, 32, 32);
    shade.addColorStop(0, 'rgba(0,0,0,.76)');
    shade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 64, 64);
    this.contactShadow = new THREE.CanvasTexture(shadow);
    this.overview.position.set(0, 11, 16);
    this.overview.lookAt(0, .45, 0);
    this.overview.updateMatrixWorld();
    installObservatory(this.scene);
    this.scene.add(this.objects);
    const picked = (event: PointerEvent | MouseEvent) => {
      const bounds = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
      this.ray.setFromCamera(pointer, this.walk.active ? this.walk.camera : this.overview);
      const hit = this.ray.intersectObjects(this.picks, false)[0];
      if (hit?.instanceId !== undefined) return hit.object.userData.ids[hit.instanceId] as string;
    };
    const hover = (id?: string) => {
      this.hovered?.classList.remove('hovered');
      this.hovered = id ? this.hoverLabels.get(id) : undefined;
      this.hovered?.classList.add('hovered');
      canvas.style.cursor = id ? 'pointer' : '';
    };
    canvas.addEventListener('pointermove', event => hover(picked(event)));
    canvas.addEventListener('pointerleave', () => hover());
    canvas.addEventListener('click', event => {
      const id = picked(event);
      if (id) this.select(id);
    });
    host.addEventListener('click', () => {
      if (this.walk.active) canvas.focus({ preventScroll: true });
    });
    this.resize = new ResizeObserver(() => this.draw());
    this.resize.observe(host);
  }

  setWalk(active: boolean) {
    const canvas = this.renderer.domElement;
    this.walk.stop();
    this.walk.active = active;
    this.host.classList.toggle('walking', active);
    canvas.tabIndex = active ? 0 : -1;
    canvas.setAttribute('aria-hidden', String(!active));
    if (active) {
      this.placeViewer();
      canvas.focus({ preventScroll: true });
    }
    this.draw();
  }

  private frontViewZ() {
    const aspect = this.host.clientWidth / Math.max(1, this.host.clientHeight);
    return Math.max(5.4, 1.5 + 6.5 / (Math.tan(THREE.MathUtils.degToRad(this.walk.camera.fov / 2)) * aspect));
  }

  private placeViewer() {
    if (this.layout === 'front') this.walk.placeAt(this.frontViewZ(), .09);
    else this.walk.placeAt(0, -.22);
  }

  show(nodes: SceneNode[], selected: string | null, layout: Layout) {
    const layoutChanged = layout !== this.layout;
    this.layout = layout;
    if (layoutChanged) this.width = 0;
    if (this.walk.active && layoutChanged) this.placeViewer();
    for (const object of this.objects.children) {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        object.material.dispose();
      }
    }
    this.objects.clear();
    this.labels.replaceChildren();
    this.hoverLabels.clear();
    this.hovered = undefined;
    this.markers = [];
    this.picks = [];
    if (!nodes.length) { this.draw(); return; }

    const front = layout === 'front';
    const originZ = front ? this.frontViewZ() : 0;
    const origin = new THREE.Mesh(new THREE.CylinderGeometry(.27, .43, .16, 32), new THREE.MeshStandardMaterial({ color: 0xa8c5bc }));
    this.origin = origin;
    origin.position.set(0, .08, originZ);
    this.objects.add(origin);
    const hub = document.createElement('span');
    hub.className = 'hub-label';
    hub.textContent = 'Вы';
    this.labels.append(hub);
    this.markers.push({ position: new THREE.Vector3(0, 0, originZ + .4), label: hub });

    const columns = Math.ceil(Math.sqrt(nodes.length * 2));
    const rows = Math.ceil(nodes.length / columns);
    const tread = Math.min(1.65, 5.6 / rows);
    const spacing = Math.min(2.15, 11.4 / Math.min(nodes.length, columns));
    const frontZ = rows === 1 ? -1.65 : .45;
    const gaps = Math.max(1, rows - 1);
    const rise = Math.min(1.45, 5.05 / gaps);
    const rowHeight = (row: number) => .18 + row * rise * (.7 + .3 * row / gaps);
    const rings = Math.max(1, Math.ceil((Math.sqrt(1 + nodes.length) - 1) / 2));
    const size = front ? Math.min(.72, spacing * .41, tread * .41) : Math.min(.8, 1.1 / rings);
    if (front) {
      const tiers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0x354951, roughness: .85, metalness: .14 }), rows);
      const step = new THREE.Object3D();
      for (let row = 0; row < rows; row++) {
        const height = rowHeight(row);
        step.scale.set(spacing * Math.min(columns, nodes.length) + .5, height, tread);
        step.position.set(0, height / 2 - .055, frontZ - row * tread);
        step.updateMatrix();
        tiers.setMatrixAt(row, step.matrix);
      }
      this.objects.add(tiers);
    }
    const seats: { x: number; y: number; z: number }[] = [];
    if (front) {
      const usedColumns = Math.min(columns, nodes.length);
      const backCount = nodes.length - (rows - 1) * usedColumns;
      const backStart = Math.floor((usedColumns - backCount) / 2);
      for (let col = 0; col < usedColumns; col++) {
        const count = col >= backStart && col < backStart + backCount ? rows : rows - 1;
        for (let i = 0; i < count; i++) {
          const row = col % 2 ? count - i - 1 : i;
          seats.push({ x: (col - (usedColumns - 1) / 2) * spacing, y: rowHeight(row) - .055, z: frontZ - row * tread });
        }
      }
    } else {
      const circularSeats = nodes.map((_, index) => {
        const ring = Math.min(rings, Math.floor((1 + Math.sqrt(1 + index)) / 2));
        const start = 4 * ring * (ring - 1);
        const count = Math.min(8 * ring, nodes.length - start);
        const angle = ((index - start) / count + (ring % 2 ? 0 : .5 / count)) * Math.PI * 2;
        return { angle, x: Math.sin(angle) * 5.3 * ring / rings, y: 0, z: -Math.cos(angle) * 3.9 * ring / rings };
      });
      seats.push(...circularSeats.sort((a, b) => a.angle - b.angle));
    }
    const placed = neighbors(nodes).map(({ node, neighborhood }, i) => ({
      node, neighborhood, ...seats[i], silhouette: node.kind === 'agent' ? agentSculpture(node.id) : silhouetteFor(node.kind),
    }));

    const matrix = new THREE.Object3D();
    const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.7, 2.4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.contactShadow, transparent: true, depthWrite: false }), placed.length);
    const bases = new THREE.InstancedMesh(new THREE.CylinderGeometry(.86, .91, .15, 32),
      new THREE.MeshStandardMaterial({ roughness: .72, metalness: .18 }), placed.length);
    const palette = [0x55766e, 0x596a84, 0x806f56, 0x71647a, 0x697a54, 0x875f59];
    const colors = new Map<string, THREE.Color>();
    placed.forEach(({x, y, z, neighborhood}, index) => {
      if (!colors.has(neighborhood)) {
        let hash = 0;
        for (const char of neighborhood) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
        colors.set(neighborhood, new THREE.Color(palette[hash % palette.length]));
      }
      bases.setColorAt(index, colors.get(neighborhood)!);
      matrix.scale.setScalar(size);
      matrix.position.set(x, y + size * .075, z);
      matrix.updateMatrix();
      bases.setMatrixAt(index, matrix.matrix);
      matrix.position.set(x + size * .13, front ? y + .004 : -.041, z - size * .06);
      matrix.updateMatrix();
      shadows.setMatrixAt(index, matrix.matrix);
    });
    bases.userData.ids = placed.map(entry => entry.node.id);
    this.objects.add(shadows, bases);
    this.picks.push(bases);
    for (const silhouette of new Set(placed.map(entry => entry.silhouette))) {
      const entries = placed.filter(entry => entry.silhouette === silhouette);
      const kind = entries[0].node.kind;
      const { geometry, color } = kind === 'agent' ? sculptureModel(silhouette) : {
        geometry: beaconGeometry(silhouette), color: kind === 'chat' ? 0x678d89 : 0x898f89,
      };
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
        color,
        roughness: .54, metalness: .32, vertexColors: geometry.hasAttribute('color'),
      }), entries.length);
      mesh.userData.ids = entries.map(entry => entry.node.id);
      entries.forEach(({node, x, y, z}, index) => {
        const active = node.id === selected;
        matrix.position.set(x, y + size * .79, z);
        matrix.scale.setScalar(size);
        matrix.rotation.y = .15;
        matrix.updateMatrix();
        mesh.setMatrixAt(index, matrix.matrix);
        if (active) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(size * .99, size * .055, 6, 40),
            new THREE.MeshBasicMaterial({ color: 0xf5fffa }));
          ring.rotation.x = Math.PI / 2;
          ring.position.set(x, y + .04, z);
          this.objects.add(ring);
        }
        const label = document.createElement('button');
        label.type = 'button';
        label.tabIndex = -1;
        label.className = 'node-label' + (active ? ' selected' : '');
        label.dataset.silhouette = silhouette;
        if (front) label.classList.add('tier-label');
        else if (nodes.length > 12 && node.kind !== 'group') label.classList.add('compact');
        label.textContent = label.title = node.title || 'Без названия';
        label.addEventListener('click', () => this.select(node.id));
        this.labels.append(label);
        const attention = node.attention ?? attentionMark(node.state);
        if (attention) {
          const reason = attention === '?' ? 'Ждёт ответа' : attention === '!' ? 'Нужно разрешение' : 'Нужны ответ и разрешение';
          if (front) {
            const mark = document.createElement('span');
            mark.className = 'attention-mark';
            mark.dataset.mark = attention;
            label.prepend(mark);
            label.title = label.ariaLabel = node.title + ': ' + reason;
          } else {
            const mark = document.createElement('button');
            mark.type = 'button';
            mark.tabIndex = -1;
            mark.className = 'attention-mark';
            mark.textContent = attention;
            mark.title = mark.ariaLabel = node.title + ': ' + reason;
            mark.addEventListener('click', () => this.select(node.id));
            this.labels.append(mark);
            this.markers.push({ position: new THREE.Vector3(x, y + size * 1.65, z), label: mark });
          }
        }
        this.hoverLabels.set(node.id, label);
        this.markers.push({ position: new THREE.Vector3(x, y, z + size * .85), label, cellWidth: front ? spacing : undefined });
      });
      this.objects.add(mesh);
      this.picks.push(mesh);
    }
    this.draw();
  }

  private draw() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    if (this.width !== width || this.height !== height) {
      this.width = width;
      this.height = height;
      const ratio = width / height;
      const front = this.layout === 'front';
      const halfHeight = Math.max(front ? 5.25 : 3.95, 7.25 / ratio);
      this.overview.lookAt(0, front ? 2.2 : .45, 0);
      this.overview.left = -halfHeight * ratio;
      this.overview.right = halfHeight * ratio;
      this.overview.top = halfHeight;
      this.overview.bottom = -halfHeight;
      this.overview.updateProjectionMatrix();
      this.walk.camera.aspect = ratio;
      this.walk.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height, false);
    }
    const camera = this.walk.active ? this.walk.camera : this.overview;
    if (this.origin) this.origin.visible = !this.walk.active;
    this.renderer.render(this.scene, camera);
    for (const {position, label, cellWidth} of this.markers) {
      const point = position.clone().project(camera);
      label.hidden = point.z < -1 || point.z > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
      if (label.hidden) continue;
      if (cellWidth) {
        const depth = this.walk.active ? -position.clone().applyMatrix4(camera.matrixWorldInverse).z : 1;
        const pixels = cellWidth * width * camera.projectionMatrix.elements[0] / (2 * depth);
        label.style.maxWidth = Math.min(164, Math.max(1, pixels - 4)) + 'px';
      }
      label.style.left = ((point.x + 1) * width / 2) + 'px';
      label.style.top = ((1 - point.y) * height / 2) + 'px';
    }
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const families = ['fold', 'portal', 'stones', 'cleft', 'crescent', 'oculus'] as const;

export function silhouetteFor(kind: 'agent' | 'chat' | 'group', projectKey?: string): string {
  if (kind !== 'agent') return kind;
  const key = projectKey?.trim().normalize();
  if (!key) return 'pebble';
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const seed = hash >>> 0;
  return families[seed % families.length] + ':' + (Math.floor(seed / families.length) % 4);
}

function stone(width: number, height: number, depth: number, x: number, y: number, tilt = 0) {
  return new THREE.SphereGeometry(1, 28, 18)
    .scale(width / 2, height / 2, depth / 2).rotateZ(tilt).translate(x, y, 0);
}

function clay(shape: THREE.Shape, thickness: number) {
  return new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: true, bevelSize: .055, bevelThickness: .065,
    bevelSegments: 4, curveSegments: 16, steps: 1,
  }).translate(0, 0, -thickness / 2);
}

function fin(lean: number, thickness: number) {
  const profile = new THREE.Shape();
  profile.moveTo(-.26, -.56);
  profile.bezierCurveTo(-.4, -.18, -.36 + lean, .32, .05 + lean, .63);
  profile.bezierCurveTo(.14 + lean, .72, .17 + lean, .63, .12 + lean, .47);
  profile.bezierCurveTo(.01 + lean, .18, .32, -.14, .26, -.52);
  profile.quadraticCurveTo(.2, -.63, -.26, -.56);
  return clay(profile, thickness);
}

function portal(offset: number, open: boolean) {
  const arch = new THREE.Shape();
  arch.moveTo(-.54, -.55);
  arch.bezierCurveTo(-.58, -.02, -.48 + offset, .58, offset, .62);
  arch.bezierCurveTo(.39 + offset, .67, .52, .17, .53, -.54);
  if (open) {
    arch.lineTo(.28, -.54);
    arch.bezierCurveTo(.31, .39, -.23 + offset, .55, -.27, -.55);
  } else {
    const hole = new THREE.Path();
    hole.absellipse(offset * .75, .14, .23, .26, 0, Math.PI * 2, false, -.25);
    arch.holes.push(hole);
  }
  arch.closePath();
  return clay(arch, .28);
}

function crescent(offset: number) {
  const shape = new THREE.Shape();
  shape.moveTo(.19 + offset, .6);
  shape.bezierCurveTo(-.85, .37, -.71, -.69, .08, -.62);
  shape.quadraticCurveTo(.39, -.6, .49, -.34);
  shape.bezierCurveTo(-.22, -.46, -.36, .18, .19 + offset, .6);
  return clay(shape, .32);
}

export function beaconGeometry(silhouette: string): THREE.BufferGeometry {
  const [family, variant] = silhouette.split(':');
  const index = Number(variant ?? 0);
  const offset = (index % 2) * .22 - .08;
  let pieces: THREE.BufferGeometry[];
  switch (family) {
    case 'fold':
      pieces = [fin(offset, .34), fin(-.08, .21).scale(.61, .7, 1).rotateY(.55).translate(.31, -.17, .03)];
      break;
    case 'portal':
    case 'oculus':
      pieces = [portal(offset, family === 'portal')];
      break;
    case 'stones':
      pieces = [
        stone(1.03, .55, .72, -.03, -.39, -.07),
        stone(.8, .47, .6, .06, .03, -.19),
        stone(.58, .47, .5, offset, .42, .26),
      ];
      break;
    case 'cleft':
      pieces = [fin(-.18, .33).scale(.73, .79, 1).translate(-.27, -.12, .04),
        fin(.19 + offset, .28).scale(.78, 1, 1).translate(.18, 0, -.08)];
      break;
    case 'crescent':
      pieces = [crescent(offset)];
      break;
    case 'group':
      pieces = [-1, 0, 1].map(side => stone(.4, side === 0 ? 1.28 : .87, .49,
        side * .36, side === 0 ? 0 : -.19, -side * .28).translate(0, 0, side === 0 ? -.15 : .1));
      break;
    case 'chat': {
      const lip = [[0, -.62], [.22, -.62], [.32, -.52], [.51, -.26], [.56, .04], [.48, .29],
        [.3, .57], [.25, .62], [.19, .6], [.2, .51], [.28, .34], [.29, .23], [.2, .13], [0, .1]];
      pieces = [new THREE.LatheGeometry(lip.map(([radius, y]) => new THREE.Vector2(radius, y)), 40)];
      break;
    }
    case 'pebble':
      pieces = [stone(.91, 1.23, .78, 0, 0, -.13)];
      break;
    default:
      throw new Error('Unknown beacon silhouette: ' + silhouette);
  }
  const geometry = mergeGeometries(pieces.map(part => part.index ? part.toNonIndexed() : part));
  if (!geometry) throw new Error('Could not merge beacon silhouette: ' + silhouette);
  if (index >= 2) geometry.rotateY(Math.PI);
  geometry.rotateX(-.18);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const size = 1.28 / (bounds.max.y - bounds.min.y);
  const center = bounds.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z).scale(size, size, size);
  geometry.computeBoundingSphere();
  return geometry;
}

function galleryBand(inner: number, outer: number, bottom: number, top: number, from: number, to: number) {
  const ring = new THREE.Shape();
  ring.absarc(0, 0, outer, from, to, false);
  ring.absarc(0, 0, inner, to, from, true);
  ring.closePath();
  return new THREE.ExtrudeGeometry(ring, {
    depth: top - bottom, bevelEnabled: false, curveSegments: Math.ceil((to - from) * 16),
  }).rotateX(-Math.PI / 2).translate(0, bottom, 4);
}

export function installObservatory(scene: THREE.Scene): void {
  const gallery = new THREE.Group();
  gallery.name = 'Observatory';
  const slate = new THREE.MeshStandardMaterial({ color: 0x22313e, roughness: .94, metalness: 0, envMapIntensity: .13 });
  const wall = new THREE.MeshStandardMaterial({ color: 0x243947, roughness: .84, metalness: 0, envMapIntensity: .22 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x3b5360, roughness: .74, metalness: .08, envMapIntensity: .25 });
  const cove = new THREE.MeshBasicMaterial({ color: 0x73999b });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), slate);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.055;
  gallery.add(floor);
  const from = Math.PI * .14;
  const to = Math.PI - from;
  const panels = [];
  for (let i = 0; i < 17; i++) {
    const start = from + (to - from) * i / 17;
    const end = from + (to - from) * (i + 1) / 17;
    panels.push(galleryBand(10.6, 10.95, .05, 2.35, start + .001, end - .001));
  }
  const masonry = mergeGeometries(panels);
  if (!masonry) throw new Error('Could not merge observatory gallery panels');
  gallery.add(new THREE.Mesh(masonry, wall));
  gallery.add(new THREE.Mesh(galleryBand(10.53, 11.02, 2.35, 2.43, from, to), trim));
  gallery.add(new THREE.Mesh(galleryBand(10.57, 10.9, 2.29, 2.32, from, to), cove));
  gallery.add(new THREE.Mesh(galleryBand(10.45, 10.96, -.055, .13, from, to), trim));
  scene.background = new THREE.Color(0x16232e);
  const sky = new THREE.HemisphereLight(0xcbdbeb, 0x536267, .83);
  const key = new THREE.DirectionalLight(0xffe4c9, 2.35);
  key.position.set(-5, 8, 5);
  const rim = new THREE.DirectionalLight(0x94d8cc, 1.65);
  rim.position.set(4, 4, -6);
  const wash = new THREE.PointLight(0x93dbcf, 72, 22, 2);
  wash.position.set(-4.6, 3.2, -4.7);
  gallery.add(sky, key, rim, wash);
  scene.add(gallery);
}

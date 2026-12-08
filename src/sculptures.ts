/// <reference types="vite/client" />
import { Mesh, type BufferGeometry } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import bust from './sculptures/bust.obj?raw';
import elephant from './sculptures/elephant.obj?raw';
import horse from './sculptures/horse.obj?raw';
import whale from './sculptures/whale.obj?raw';

const collection = [
  { name: 'bust', source: bust, color: 0xe5d9bc },
  { name: 'elephant', source: elephant, color: 0xc88b5e },
  { name: 'horse', source: horse, color: 0xc2a77a },
  { name: 'whale', source: whale, color: 0x76ac9e },
];
const originals = new Map<string, BufferGeometry>();

export function agentSculpture(id: string) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return collection[(hash >>> 0) % collection.length].name;
}

export function sculptureModel(name: string) {
  const artwork = collection.find(entry => entry.name === name);
  if (!artwork) throw new Error('Unknown sculpture: ' + name);
  let geometry = originals.get(name);
  if (!geometry) {
    const [mesh] = new OBJLoader().parse(artwork.source).children;
    if (!(mesh instanceof Mesh)) throw new Error('Missing sculpture mesh: ' + name);
    mesh.material.dispose();
    geometry = mesh.geometry as BufferGeometry;
    originals.set(name, geometry);
  }
  return { geometry: geometry.clone(), color: artwork.color };
}

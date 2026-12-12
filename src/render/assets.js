import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Vite fingerprints the files. There is no decoder CDN or fetch from the game loop.
export const models = {
  coupe: new URL('../assets/coupe.glb', import.meta.url),
  fleet: new URL('../assets/fleet.glb', import.meta.url),
  fixtures: new URL('../assets/fixtures.glb', import.meta.url)
};

export function vehicleLoader() {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

const images = ['aggregate', 'barrier', 'directions', 'plate', 'probe', 'city', 'fuji', 'glass', 'neon', 'trees'];

export async function loadAssets() {
  const gltf = vehicleLoader();
  const loader = new THREE.TextureLoader();
  const assets = {};

  const geometry = Object.entries(models).map(async ([name, url]) => {
    try {
      const { scene } = await gltf.loadAsync(url.href);
      scene.traverse(node => {
        if (node.material?.isMeshBasicMaterial) node.material.toneMapped = false;
      });
      assets[name] = scene;
    } catch (err) {
      // Collisions and the road are independent of the visual models.
      console.warn(`Couldn't load ${name}; using simplified scenery or vehicles.`, err);
    }
  });
  const maps = images.map(async name => {
    const url = new URL(`../assets/${name}.webp`, import.meta.url);
    let map;
    try {
      map = await loader.loadAsync(url.href);
    } catch (err) {
      console.warn(`Couldn't load ${name} texture.`, err);
      const pixel = name === 'aggregate' ? [128, 128, 128, 255] : [35, 45, 80, name === 'trees' ? 0 : 255];
      map = new THREE.DataTexture(new Uint8Array(pixel), 1, 1);
      map.needsUpdate = true;
    }
    if (name !== 'aggregate') map.colorSpace = THREE.SRGBColorSpace;
    if (['aggregate', 'glass', 'barrier'].includes(name)) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
    }
    if (name === 'probe') map.mapping = THREE.EquirectangularReflectionMapping;
    assets[name] = map;
  });
  await Promise.all([...geometry, ...maps]);
  return assets;
}

// The same falloff is used by the headlights, lamp halos, tail lights and fireflies.
const side = 96;
const pixels = new Uint8Array(side * side * 4);
for (let y = 0; y < side; y++) {
  for (let x = 0; x < side; x++) {
    const i = (y * side + x) * 4;
    const r = Math.hypot(2 * (x + 0.5) / side - 1, 2 * (y + 0.5) / side - 1);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    pixels[i + 3] = 255 * Math.max(0, 1 - r) ** 2 / (1 + 14 * r * r);
  }
}
export const glow = new THREE.DataTexture(pixels, side, side);
glow.magFilter = glow.minFilter = THREE.LinearFilter;
glow.needsUpdate = true;

export function halo(color, size, opacity = 1) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glow, color, opacity, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false
  }));
  sprite.scale.set(size, size, 1);
  return sprite;
}

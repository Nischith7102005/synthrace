// Node loader hooks: let the game's `import cover from './x.webp'` resolve to a
// data URI instead of failing in the headless probes.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
export async function resolve(specifier, context, nextResolve) {
  // Everything three-related goes through one shimmed module so the probe can
  // swap out WebGLRenderer without touching game code.
  if (specifier === 'three' || specifier === 'three/addons/' || specifier.startsWith('three/addons/')) {
    return nextResolve(specifier, context);
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (/\.(webp|png|jpg|svg|mp3)$/.test(url)) {
    const file = new URL(url);
    const data = readFileSync(file);
    const type = url.endsWith('.svg') ? 'image/svg+xml' : url.endsWith('.webp') ? 'image/webp' : 'application/octet-stream';
    const source = `export default "data:${type};base64,${data.toString('base64')}";`;
    return { format: 'module', source, shortCircuit: true };
  }
  return nextLoad(url, context);
}

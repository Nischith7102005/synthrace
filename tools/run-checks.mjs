// One entry point for the headless QA suite. Each check stubs the DOM it needs
// and drives the real modules (no GPU, no browser):
//
//   npm run check
//
import { spawnSync } from 'node:child_process';

const CHECKS = [
  ['boot', 'tools/boot-probe.mjs'],
  ['assets', 'tools/asset-loading-check.mjs'],
  ['garage', 'tools/garage-check.mjs'],
  ['garage-fit', 'tools/checks/garage-fit2.mjs'],
  ['race-swap', 'tools/checks/race-swap.mjs'],
  ['traffic', 'tools/traffic-check.mjs'],
  ['props', 'tools/props-check.mjs'],
  ['roadspace', 'tools/roadspace-check.mjs']
];

let failed = 0;
for (const [name, file] of CHECKS) {
  const result = spawnSync(process.execPath, ['--import', './tools/register-hooks.mjs', file], {
    encoding: 'utf8', timeout: 120_000
  });
  const ok = result.status === 0;
  if (!ok) failed++;
  const tail = (result.stdout || '').trim().split('\n').filter(Boolean).slice(-1)[0] ?? '';
  console.log(`${ok ? '✓' : '✗'} ${name.padEnd(11)} ${ok ? tail : (result.stderr || '').trim().split('\n').slice(-1)[0]}`);
  if (!ok) console.log((result.stderr || '').split('\n').slice(-18).join('\n'));
}
console.log(failed ? `\n${failed} check(s) failed` : '\nALL HEADLESS CHECKS PASSED');
process.exit(failed ? 1 : 0);

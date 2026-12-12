/* `npm run test:quick`: the full suite with the generator sweeps cut to
 * 150 seeds (SEEDS=150), for a fast local loop. CI runs `npm test`, 1000 seeds.
 * Works the same on Windows, macOS and Linux (no shell env syntax). */
import { spawnSync } from 'node:child_process';

const env = { ...process.env, SEEDS: process.env.SEEDS ?? '150' };
for (const script of ['lint', 'typecheck', 'test:unit', 'test:e2e']) {
  const r = spawnSync('npm', ['run', script], { stdio: 'inherit', env, shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

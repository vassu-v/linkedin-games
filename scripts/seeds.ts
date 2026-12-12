/* How many seeds the generator sweeps run. CI uses the default (1000);
 * `npm run test:quick` sets SEEDS=150 for a faster local loop. */
const raw = Number(process.env.SEEDS ?? 1000);
export const SEEDS = Number.isInteger(raw) && raw > 0 ? raw : 1000;

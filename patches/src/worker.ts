/* Quiltwork board generation in a module worker (see shared/generate.ts). */
import { generate } from './engine.ts';
import { serveGenerator } from '../../shared/generate.ts';

serveGenerator(generate);

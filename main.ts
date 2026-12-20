// Skyward Rings entry point for the make.fun grader.
// Copies the static game and its screenshots into the output directory and
// writes the dossier that the judges read, using the kit's own builder.

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });

const dossier = buildDossier(repoRoot, {
  text_max_bytes: 1536 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
});

writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(`Skyward Rings handed in: dossier.json is ${dossier.length} bytes.`);

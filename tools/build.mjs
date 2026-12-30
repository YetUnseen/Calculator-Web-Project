// Bundles src/ into two classic scripts in dist/. Classic scripts (rather than modules) are what
// lets the game run by opening index.html directly from disk.
import { readFileSync, writeFileSync } from 'node:fs';
import { build, context } from 'esbuild';

const options = {
  entryPoints: { calculator: 'src/calculator/index.ts', game: 'src/game/index.ts' },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  minify: true,
  // The typefaces travel inside the script, so nothing else has to be loaded
  loader: { '.woff2': 'dataurl' },
  legalComments: 'none',
  logLevel: 'info'
};

// The map of the real road travels as text in a script of its own, because a page opened from disk may not read files
writeFileSync('dist/d100.js', `window.HIGHWAY_D100="${readFileSync('data/d100.bin').toString('base64')}";\n`);

if (process.argv.includes('--watch')) {
  const ctx = await context({ ...options, sourcemap: 'inline' });
  await ctx.watch();
} else {
  await build(options);
}

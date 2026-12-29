// Bundles src/ into two classic scripts in dist/. Classic scripts (rather than modules) are what
// lets the game run by opening index.html directly from disk.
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

if (process.argv.includes('--watch')) {
  const ctx = await context({ ...options, sourcemap: 'inline' });
  await ctx.watch();
} else {
  await build(options);
}

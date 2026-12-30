// Bundles src/ into two classic scripts in dist/. Classic scripts (rather than modules) are what
// lets the game run by opening index.html directly from disk.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const packed = ['d100', 'streets'].map((name) => readFileSync(`data/${name}.bin`).toString('base64'));
writeFileSync('dist/d100.js', `window.HIGHWAY_D100=${JSON.stringify(packed)};\n`);

// The cars modelled in Blender
const cars = Object.fromEntries(readdirSync('data/cars').filter((name) => name.endsWith('.bin')).map((name) => [name.slice(0, -4), readFileSync(`data/cars/${name}`).toString('base64')]));
writeFileSync('dist/cars.js', `window.HIGHWAY_CARS=${JSON.stringify(cars)};\n`);

// So do the recorded sounds
const sounds = Object.fromEntries(readdirSync('data/sounds').filter((name) => name.endsWith('.mp3')).map((name) => [name, readFileSync(`data/sounds/${name}`).toString('base64')]));
writeFileSync('dist/sounds.js', `window.HIGHWAY_SOUNDS=${JSON.stringify(sounds)};\n`);

// The room server, with the one library it uses inside
const server = { bundle: true, platform: 'node', target: 'node20', external: ['bufferutil', 'utf-8-validate'], legalComments: 'none', logLevel: 'info' };
await build({ ...server, entryPoints: ['server/main.ts'], outfile: 'server/room-server.cjs', format: 'cjs' });
await build({
  ...server, entryPoints: ['server/vercel.ts'], outfile: 'api/rooms.js', format: 'esm',
  banner: { js: "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);" }
});

if (process.argv.includes('--watch')) {
  const ctx = await context({ ...options, sourcemap: 'inline' });
  await ctx.watch();
} else {
  await build(options);
}

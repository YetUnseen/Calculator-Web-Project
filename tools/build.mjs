// Bundles src/ into two classic scripts in dist/, and packs data/ into others. Classic scripts (rather than modules) are what
// lets the game run by opening index.html directly from disk.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build, context } from 'esbuild';

const options = {
  entryPoints: { start: 'src/start/index.ts', game: 'src/game/index.ts' },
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
for (const [file, name, parts] of [['d100', 'HIGHWAY_D100', ['d100', 'streets']], ['nma', 'HIGHWAY_NMA', ['nma', 'nma_streets']]]) {
  const packed = parts.map((part) => readFileSync(`data/${part}.bin`).toString('base64'));
  writeFileSync(`dist/${file}.js`, `window.${name}=${JSON.stringify(packed)};\n`);
}

// The cars modelled in Blender. Their simple versions travel together, and each full one in a script of its own, fetched when needed
mkdirSync('dist/cars', { recursive: true });
const cars = {}, full = new Set();
for (const file of readdirSync('data/cars').filter((name) => name.endsWith('.bin'))) {
  const name = file.slice(0, -4), bytes = readFileSync(`data/cars/${file}`);
  const start = 4 + bytes.readUInt32LE(0), end = start + JSON.parse(bytes.toString('utf8', 4, start)).parts[0];
  cars[name] = Buffer.concat([bytes.subarray(0, start), bytes.subarray(end)]).toString('base64');
  writeFileSync(`dist/cars/${name}.js`, `(window.HIGHWAY_CARS_FULL??={})[${JSON.stringify(name)}]=${JSON.stringify(bytes.subarray(start, end).toString('base64'))};\n`);
  full.add(`${name}.js`);
}
for (const file of readdirSync('dist/cars')) if (!full.has(file)) rmSync(`dist/cars/${file}`);
// With them come the driver's hands and sleeves
writeFileSync('dist/cars.js', `window.HIGHWAY_CARS=${JSON.stringify(cars)};\nwindow.HIGHWAY_CABIN=${JSON.stringify(readFileSync('data/cabin.bin').toString('base64'))};\n`);

// And people on foot
writeFileSync('dist/person.js', `window.HIGHWAY_PERSON=${JSON.stringify(readFileSync('data/person.bin').toString('base64'))};\n`);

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

await build({ ...server, entryPoints: ['server/traffic.ts'], outfile: 'api/traffic.js', format: 'esm' });

if (process.argv.includes('--watch')) {
  const ctx = await context({ ...options, sourcemap: 'inline' });
  await ctx.watch();
} else {
  await build(options);
}

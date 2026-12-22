import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const assetsSrcDir = path.join(rootDir, 'assets');
const gameJsonSrc = path.join(rootDir, 'game.json');

const args = new Set(process.argv.slice(2));
const isWatch = args.has('--watch');
const isProd = args.has('--prod');

function copyStaticFiles() {
  fs.mkdirSync(distDir, { recursive: true });

  if (fs.existsSync(gameJsonSrc)) {
    fs.copyFileSync(gameJsonSrc, path.join(distDir, 'game.json'));
  }

  if (fs.existsSync(assetsSrcDir)) {
    const assetsDistDir = path.join(distDir, 'assets');
    fs.rmSync(assetsDistDir, { recursive: true, force: true });
    copyDirFiltered(assetsSrcDir, assetsDistDir);
  }
}

function copyDirFiltered(src, dest) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  const copyableEntries = entries.filter((entry) => entry.name !== '.gitkeep');
  if (copyableEntries.length === 0) {
    return;
  }

  fs.mkdirSync(dest, { recursive: true });
  for (const entry of copyableEntries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirFiltered(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/** @type {import('esbuild').BuildOptions} */
const buildOptions = {
  entryPoints: [path.join(rootDir, 'src/game.ts')],
  outfile: path.join(distDir, 'game.js'),
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2019'],
  sourcemap: isProd ? false : 'linked',
  minify: isProd,
  legalComments: 'none',
  define: {
    __DEV__: JSON.stringify(!isProd),
  },
  logLevel: 'info',
};

async function main() {
  fs.rmSync(distDir, { recursive: true, force: true });
  copyStaticFiles();

  if (isWatch) {
    const ctx = await esbuild.context(buildOptions);
    await ctx.watch();

    const watchers = [];
    const safeWatch = (target, label) => {
      if (!fs.existsSync(target)) return;
      try {
        const watcher = fs.watch(target, { recursive: fs.statSync(target).isDirectory() }, () => {
          copyStaticFiles();
          console.log(`[build] synced ${label} -> dist/`);
        });
        watchers.push(watcher);
      } catch {
        // Fallback silently if platform does not support recursive fs.watch
      }
    };

    safeWatch(gameJsonSrc, 'game.json');
    safeWatch(assetsSrcDir, 'assets/');

    console.log('[build] watching src/, game.json, assets/ ...');

    const cleanup = async () => {
      for (const w of watchers) w.close();
      await ctx.dispose();
      process.exit(0);
    };
    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);
  } else {
    await esbuild.build(buildOptions);
    console.log(`[build] ${isProd ? 'production' : 'development'} build ready in dist/`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

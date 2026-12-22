// Sunbeam Kart GP — make.fun entry point (Node 22, standard library only).
//
// The game itself is the game/ folder beside this file: a self-contained
// pseudo-3D kart racer (game/index.html plus ES modules under game/src/)
// that a desktop browser loads offline — no libraries, no image or audio
// assets, no network requests; every sprite is painted with canvas paths
// and every sound is synthesized with WebAudio.
//
// This program hands the entry in: it copies game/ and screenshots/ to the
// output directory (/output in the grader, or $MAKEFUN_OUTPUT_DIR locally)
// and writes dossier.json there with the vendored make.fun library — the
// summary (source outline + screenshot contact sheet) the judge reads.
//
// Local check:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally by serving game/ with any static file server, e.g.
//   python3 -m http.server --directory game 8080

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: dossier text budget, at most 4 screenshots of at most
// 256 KiB each, and generous bounds on the game/ tree itself.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntry(): void {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }
}

/**
 * Plain-language list of everything about the copied entry that would make
 * the dossier builder refuse it, so a local run shows all problems at once
 * instead of stopping at the first. Read-only; mirrors the caps above.
 */
function entryProblems(): string[] {
  const problems: string[] = [];
  const gameDir = join(out, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) {
    problems.push('game/index.html is missing (the page a browser opens)');
  }
  let entries = 0;
  let bytes = 0;
  const walk = (dir: string, rel: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      entries += 1;
      if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? 1000)) {
        problems.push(`game/${path} has a path over ${caps.game_path_max_bytes} bytes`);
      }
      if (entry.isDirectory()) walk(join(dir, entry.name), path);
      else if (entry.isFile()) bytes += lstatSync(join(dir, entry.name)).size;
      else problems.push(`game/${path} is not a plain file or directory`);
    }
  };
  if (existsSync(gameDir)) walk(gameDir, '');
  if (entries > (caps.game_max_files ?? Infinity)) {
    problems.push(`game/ has ${entries} files and directories (max ${caps.game_max_files})`);
  }
  if (bytes > (caps.game_max_bytes ?? Infinity)) {
    problems.push(`game/ files total ${bytes} bytes (max ${caps.game_max_bytes})`);
  }

  const shotsDir = join(out, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort()
    : [];
  if (shots.length === 0) problems.push('screenshots/ holds no image (the first by name is the cover)');
  if (shots.length > (caps.screenshots?.max ?? 4)) {
    problems.push(`screenshots/ has ${shots.length} files (max ${caps.screenshots?.max}): ${shots.join(', ')}`);
  }
  for (const name of shots) {
    const size = lstatSync(join(shotsDir, name)).size;
    if (size > (caps.screenshots?.max_bytes ?? 262144)) {
      problems.push(`screenshots/${name} is ${size} bytes (max ${caps.screenshots?.max_bytes})`);
    }
    if (!/\.(png|jpe?g)$/i.test(name)) {
      problems.push(`screenshots/${name} is not a PNG or JPEG`);
    }
  }
  return problems;
}

copyEntry();
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`Sunbeam Kart GP: game/, screenshots/ and dossier.json written to ${out}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  const problems = entryProblems();
  console.error('Sunbeam Kart GP: no dossier.json written — the entry would be refused:');
  for (const problem of problems) console.error(`  - ${problem}`);
  if (problems.length === 0) console.error(`  - ${err.message}`);
  process.exitCode = 1;
}

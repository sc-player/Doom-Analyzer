// Test helper: a throwaway temp tree (data/, wads/, demos/) plus DRA_* env vars pointing at it.
// Everything is synchronous. makeSandbox also copies sb.env into process.env so getConfig() in the
// same process sees the sandbox; cleanup() removes the tree and restores the previous env values.
// Sandboxes nest LIFO. Unless dsdaExe/traceExe are given, both point at a file that does not
// exist, so a sandboxed test can never launch a real dsda-doom.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

function writeAll(dir, files = {}) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content ?? '');
  }
}

export function makeSandbox(spec = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dra-sandbox-'));
  const paths = { root, data: join(root, 'data'), wads: join(root, 'wads'), demos: join(root, 'demos') };
  paths.runs = join(paths.data, 'runs'); // run data per WAD (data/runs/<wad>/); created by the code that writes it
  for (const d of [paths.data, paths.wads, paths.demos]) mkdirSync(d, { recursive: true });
  writeAll(paths.wads, spec.wads);
  writeAll(paths.demos, spec.demos);
  writeAll(paths.data, spec.data);

  const missingExe = join(root, 'no-dsda-doom.exe');
  const env = {
    DRA_DATA_DIR: paths.data,
    DRA_WAD_DIR: paths.wads,
    DRA_DEMO_DIR: paths.demos,
    DRA_DSDA_EXE: spec.dsdaExe ?? missingExe,
    DRA_TRACE_EXE: spec.traceExe ?? missingExe,
    ...(spec.env ?? {}),
  };

  const saved = Object.fromEntries(
    Object.keys(env).map((k) => [k, Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined]),
  );
  for (const [k, v] of Object.entries(env)) process.env[k] = v;

  let cleaned = false;
  return {
    root,
    paths,
    env,
    write(relPath, content) {
      const abs = resolve(root, relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content ?? '');
      return abs;
    },
    cleanup() {
      if (cleaned) return;
      cleaned = true;
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function withSandbox(t, spec = {}) {
  const sb = makeSandbox(spec);
  t.after(() => sb.cleanup());
  return sb;
}

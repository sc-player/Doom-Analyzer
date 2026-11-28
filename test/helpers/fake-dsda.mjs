#!/usr/bin/env node
// Test helper: a fake dsda-doom. Tests point dsdaExe at this script; it is never imported.
// Behaviour comes from a JSON scenario file named by DRA_FAKE_DSDA_SCENARIO:
//   { argsFile, argsDir, files: { name: content }, stdout, stderr, exitCode = 0, hang = false, delayMs = 0,
//     byDemo: { '<demo base name>': { ...scenario keys } } }
// byDemo: the base name of the argument after -fastdemo picks an entry, merged shallowly over the top level
// ({ ...top, ...entry }: an entry's files replace the top-level files). No match → the top level.
// argsDir: each launch also writes <argsDir>/<demo base>.<pid>.json = { args, cwd, demo } (race-free).
// Order: record { args, cwd } to argsFile (and argsDir), write files into cwd, write stdout/stderr,
// wait delayMs, then hang forever or exit with exitCode. No dependencies.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const scenarioPath = process.env.DRA_FAKE_DSDA_SCENARIO;
if (!scenarioPath || !existsSync(scenarioPath)) {
  process.stderr.write(`fake-dsda: no scenario file (DRA_FAKE_DSDA_SCENARIO=${scenarioPath ?? ''})\n`);
  process.exitCode = 97;
} else {
  const top = JSON.parse(readFileSync(scenarioPath, 'utf8'));
  const args = process.argv.slice(2);
  const at = args.indexOf('-fastdemo');
  const demo = at >= 0 && args[at + 1] != null ? String(args[at + 1]).split(/[\\/]/).pop() : '';
  const s = top.byDemo && demo && Object.hasOwn(top.byDemo, demo) ? { ...top, ...top.byDemo[demo] } : top;

  if (s.argsFile) {
    mkdirSync(dirname(s.argsFile), { recursive: true });
    writeFileSync(s.argsFile, JSON.stringify({ args, cwd: process.cwd() }));
  }
  if (s.argsDir) {
    mkdirSync(s.argsDir, { recursive: true });
    writeFileSync(join(s.argsDir, `${demo || '-'}.${process.pid}.json`), JSON.stringify({ args, cwd: process.cwd(), demo }));
  }
  for (const [name, content] of Object.entries(s.files ?? {})) {
    writeFileSync(join(process.cwd(), name), content ?? '', 'latin1');
  }
  if (s.stdout) process.stdout.write(s.stdout);
  if (s.stderr) process.stderr.write(s.stderr);

  const finish = () => {
    if (s.hang) setInterval(() => {}, 1000);
    else process.exitCode = s.exitCode ?? 0;
  };
  if (s.delayMs > 0) setTimeout(finish, s.delayMs);
  else finish();
}

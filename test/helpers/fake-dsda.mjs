#!/usr/bin/env node
// Test helper: a fake dsda-doom. Tests point dsdaExe at this script; it is never imported.
// Behaviour comes from a JSON scenario file named by DRA_FAKE_DSDA_SCENARIO:
//   { argsFile, files: { name: content }, stdout, stderr, exitCode = 0, hang = false }
// Order: record { args, cwd } to argsFile, write files into cwd, write stdout/stderr,
// then hang forever or exit with exitCode. No dependencies.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const scenarioPath = process.env.DRA_FAKE_DSDA_SCENARIO;
if (!scenarioPath || !existsSync(scenarioPath)) {
  process.stderr.write(`fake-dsda: no scenario file (DRA_FAKE_DSDA_SCENARIO=${scenarioPath ?? ''})\n`);
  process.exitCode = 97;
} else {
  const s = JSON.parse(readFileSync(scenarioPath, 'utf8'));

  if (s.argsFile) {
    mkdirSync(dirname(s.argsFile), { recursive: true });
    writeFileSync(s.argsFile, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
  }
  for (const [name, content] of Object.entries(s.files ?? {})) {
    writeFileSync(join(process.cwd(), name), content ?? '', 'latin1');
  }
  if (s.stdout) process.stdout.write(s.stdout);
  if (s.stderr) process.stderr.write(s.stderr);

  if (s.hang) setInterval(() => {}, 1000);
  else process.exitCode = s.exitCode ?? 0;
}

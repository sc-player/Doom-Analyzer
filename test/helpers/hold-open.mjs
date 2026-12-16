// holdOpen(path, ms): another process opens path for reading without sharing writes, as Excel does, for ms; resolves (to a
// promise of the release) once it is held; to { error } when pwsh starts but exits without holding it; to null without pwsh.
import { spawn } from 'node:child_process';

export function holdOpen(path, ms) {
  return new Promise(resolve => {
    let ps;
    try {
      ps = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
        `$f = [System.IO.File]::Open('${path}', 'Open', 'Read', 'Read'); 'held'; Start-Sleep -Milliseconds ${ms}; $f.Close()`]);
    } catch { resolve(null); return; }
    const released = new Promise(r => ps.on('close', r));
    let err = '';
    ps.stderr.on('data', (d) => { err += d; });
    ps.on('error', () => resolve(null));
    ps.on('close', (code) => resolve({ error: `pwsh exited ${code} without holding the file: ${err.trim().slice(0, 200)}` }));
    ps.stdout.once('data', () => resolve({ released }));
  });
}

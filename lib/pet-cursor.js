import { spawn } from 'node:child_process';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const hostEntry = process.argv.find(arg => /dsh-desktop-host[\\/]lib[\\/](?:index|cli)\.js$/i.test(arg));
export const desktopCursorAvailable = process.platform === 'win32'
  && basename(process.execPath).toLowerCase() === 'deepseek harness.exe'
  && (!hostEntry || /[\\/]index\.js$/i.test(hostEntry));

export function desktopCursor() {
  const subscribers = new Set();
  let child;
  let latest;
  let failed = false;

  function stop() {
    const running = child;
    child = undefined;
    latest = undefined;
    running?.kill();
  }

  function start() {
    const script = fileURLToPath(new URL('./pet-cursor-win.ps1', import.meta.url));
    const running = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', script,
      '-DesktopProcessId', String(process.ppid), '-SamplerOwnerId', String(process.pid)],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    child = running;
    let received = false;
    const reader = createInterface({ input: running.stdout });
    reader.on('line', line => {
      if (child !== running) return;
      const point = /^(-?\d+),(-?\d+)$/.exec(line);
      if (!point && line !== '-') return;
      received = true;
      latest = point ? point.slice(1).map(Number) : null;
      for (const res of subscribers) {
        if (!res.writableNeedDrain) res.write(`data: ${JSON.stringify(latest)}\n\n`);
      }
    });
    function disconnected() {
      if (child !== running) return;
      stop();
      if (subscribers.size && !received) failed = true;
      for (const res of subscribers) res.end();
      subscribers.clear();
    }
    running.once('error', disconnected);
    running.once('close', disconnected);
  }

  return {
    connect(res) {
      if (failed) {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (subscribers.size >= 16) {
        res.writeHead(429).end();
        return;
      }
      const writeLatest = () => res.write(`data: ${JSON.stringify(latest ?? null)}\n\n`);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Content-Type-Options': 'nosniff',
      });
      res.write('retry: 3000\n');
      writeLatest();
      subscribers.add(res);
      res.on('drain', writeLatest);
      const heartbeat = setInterval(() => {
        if (!res.writableNeedDrain) res.write(': heartbeat\n\n');
      }, 15000);
      res.once('close', () => {
        res.off('drain', writeLatest);
        clearInterval(heartbeat);
        subscribers.delete(res);
        if (subscribers.size === 0) stop();
      });
      if (!child) start();
    },
    dispose() {
      for (const res of subscribers) res.end();
      subscribers.clear();
      stop();
    },
  };
}

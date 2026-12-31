import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./pet-monitors-win.ps1', import.meta.url));
let cached;
let pending;
let queue = Promise.resolve();

export const desktopMonitorsAvailable = process.platform === 'win32';

export async function desktopMonitors({ force = false } = {}) {
  if (!desktopMonitorsAvailable) return { dpi: 96, monitors: [] };
  if (!force && cached && Date.now() - cached.at < 30000) return cached.value;
  if (pending && !force) return pending;
  const task = queue.then(async () => {
    if (!force && cached && Date.now() - cached.at < 30000) return cached.value;
    const { stdout } = await run('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-File', script,
    ], { windowsHide: true, timeout: 4000, maxBuffer: 64 * 1024 });
    const parsed = JSON.parse(String(stdout).trim());
    const monitors = Array.isArray(parsed?.monitors) ? parsed.monitors : [];
    const value = {
      dpi: Number.isFinite(Number(parsed?.dpi)) ? Number(parsed.dpi) : 96,
      monitors: monitors
        .filter(item => item && item.bounds && item.workArea)
        .map(item => ({
          primary: item.primary === true,
          bounds: cleanRect(item.bounds),
          workArea: cleanRect(item.workArea),
        })),
    };
    cached = { at: Date.now(), value };
    return value;
  });
  queue = task.catch(() => {});
  pending = task;
  task.finally(() => {
    if (pending === task) pending = undefined;
  }).catch(() => {});
  return task;
}

function cleanRect(rect) {
  return {
    left: Math.round(Number(rect.left) || 0),
    top: Math.round(Number(rect.top) || 0),
    width: Math.max(1, Math.round(Number(rect.width) || 1)),
    height: Math.max(1, Math.round(Number(rect.height) || 1)),
  };
}

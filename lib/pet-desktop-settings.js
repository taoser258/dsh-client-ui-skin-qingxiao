import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { preserveCorruptFile, writeFileAtomic } from './pet-settings.js';

export const desktopDefaults = Object.freeze({
  alwaysOnTop: true,
  startAtLogin: false,
  autoHideFullscreen: true,
  styleMode: 'theme',
  sceneLight: false,
  desktopPosition: null,
});

function point(value) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return [value.x, value.y].every(axis => Number.isInteger(axis) && axis >= -32768 && axis <= 32768)
    ? { x: value.x, y: value.y }
    : undefined;
}

export function cleanDesktopPreferences(value) {
  const position = point(value?.desktopPosition);
  return {
    alwaysOnTop: typeof value?.alwaysOnTop === 'boolean' ? value.alwaysOnTop : desktopDefaults.alwaysOnTop,
    startAtLogin: typeof value?.startAtLogin === 'boolean' ? value.startAtLogin : desktopDefaults.startAtLogin,
    autoHideFullscreen: typeof value?.autoHideFullscreen === 'boolean'
      ? value.autoHideFullscreen : desktopDefaults.autoHideFullscreen,
    styleMode: value?.styleMode === 'contrast' ? 'contrast' : 'theme',
    sceneLight: value?.sceneLight === true,
    desktopPosition: position === undefined ? null : position,
  };
}

export function desktopPreferencesStore(path = join(
  process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'),
  'qx-pet-desktop.json',
)) {
  const read = () => {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        preserveCorruptFile(path);
        return { ...desktopDefaults };
      }
      return cleanDesktopPreferences(parsed);
    } catch (error) {
      if (error.code === 'ENOENT') return { ...desktopDefaults };
      if (error instanceof SyntaxError) {
        preserveCorruptFile(path);
        return { ...desktopDefaults };
      }
      throw error;
    }
  };
  return {
    path,
    read,
    update(input) {
      const value = cleanDesktopPreferences({ ...read(), ...(input || {}) });
      writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
      return value;
    },
  };
}

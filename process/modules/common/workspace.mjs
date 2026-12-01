// One template, one folder (owner's decision 2026-11-30). Nothing a run writes is read by a later run.
//
//   history/{timestamp}-{frame-name}/        one session = one `read` of a desktop link, the look, the build(s) that follow it
//     runs/                                  the desktop frame's workspace itself: raw.json, tree.md, bricks.json, verify.md ... (no timestamp folder inside)
//     runs/{node-id}/                        the workspace of each other frame (phone, tablet ...), named by its node id
//     notes/                                 gaps.md, read-errors.md of that session
//
// `read` always starts a new session, so every new template is made from the Figma file alone: no earlier plan, choice, override, detection
// status or saved decision is carried in. `look` and `build` work in the latest session that holds the desktop frame (the one the owner just
// read). Folders from earlier sessions are the owner's to look at; the workflow never opens them.
// Without a session (tests, maintenance scripts) the old flat folder history/runs is used and every session is listed.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { parseFigmaUrl } from '../read-figma/url.mjs';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const HISTORY = join(REPO, 'history');
const FLAT = join(HISTORY, 'runs');

// The folder of the session this process works in ('' when none). It is an env var so a child process (process/run.mjs) shares it.
export const sessionDir = () => process.env.F2B_SESSION || '';

export function workRoot() {
  // Only a session folder is created. The flat history/runs is a fallback for tests and scripts: it is never made empty.
  if (!sessionDir()) return FLAT;
  const dir = join(sessionDir(), 'runs');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function notesDir() {
  const dir = sessionDir() ? join(sessionDir(), 'notes') : join(HISTORY, 'notes');
  mkdirSync(dir, { recursive: true });
  return dir;
}

// The shelf of a Figma file (baseline, progress of the maintenance and page tools) stays in the flat folder, outside every session.
export function fileShelf(fileKey, root = FLAT) {
  const dir = join(root, '.files', fileKey);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export const legacyRunDir = (nodeId) => String(nodeId).replace(':', '-');

// "{timestamp}-{name}". Spaces become one hyphen so the folder is one token. A slash would become another folder.
export function runDirName(name, now = Date.now()) {
  const clean = String(name ?? '').replace(/[\\/\0]/g, ' ').trim().replace(/\s+/g, '-');
  if (!clean || !Number.isFinite(now)) return '';
  return `${now}-${clean}`;
}

function readMeta(dir) {
  const file = join(dir, 'meta.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// A session's runs folder is the desktop workspace; the other frames are folders inside it.
const sessionRuns = () => (sessionDir() ? join(sessionDir(), 'runs') : '');
const hasFiles = (dir) => existsSync(dir) && readdirSync(dir).some((entry) => {
  try { return statSync(join(dir, entry)).isFile(); } catch { return false; }
});
const workspacesIn = (runs) => [runs, ...dirsIn(runs)].filter((dir) => existsSync(join(dir, 'meta.json')));

const dirsIn = (root) => {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((entry) => !entry.startsWith('.'))
    .map((entry) => join(root, entry))
    .filter((dir) => {
      try { return statSync(dir).isDirectory(); } catch { return false; }
    });
};

// The session folders under history (everything except the flat runs / notes folders), oldest first.
export function listSessions(history = HISTORY) {
  return dirsIn(history).filter((dir) => !['runs', 'notes'].includes(basename(dir))).sort((a, b) => basename(a).localeCompare(basename(b), 'en', { numeric: true }));
}

// An explicit root lists that folder. No root: inside a session only that session's runs; outside a session the flat folder and every session.
export function listRunDirs(root) {
  if (root) return sessionRuns() && resolve(root) === resolve(sessionRuns()) ? workspacesIn(root) : dirsIn(root);
  if (sessionDir()) return workspacesIn(sessionRuns());
  return [...dirsIn(FLAT), ...listSessions().flatMap((s) => workspacesIn(join(s, 'runs')))];
}

export function runsOfFile(fileKey, root) {
  return listRunDirs(root).filter((dir) => readMeta(dir)?.fileKey === fileKey);
}

// A new session for a `read`. The folder is named after the frame; two reads in one millisecond get different names.
export function startSession(name, { now = Date.now(), history = HISTORY } = {}) {
  let stamp = now;
  let dir = join(history, runDirName(name, stamp) || `${stamp}-template`);
  while (existsSync(dir)) dir = join(history, runDirName(name, (stamp += 1)) || `${stamp}-template`);
  mkdirSync(join(dir, 'runs'), { recursive: true });
  mkdirSync(join(dir, 'notes'), { recursive: true });
  process.env.F2B_SESSION = dir;
  return dir;
}

// `look` and `build` work in the session the owner just read: the newest one that holds this desktop frame.
export function useLatestSession(fileKey, nodeId, { history = HISTORY } = {}) {
  const hit = listSessions(history).reverse().find((dir) => workspacesIn(join(dir, 'runs')).some((run) => {
    const meta = readMeta(run);
    return meta?.nodeId === nodeId && (!meta.fileKey || meta.fileKey === fileKey);
  }));
  if (!hit) return '';
  process.env.F2B_SESSION = hit;
  return hit;
}

export function findRunDir(root, fileKey, nodeId) {
  const legacy = legacyRunDir(nodeId);
  const hits = listRunDirs(root).filter((dir) => {
    const meta = readMeta(dir);
    if (meta?.fileKey && meta.fileKey !== fileKey) return false;
    if (meta?.nodeId === nodeId) return true;
    return basename(dir) === legacy;
  });
  return hits.find((dir) => basename(dir) !== legacy) ?? hits[0] ?? '';
}

export function resolveWorkspace(arg, root = workRoot()) {
  if (!arg) throw new Error('Pass a Figma URL or a workspace directory');
  let dir, ref = null;
  if (/^https?:\/\//.test(arg)) {
    ref = parseFigmaUrl(arg);
    dir = findRunDir(root, ref.fileKey, ref.nodeId);
    if (!dir) dir = sessionRuns() && resolve(root) === resolve(sessionRuns()) && !hasFiles(root) ? root : join(root, legacyRunDir(ref.nodeId));
  } else {
    dir = resolve(arg);
    if (!existsSync(dir)) throw new Error(`Workspace not found: ${dir}`);
  }
  mkdirSync(dir, { recursive: true });
  if (!ref && existsSync(join(dir, 'meta.json'))) ref = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const file = (name) => join(dir, name);
  return {
    dir, ref, file,
    has: (name) => existsSync(file(name)),
    readJson: (name, fallback) => {
      if (!existsSync(file(name))) {
        if (fallback !== undefined) return fallback;
        throw new Error(`Missing ${name} in ${dir}. Run the previous step first.`);
      }
      return JSON.parse(readFileSync(file(name), 'utf8'));
    },
    writeJson: (name, data) => writeFileSync(file(name), JSON.stringify(data, null, 2) + '\n'),
    writeText: (name, text) => writeFileSync(file(name), text),
  };
}

// The first fetch names the folder. A later fetch of the same frame keeps it.
export function nameWorkspace(ws, name, now = Date.now()) {
  if (sessionDir()) return ws; // inside a session the folder is fixed: runs/ for desktop, runs/{node-id} for the others
  const legacy = ws.ref?.nodeId ? legacyRunDir(ws.ref.nodeId) : '';
  const folder = runDirName(name, now);
  if (!legacy || !folder || basename(ws.dir) !== legacy) return ws;
  let dest = join(dirname(ws.dir), folder);
  let stamp = now;
  while (existsSync(dest)) dest = join(dirname(ws.dir), runDirName(name, stamp += 1));
  renameSync(ws.dir, dest);
  return resolveWorkspace(dest);
}

export const safeId = (id) => id.replace(/[^A-Za-z0-9_-]/g, '_');

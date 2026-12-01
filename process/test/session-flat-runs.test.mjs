import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveWorkspace, startSession, useLatestSession } from '../modules/common/workspace.mjs';

const desktop = 'https://www.figma.com/design/AbcdEFGHijkl/File?node-id=12-34';
const phone = 'https://www.figma.com/design/AbcdEFGHijkl/File?node-id=56-78';

test('a session holds notes and runs; the desktop frame is runs itself, no timestamp folder inside', () => {
  const history = mkdtempSync(join(tmpdir(), 'f2b-history-'));
  const before = process.env.F2B_SESSION;
  try {
    const session = startSession('Studio Deck', { now: 1700000000000, history });
    const root = join(session, 'runs');
    const d = resolveWorkspace(desktop, root);
    assert.equal(d.dir, root);
    d.writeJson('meta.json', d.ref);
    const p = resolveWorkspace(phone, root);
    assert.equal(p.dir, join(root, '56-78'));
    p.writeJson('meta.json', p.ref);
    assert.equal(resolveWorkspace(desktop, root).dir, root);
    assert.equal(resolveWorkspace(phone, root).dir, join(root, '56-78'));
    assert.equal(useLatestSession('AbcdEFGHijkl', '12:34', { history }), session);
    assert.equal(existsSync(join(session, 'notes')), true);
  } finally {
    if (before === undefined) delete process.env.F2B_SESSION; else process.env.F2B_SESSION = before;
    rmSync(history, { recursive: true, force: true });
  }
});

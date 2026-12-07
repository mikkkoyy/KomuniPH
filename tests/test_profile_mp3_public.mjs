import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
async function waitFor(url, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const r = await fetch(url);
      if ([200, 401, 403, 404].includes(r.status)) return;
    } catch {}
    await wait(250);
  }
  throw new Error('Server not ready: ' + url);
}

const TMP = mkdtempSync(join(tmpdir(), 'komuniph-profile-mp3-'));
const PORT = 19900 + (process.pid % 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DB_PATH = join(TMP, 'test.db');

// Pre-seed isolated DB with schema, admin user and profile
{
  process.env.DATABASE_PATH = DB_PATH;
  process.env.UPLOAD_CREATOR_AUDIO_DIR = join(TMP, 'audio');
  const mod = (rel) => pathToFileURL(resolve(rel)).href;
  const database = await import(mod('server/database.js'));
  const bcrypt = await import('bcrypt');
  await database.initDatabase();
  const ts = new Date().toISOString();
  let admin = database.queryOne("SELECT id FROM users WHERE username = 'admin'");
  const hash = await bcrypt.hash('admin', 10);
  const adminId = admin?.id || crypto.randomUUID();
  if (!admin) {
    database.execute(
      "INSERT INTO users (id, email, username, password_hash, role, account_status, created_at, updated_at) VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?)",
      [adminId, 'admin@local.test', 'admin', hash, ts, ts]
    );
  } else {
    database.execute("UPDATE users SET password_hash=?, role='admin', account_status='active' WHERE id=?", [hash, adminId]);
  }
  const prof = database.queryOne('SELECT id FROM profiles WHERE user_id = ?', [adminId]);
  if (!prof) {
    database.execute(
      "INSERT INTO profiles (id, user_id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      [crypto.randomUUID(), adminId, 'Admin', ts, ts]
    );
  }
  database.closeDatabase();
}

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: resolve('.'),
  env: {
    ...process.env,
    DATABASE_PATH: DB_PATH,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    SECRET_KEY: 'test-secret-key-that-is-long-enough-32-chars',
    CORS_ORIGINS: `http://127.0.0.1:${PORT}`,
    UPLOAD_CREATOR_AUDIO_DIR: join(TMP, 'audio'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stderr = '';
server.stdout.on('data', () => {});
server.stderr.on('data', d => { stderr += d.toString(); });
let logicalPassed = false;
let cleanupFailed = false;

try {
  await waitFor(`${BASE}/api/health`, 30000);

  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin', password: 'admin' }),
  });
  const ld = await login.json();
  assert.equal(login.ok, true, 'login failed: ' + JSON.stringify(ld));
  const token = ld.access_token;

  const mp3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const form = new FormData();
  form.append('audio', new Blob([mp3], { type: 'audio/mpeg' }), 'admin-track.mp3');
  const up = await fetch(`${BASE}/api/profile/mp3`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const ud = await up.json();
  assert.equal(up.status, 201, 'upload failed: ' + JSON.stringify(ud));

  const pub = await fetch(`${BASE}/api/profile/admin`);
  const pubd = await pub.json();
  assert.equal(pub.status, 200);
  assert.equal(pubd.profile_mp3_url, ud.url);
  assert.equal(pubd.profile_mp3_title, 'admin-track');

  const legacy = { playerWidth: 320, playerHeight: 118, backgroundColor: '#111111', artwork: { visible: false, url: '', shape: 'rounded', size: 56, radius: 12 } };
  const legacySave = await fetch(`${BASE}/api/profile/mp3/player-design`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ config: legacy, publish: false }) });
  assert.equal(legacySave.status, 200, 'valid legacy config rejected: ' + await legacySave.text());

  const v2 = {
    version: 2, template: 'dark-theme', backgroundColor: '#111111', textColor: '#ffffff', accentColor: '#22d3ee', progressColor: '#22d3ee',
    borderRadius: 20, backgroundOpacity: 1, overlayOpacity: 0.45, overlayColor: '#000000', playerWidth: 320, playerHeight: 124,
    backgroundImage: '', backgroundFit: 'cover', backgroundPosition: 'center', artwork: { visible: false, url: '', shape: 'rounded', size: 56, radius: 12 },
    elements: [
      { id: 'title_1', type: 'title', x: 12, y: 12, width: 180, height: 24, zIndex: 1, visible: true, locked: false, props: { text: 'Track', fontSize: 16, fontWeight: '600', color: '#ffffff', align: 'left', opacity: 1 } },
      { id: 'controls_1', type: 'controls', x: 12, y: 52, width: 120, height: 26, zIndex: 2, visible: true, locked: false, props: { color: '#22d3ee', size: 24, opacity: 1 } },
      { id: 'progress_1', type: 'progress', x: 12, y: 88, width: 180, height: 8, zIndex: 3, visible: true, locked: false, props: { trackColor: 'rgba(255,255,255,0.2)', progressColor: '#22d3ee', thickness: 6, radius: 999, opacity: 1 } }
    ]
  };
  const v2Save = await fetch(`${BASE}/api/profile/mp3/player-design`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ config: v2, publish: false }) });
  assert.equal(v2Save.status, 200, 'valid v2 config rejected: ' + await v2Save.text());

  const unknownSave = await fetch(`${BASE}/api/profile/mp3/player-design`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ config: { ...v2, maliciousProperty: 'javascript:alert(1)' }, publish: false }) });
  assert.equal(unknownSave.status, 422, 'unknown property accepted');

  const unsafe = JSON.parse(JSON.stringify(v2)); unsafe.backgroundImage = 'https://example.com/background.png';
  const unsafeSave = await fetch(`${BASE}/api/profile/mp3/player-design`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ config: unsafe, publish: false }) });
  assert.equal(unsafeSave.status, 422, 'unsafe background source accepted');

  const del = await fetch(`${BASE}/api/profile/mp3`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(del.status, 200, 'delete failed: ' + await del.text());

  const pub2 = await fetch(`${BASE}/api/profile/admin`);
  const pubd2 = await pub2.json();
  assert.equal(pubd2.profile_mp3_url, null);
  assert.equal(pubd2.profile_mp3_title, null);

  console.log('PROFILE MP3 PUBLIC: PASS');
  logicalPassed = true;
} catch (err) {
  console.error('PROFILE MP3 PUBLIC: FAIL');
  console.error(err && (err.stack || err.message || String(err)));
  if (stderr) console.error('SERVER_STDERR_TAIL\n' + stderr.slice(-2000));
  process.exitCode = 1;
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    try { server.kill('SIGINT'); } catch {}
  }

  const exit = await new Promise((resolveExit) => {
    if (server.exitCode !== null || server.signalCode !== null) {
      resolveExit({ code: server.exitCode, signal: server.signalCode });
      return;
    }
    server.once('exit', (code, signal) => resolveExit({ code, signal }));
  });

  console.log(`PROFILE MP3 SERVER EXIT: code=${exit.code === null ? 'null' : exit.code} signal=${exit.signal === null ? 'null' : exit.signal}`);
  server.stdout?.destroy();
  server.stderr?.destroy();
  try { rmSync(TMP, { recursive: true, force: true }); } catch (cleanupErr) {
    cleanupFailed = true;
    console.error('PROFILE MP3 TEMP CLEANUP: FAIL');
    console.error(cleanupErr?.stack || String(cleanupErr));
  }

  const cleanWindowsShutdown = process.platform === 'win32' && exit.code === null && exit.signal === 'SIGINT';
  const cleanUnixShutdown = process.platform !== 'win32' && (exit.code === 0 || (exit.code === null && exit.signal === 'SIGINT'));
  const cleanExit = cleanWindowsShutdown || cleanUnixShutdown;
  if (!cleanExit) {
    cleanupFailed = true;
    console.error(`PROFILE MP3 SERVER SHUTDOWN: FAIL code=${exit.code === null ? 'null' : exit.code} signal=${exit.signal === null ? 'null' : exit.signal}`);
  } else {
    console.log(`PROFILE MP3 SERVER SHUTDOWN: PASS code=${exit.code === null ? 'null' : exit.code} signal=${exit.signal === null ? 'null' : exit.signal}`);
  }

  if (logicalPassed && !cleanupFailed && cleanExit) {
    console.log('PROFILE MP3 TEST: PASS');
  } else if (logicalPassed) {
    console.error('PROFILE MP3 TEST: FAIL: cleanup or process termination failed');
    process.exitCode = 2;
  } else {
    console.error('PROFILE MP3 TEST: FAIL');
    process.exitCode = 1;
  }
}

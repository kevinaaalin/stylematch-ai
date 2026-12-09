import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const probe = createServer();
probe.listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const directory = mkdtempSync(join(tmpdir(), 'stylematch-wallet-acceptance-'));
const adminToken = randomBytes(32).toString('hex');
const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, STYLEMATCH_POINTS_ADMIN_TOKEN: adminToken, ISAFE_API_PORT: String(port), ISAFE_API_HOST: '127.0.0.1', ISAFE_DB_PATH: join(directory, 'test.db'), ISAFE_DATA_DIR: directory, STYLEMATCH_SUBSCRIPTION_ACCEPTANCE: '1', ISAFE_LOCAL_TOKEN: 'isolated-test-only', OIDC_ISSUER: '', STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', SMTP_HOST: '', GOOGLE_GENAI_API_KEY: '', GEMINI_API_KEY: '' },
});
let logs = '';
child.stdout.on('data', chunk => { logs += chunk; });
child.stderr.on('data', chunk => { logs += chunk; });
const origin = `http://127.0.0.1:${port}`;
const headers = { Authorization: 'Bearer isolated-test-only', 'Content-Type': 'application/json', 'X-Tenant-Id': 'tenant-test', 'X-Organization-Id': 'org-test', 'X-User-Id': 'owner-test' };
async function call(path = '', payload, extraHeaders = {}) {
  const response = await fetch(`${origin}/api/v1/stylematch/subscription-wallets${path}`, { method: payload ? 'POST' : 'GET', headers: { ...headers, ...extraHeaders }, ...(payload ? { body: JSON.stringify(payload) } : {}), signal: AbortSignal.timeout(5000) });
  const body = await response.json();
  return { response, body };
}
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw new Error(`Isolated API exited: ${logs}`);
    try { ready = (await fetch(`${origin}/api/v1/health`, { signal: AbortSignal.timeout(500) })).ok; } catch { /* Wait for startup. */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'Isolated API starts');
  const payload = { plan_id: 'business', cycle: 'annual', payment_ref: 'http-fixture', confirm_local_test: true };
  assert.equal((await call('/local-activation', payload)).response.status, 403);
  payload.admin_token = adminToken;
  const created = await call('/local-activation', payload);
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.balance, 7200);
  const walletId = created.body.id;
  assert.equal((await call('/local-activation', payload)).body.balance, 7200);
  assert.equal((await call(`/${walletId}/members`, { user_id: 'designer-test' })).response.status, 403);
  assert.equal((await call(`/${walletId}/members`, { user_id: 'designer-test', admin_token: adminToken })).response.status, 200);
  assert.equal((await call('', undefined, { 'X-User-Id': 'designer-test' })).body.wallets[0].id, walletId);
  assert.equal((await call('', undefined, { 'X-Tenant-Id': 'other-tenant' })).body.wallets.length, 0);
  assert.equal((await call('', undefined, { Authorization: 'Bearer wrong' })).response.status, 401);
  assert.equal((await call('', undefined, { 'X-Forwarded-For': '203.0.113.1' })).response.status, 403);
  assert.ok(!(await call(`/${walletId}/image-charges`, { task_id: 'nonexistent' })).response.ok);
  assert.equal((await call()).body.wallets[0].balance, 7200);
  console.log('PASS isolated HTTP: activation, retry, member sharing, tenant isolation, authorization, proxy rejection, missing-output rejection. No real payments or images requested.');
} finally {
  if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
}

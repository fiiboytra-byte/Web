// Run with: npm test   (uses Node's built-in test runner, no extra packages)
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shoplane-'));
process.env.DATA_FILE = path.join(tmpDir, 'db.json');
const { createApp } = require('../src/app');

let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const call = async (method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers };
};

test('health and index', async () => {
  const h = await call('GET', '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.orders, 6000);
  const i = await call('GET', '/api');
  assert.ok(i.json.endpoints.length > 20);
});

test('summary matches the case study: 14% and $50,400 in October', async () => {
  const { json } = await call('GET', '/api/analytics/summary');
  assert.equal(json.month, '2026-10');
  assert.equal(json.cancellationRatePct, 14);
  assert.equal(json.estimatedHandlingCostUsd, 50400);
  assert.equal(json.topReason.reason, 'delivery_too_slow');
});

test('monthly trend rises from 6.1% to 14%', async () => {
  const { json } = await call('GET', '/api/analytics/monthly');
  assert.deepEqual(json.data.map((m) => m.ratePct), [6.1, 7.4, 8.9, 10.8, 12.6, 14]);
});

test('payback for Option B is under five months', async () => {
  const { json } = await call('GET', '/api/analytics/payback?optionId=OPT-B');
  assert.equal(json.monthlyHandlingSavingUsd, 27000);
  assert.ok(json.paybackMonths < 5);
});

test('orders: filter, paginate, sort', async () => {
  const { json } = await call('GET', '/api/orders?status=cancelled&month=2026-10&limit=10&sort=-orderValueUsd');
  assert.equal(json.total, 140);
  assert.equal(json.data.length, 10);
  assert.ok(json.data[0].orderValueUsd >= json.data[9].orderValueUsd);
  const bad = await call('GET', '/api/orders?sort=nope');
  assert.equal(bad.status, 400);
});

test('order lifecycle: create, cancel, block late cancel', async () => {
  const created = await call('POST', '/api/orders', { channel: 'app', paymentMethod: 'card', orderValueUsd: 59.9, orderDate: '2026-11-20' });
  assert.equal(created.status, 201);
  assert.equal(created.json.status, 'placed');

  const cancelled = await call('POST', `/api/orders/${created.json.id}/cancel`, { reason: 'changed_mind', hoursToCancel: 1.5 });
  assert.equal(cancelled.json.status, 'cancelled');

  const second = await call('POST', '/api/orders', { channel: 'web', paymentMethod: 'wallet', orderValueUsd: 120 });
  await call('PATCH', `/api/orders/${second.json.id}`, { status: 'picked' });
  const late = await call('POST', `/api/orders/${second.json.id}/cancel`, { reason: 'changed_mind' });
  assert.equal(late.status, 409);

  const skip = await call('PATCH', `/api/orders/${second.json.id}`, { status: 'delivered' });
  assert.equal(skip.status, 409);

  const invalid = await call('POST', '/api/orders', { channel: 'fax', orderValueUsd: -1 });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.json.error.details.length >= 2);
});

test('requirements CRUD with typed ids and traceability', async () => {
  const list = await call('GET', '/api/requirements?type=functional&priority=Must');
  assert.ok(list.json.data.every((r) => r.type === 'functional' && r.priority === 'Must'));

  const created = await call('POST', '/api/requirements', { type: 'functional', title: 'Let customers change delivery date', priority: 'Could', status: 'Draft', tracesTo: 'BR-03' });
  assert.equal(created.status, 201);
  assert.equal(created.json.id, 'FR-09');

  const patched = await call('PATCH', '/api/requirements/FR-09', { status: 'Approved' });
  assert.equal(patched.json.status, 'Approved');

  const trace = await call('GET', '/api/requirements/BR-03/trace');
  assert.ok(trace.json.tracedBy.some((r) => r.id === 'FR-09'));

  const del = await call('DELETE', '/api/requirements/FR-09');
  assert.equal(del.status, 204);
  assert.equal((await call('GET', '/api/requirements/FR-09')).status, 404);
});

test('stakeholders and risks validate enums', async () => {
  const bad = await call('POST', '/api/stakeholders', { name: 'Legal', role: 'Counsel', influenceLevel: 'Huge', interestLevel: 'Low' });
  assert.equal(bad.status, 400);
  const ok = await call('POST', '/api/risks', { risk: 'Peak season freeze delays Phase 3', likelihood: 'Medium', impact: 'High', status: 'Open' });
  assert.equal(ok.json.id, 'RK-05');
});

test('checklist toggles', async () => {
  const r = await call('PATCH', '/api/checklist/d1', { done: true });
  assert.equal(r.json.done, true);
  const all = await call('GET', '/api/checklist');
  assert.equal(all.json.done, 1);
});

test('CSV export', async () => {
  const r = await call('GET', '/api/export/orders.csv?status=cancelled&month=2026-10');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.equal(r.text.trim().split('\n').length, 141);
});

test('unknown endpoint and bad JSON', async () => {
  assert.equal((await call('GET', '/api/nope')).status, 404);
  const res = await fetch(`${base}/api/risks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
});

test('website is served', async () => {
  const r = await call('GET', '/');
  assert.equal(r.status, 200);
  assert.match(r.text, /ShopLane Cancellations Case Study/);
});

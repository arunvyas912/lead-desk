import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});

test('sales manager can only see sales team leads', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Sales Customer',
      email: 'sales@example.com',
      message: 'Sales enquiry',
      team: 'sales',
    },
  });

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Accounts Customer',
      email: 'accounts@example.com',
      message: 'Accounts enquiry',
      team: 'accounts',
    },
  });

  const res = await t.request('/api/leads', { userId: 2 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].team, 'sales');

  await t.close();
});
test('lead list includes owner name and notes count', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'member', team: 'sales' });

  const lead = t.db.prepare(`
    INSERT INTO leads (name, email, message, owner_id)
    VALUES (?, ?, ?, ?)
  `).run('Test Customer', 'test@example.com', 'Need details', 2);

  t.db.prepare(`
    INSERT INTO notes (lead_id, author_id, body, content)
    VALUES (?, ?, ?, ?)
  `).run(Number(lead.lastInsertRowid), 1, 'Follow up', 'Follow up');

  const res = await t.request('/api/leads', { userId: 1 });

  assert.equal(res.status, 200);
  assert.equal(res.body[0].owner_name, 'User 2');
  assert.equal(res.body[0].notes_count, 1);

  await t.close();
});
test('dashboard stats count leads from database for current IST day', async () => {
  const t = await startTestServer({
    clock: () => new Date('2026-12-25T03:30:00.000Z'),
  });

  // Lead created today in IST (25 December, 10:00 AM IST).
  t.db.prepare(`
    INSERT INTO leads (name, email, message, created_at)
    VALUES (?, ?, ?, ?)
  `).run(
    'Today Customer',
    'today@example.com',
    'Hello',
    '2026-12-25T04:30:00.000Z'
  );

  // Lead created yesterday in IST.
  t.db.prepare(`
    INSERT INTO leads (name, email, message, created_at)
    VALUES (?, ?, ?, ?)
  `).run(
    'Yesterday Customer',
    'yesterday@example.com',
    'Hello',
    '2026-12-24T18:00:00.000Z'
  );

  const res = await t.request('/api/stats');

  assert.equal(res.status, 200);
  assert.equal(res.body.leadsToday, 1);

  await t.close();
});

test('duplicate submission creates only one lead and one thank-you email', async () => {
  const t = await startTestServer();

  const submission = {
    name: 'Duplicate Customer',
    email: 'duplicate@example.com',
    message: 'Need information',
    submission_id: 'unique-submission-123',
  };

  const first = await t.request('/api/leads', {
    method: 'POST',
    body: submission,
  });

  const second = await t.request('/api/leads', {
    method: 'POST',
    body: submission,
  });

  const leadCount = t.db
    .prepare('SELECT COUNT(*) AS count FROM leads')
    .get().count;

  const emailCount = t.db
    .prepare('SELECT COUNT(*) AS count FROM outbox')
    .get().count;

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(first.body.id, second.body.id);
  assert.equal(leadCount, 1);
  assert.equal(emailCount, 1);

  await t.close();
});

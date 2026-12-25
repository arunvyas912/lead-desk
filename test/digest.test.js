import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestWindow } from '../server/lib/digest.js';

test('digest window uses IST midnight boundaries', () => {
  const now = new Date('2026-12-25T03:30:00.000Z');
  const { ymd, start, end } = digestWindow(now);

  assert.equal(ymd, '2026-12-24');
  assert.equal(start.toISOString(), '2026-12-23T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-24T18:30:00.000Z');
});
test('daily digest includes leads submitted late at night in IST', async () => {
  const { openDb, migrate } = await import('../server/db.js');
  const { runDigest } = await import('../server/lib/digest.js');

  const db = openDb();

  try {
    migrate(db);

    db.prepare(`
      INSERT INTO leads (name, email, message, created_at)
      VALUES (?, ?, ?, ?)
    `).run(
      'Late Night Customer',
      'late@example.com',
      'Need information',
      '2026-12-24T18:15:00.000Z'
    );

    let sentEmail;

    const mailer = {
      async send(email) {
        sentEmail = email;
      },
    };

    const result = await runDigest(
      db,
      mailer,
      new Date('2026-12-25T03:30:00.000Z')
    );

    assert.equal(result.count, 1);
    assert.equal(result.leads[0].name, 'Late Night Customer');
    assert.ok(sentEmail.body.includes('Late Night Customer'));
  } finally {
    db.close();
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const migrationsDir = join(projectRoot, 'server', 'migrations');

test('migration preserves existing notes when adding content column', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'lead-desk-'));
  const oldMigrationsDir = join(tempDir, 'old-migrations');
  mkdirSync(oldMigrationsDir);

  const db = openDb();

  try {
    // Apply only migrations 001 and 002 first.
    for (const file of ['001_init.sql', '002_notes.sql']) {
      copyFileSync(
        join(migrationsDir, file),
        join(oldMigrationsDir, file),
      );
    }
    migrate(db, oldMigrationsDir);

    // Create an existing user, lead and note.
    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'Test User', 'test@example.com', 'admin', 'sales')"
    ).run();

    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (1, 'Customer', 'customer@example.com', 'Hello')"
    ).run();

    db.prepare(
      'INSERT INTO notes (lead_id, author_id, body) VALUES (1, 1, ?)'
    ).run('Customer asked for a callback');

    // Apply migration 003 to the existing database.
    migrate(db, migrationsDir);

    const note = db.prepare(
      'SELECT body, content FROM notes WHERE lead_id = 1'
    ).get();

    assert.equal(note.content, note.body);
  } finally {
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('performance indexes exist for leads and notes queries', () => {
  const db = openDb();

  try {
    migrate(db);

    const indexes = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index'"
    ).all().map((row) => row.name);

    assert.ok(indexes.includes('idx_leads_team_created_at'));
    assert.ok(indexes.includes('idx_leads_created_at'));
    assert.ok(indexes.includes('idx_notes_lead_id'));
    assert.ok(indexes.includes('idx_leads_submission_id'));
  } finally {
    db.close();
  }
});

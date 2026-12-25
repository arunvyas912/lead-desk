# Incident Report – Lead Desk

## Overview

This document describes the root causes, fixes, and tests implemented for the six reported issues in the Lead Desk application.

---

## 1. Late-night leads missing from the daily summary

**Root cause:**

The digest window calculated its start time using the server's local timezone. The application runs in AWS Lambda, where the operating system timezone is not guaranteed to be IST. This caused incorrect date boundaries and excluded some late-night leads.

**Fix:**

- Calculate the digest date using an explicit IST offset of UTC+05:30.
- Create the start boundary using IST midnight.
- Calculate the end boundary as the next IST midnight.
- Use an exclusive end condition (`created_at < end`) when querying leads.

**Testing:**

Added tests in `test/digest.test.js` to verify IST midnight boundaries and confirm that late-night leads are included in the daily digest.

---

## 2. Dashboard "Leads today" counter resets

**Root cause:**

The counter was stored in an in-memory variable inside the Express application. AWS Lambda can run multiple instances, and instances can restart or be frozen. Each instance therefore maintained a separate counter, causing incorrect totals.

**Fix:**

- Removed the in-memory counter.
- Calculate the current date using IST.
- Query the database with `COUNT(*)` for leads created within the current IST day.

**Testing:**

Added a test in `test/leads.test.js` that inserts leads for today and yesterday and verifies that only today's leads are counted.

---

## 3. Leads list performance is slow

**Root cause:**

The leads endpoint used multiple database queries for every lead to fetch owner information and note counts. This created an N+1 query problem. The database also lacked indexes for frequently used filters and joins.

**Fix:**

- Replaced repeated queries with a single SQL query using `LEFT JOIN` and aggregation.
- Added an index on `(team, created_at DESC)`.
- Added an index on `(created_at DESC)`.
- Added an index on `notes(lead_id)`.

**Testing:**

Added tests to verify that the leads list returns owner names and note counts. Added migration tests to verify that the performance indexes exist.

---

## 4. Sales manager can see Accounts team leads

**Root cause:**

The `leadScope()` function allowed every manager to access all leads without checking their team.

**Fix:**

Updated `server/lib/access.js`:

- Admin users can access all leads.
- Managers can access leads belonging only to their own team.
- Members can access leads belonging to their team that are unassigned or assigned to them.

**Testing:**

Added a test verifying that a Sales manager cannot see Accounts team leads.

---

## 5. Existing notes disappeared after migration

**Root cause:**

Migration `003_notes_content.sql` contained an incorrect condition:

`WHERE content IS NOT NULL`

Existing notes had `NULL` in the newly added `content` column, so their old `body` values were not copied.

**Fix:**

Added migration `004_backfill_note_content.sql`:

```sql
UPDATE notes
SET content = body
WHERE content IS NULL;
```

The existing migrations were kept unchanged to avoid modifying migrations that may already have run in production.

**Testing:**

Added a migration test that creates an existing note using the old schema, applies the new migration, and verifies that the original note content is preserved.

---

## 6. Duplicate leads and thank-you emails

**Root cause:**

The enquiry endpoint accepted a `submission_id` but did not use it to prevent duplicate submissions. Repeated requests could create multiple leads and send multiple thank-you emails.

**Fix:**

- Added migration `006_prevent_duplicate_submissions.sql`.
- Cleaned up existing duplicate submission IDs while retaining the earliest lead for each ID.
- Added a partial unique index on `submission_id` for non-NULL values.
- Updated the enquiry endpoint to check for an existing submission before inserting.
- Handled simultaneous requests using the unique index.
- Sent the thank-you email only after a new lead was inserted.
- Returned the existing lead ID for duplicate submissions without sending another email.

**Testing:**

Added a test in `test/leads.test.js` that submits the same submission ID twice and verifies that only one lead and one thank-you email are created.

---

## Test Results

All tests were executed using:

```bash
node --test
```

**Result:**
- Total tests: 13
- Passed: 13
- Failed: 0

The test suite covers digest calculations, lead creation, access control, dashboard statistics, performance-related behavior, duplicate submissions, and database migrations.

---

## Conclusion

All six reported issues have been addressed with code changes, database migrations, and automated tests. Existing migration files were preserved, and new fixes were added through separate migration files.
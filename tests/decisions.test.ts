import test from 'node:test';
import assert from 'node:assert/strict';
import express from '../mdm-api/node_modules/express/index.js';
import router from '../mdm-api/src/routes/axway.ts';
import pool from '../mdm-api/src/db.ts';

// Exercise real HTTP decision handlers with a fake PG boundary, never a live database.
async function decisionCheck(t, { user, decision = 'APPROVE', request = {}, currentName = 'Example Meridian SA', failEvent = false }) {
  const statements = [];
  const cr = { id: 1, status: 'PENDING', customer_id: 'fixture', golden_id: 'GR-TEST',
    field_name: 'legal_name', field_label: 'Account Name', approver_role: 'FINANCE',
    requested_by: 'claire.dubois@example.com', source_system: 'SFDC_AXWAY',
    old_value: 'Example Meridian SA', new_value: 'Example Meridian Group', ...request };
  const client = {
    release() {},
    async query(sql, binds) {
      statements.push({ sql, binds });
      if (sql.includes('SELECT * FROM mdm.change_request')) return { rows: [cr] };
      if (sql.includes('SELECT * FROM mdm.customer')) return { rows: [{ legal_name: currentName }] };
      if (sql.includes('INSERT INTO mdm.sync_event') && failEvent) throw new Error('Injected test failure');
      if (sql.includes('UPDATE mdm.change_request')) return { rows: [{ ...cr, status: binds[1] }] };
      return { rows: [] };
    },
  };
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(pool, 'query', async () => ({ rows: [{ email: user, display_name: 'Test', role: 'STEWARD', country_scope: null, is_active: true }] }));
  const app = express();
  app.use(express.json());
  app.use('/api/axway', router);
  app.use((error, req, res, next) => res.status(500).json({ error: 'test boundary failure' }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/axway/change-requests/1/decision`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-mdm-user': user },
      body: JSON.stringify({ decision, comment: 'Test decision' }),
    });
    return { status: response.status, body: await response.json(), statements };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('Sales cannot decide a Finance-owned change', async t => {
  const result = await decisionCheck(t, { user: 'jessica.miller@example.com' });
  assert.equal(result.status, 403);
  assert.ok(!result.statements.some(item => item.sql.startsWith('UPDATE mdm.customer')));
});
test('four-eyes prevents self approval even for admin', async t => {
  const result = await decisionCheck(t, { user: 'claire.dubois@example.com' });
  assert.equal(result.status, 403);
});
test('stale current value prevents approval', async t => {
  const result = await decisionCheck(t, { user: 'marc.lefevre@example.com', currentName: 'Changed elsewhere' });
  assert.equal(result.status, 409);
  assert.ok(!result.statements.some(item => item.sql.startsWith('UPDATE mdm.customer')));
});
test('Finance approval writes value and simulated Workday event in transaction', async t => {
  const result = await decisionCheck(t, { user: 'marc.lefevre@example.com' });
  assert.equal(result.status, 200); assert.equal(result.body.status, 'APPROVED');
  assert.ok(result.statements.some(item => item.sql.startsWith('UPDATE mdm.customer')));
  const event = result.statements.find(item => item.sql.includes('INSERT INTO mdm.sync_event'));
  assert.equal(event.binds[2], 'WORKDAY');
  assert.ok(result.statements.some(item => item.sql === 'COMMIT'));
});
test('Finance rejection preserves value and prepares source rejection', async t => {
  const result = await decisionCheck(t, { user: 'marc.lefevre@example.com', decision: 'REJECT' });
  assert.equal(result.status, 200); assert.equal(result.body.status, 'REJECTED');
  assert.ok(!result.statements.some(item => item.sql.startsWith('UPDATE mdm.customer')));
  const event = result.statements.find(item => item.sql.includes('INSERT INTO mdm.sync_event'));
  assert.equal(event.binds[2], 'SFDC_AXWAY'); assert.equal(event.binds[3], 'CHANGE_REJECTED');
});
test('second decision is refused', async t => {
  const result = await decisionCheck(t, { user: 'marc.lefevre@example.com', request: { status: 'APPROVED' } });
  assert.equal(result.status, 409);
});
test('event-write failure requests rollback rather than commit', async t => {
  const result = await decisionCheck(t, { user: 'marc.lefevre@example.com', failEvent: true });
  assert.equal(result.status, 500);
  assert.ok(result.statements.some(item => item.sql === 'ROLLBACK'));
  assert.ok(!result.statements.some(item => item.sql === 'COMMIT'));
});

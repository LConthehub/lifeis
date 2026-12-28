// Closing the phone's share sheet is not a failed backup. Run: node --test frontend/tests/handOver.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedShareSheet } from '../src/device/handOver.js';

test('closing the share sheet is told apart from a real failure', () => {
  assert.equal(closedShareSheet(new Error('Share canceled')), true);
  assert.equal(closedShareSheet(new Error('Share cancelled')), true);
  assert.equal(closedShareSheet({ code: 'CANCELED', message: '' }), true);
  assert.equal(closedShareSheet(new Error('Dismissed')), true);
  assert.equal(closedShareSheet(new Error('No space left on device')), false);
  assert.equal(closedShareSheet(undefined), false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCrashReport } from './crash-report';

test('recognizes fatal JavaScript errors and Android exit reasons that need investigation', () => {
  assert.equal(isCrashReport('js', 'js-fatal'), true);
  for (const reason of ['crash', 'crash-native', 'anr', 'initialization-failure', 'low-memory']) {
    assert.equal(isCrashReport('exit', reason), true, reason);
  }
});

test('excludes performance traces, download diagnostics and ambiguous exits', () => {
  const events = [
    ['perf', 'chat-back'],
    ['update', 'download-stalled'],
    ['update', 'download-failed'],
    ['update', 'crash'],
    ['exit', 'exit-self'],
    ['exit', 'signaled'],
    ['exit', 'dependency-died'],
    ['exit', 'other'],
    ['exit', 'unknown'],
    ['js', 'non-fatal'],
    [null, null],
  ];
  for (const [kind, reason] of events) {
    assert.equal(isCrashReport(kind, reason), false, `${kind}/${reason}`);
  }
});

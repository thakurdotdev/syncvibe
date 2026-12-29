import { test } from 'node:test';
import assert from 'node:assert/strict';
import { romanizeLyrics } from './romanize.service';

const reply = (content: unknown) => ({
  finish_reason: 'stop',
  message: { content: JSON.stringify(content) },
});
test('converts Urdu once per distinct line without sending timestamps, credits or English lines', async () => {
  const original =
    '[ar:گلوکار]\r\n[00:03.50][01:04.100] بھلا دینا\r\n\r\n[00:07] Hello\r\n[01:09]بھلا دینا';
  const result = await romanizeLyrics(original, async (payload) => {
    const messages = payload.messages as Array<{ content: string }>;
    assert.deepEqual(JSON.parse(messages[1]!.content), { line0: 'بھلا دینا' });
    return reply({ line0: 'bhula dena' });
  });
  assert.equal(result, original.replaceAll('بھلا دینا', 'bhula dena'));
});
test('rejects incomplete output, fabricated timing, untranslated text and extra lines', async () => {
  for (const line0 of [null, '', '[00:00] made up', 'one\ntwo', 'بھلا دینا']) {
    await assert.rejects(romanizeLyrics('بھلا دینا', async () => reply({ line0 })));
  }
  await assert.rejects(romanizeLyrics('بھلا دینا', async () => null));
  await assert.rejects(romanizeLyrics('بھلا دینا', async () => reply({ line1: 'different' })));
  await assert.rejects(romanizeLyrics('Roman lyrics'), /already/);
});

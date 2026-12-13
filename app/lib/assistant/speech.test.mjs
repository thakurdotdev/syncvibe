import assert from 'node:assert/strict';
import { it } from 'node:test';
import { titleAlternatives } from './commands.ts';

const first = { text: 'Play Chana Meriya by Arijit Singh.', confidence: 0.85 };
const second = { text: 'Play Channa Mereya by Arijit Singh', confidence: 0.72 };
it('keeps distinct title spellings with the same request and singer', () => {
  assert.deepEqual(titleAlternatives([first, second, second, first]), ['channa mereya']);
  assert.deepEqual(
    titleAlternatives([{ text: 'Chana Meriya bajao' }, { text: 'Channa Mereya bajao' }]),
    ['channa mereya']
  );
  assert.deepEqual(titleAlternatives([{ text: 'चन्ना मेरया बजाओ' }, { text: 'चन्ना मेरेया बजाओ' }]), [
    'चन्ना मेरेया',
  ]);
  assert.deepEqual(titleAlternatives([first]), []);
});
it('excludes weak recognitions, changed artists, other commands and private details', () => {
  for (const candidate of [
    { ...second, confidence: 0.45 },
    { text: 'Play Channa Mereya by KK' },
    { text: 'Play Channa Mereya' },
    { text: 'Send Channa Mereya to Arijit Singh' },
    { text: 'Play Channa Mereya 123456 by Arijit Singh' },
    { text: 'Play Channa Mereya and stop by Arijit Singh' },
  ])
    assert.deepEqual(titleAlternatives([first, candidate]), []);
  for (const text of [
    'Send hi to Pankaj',
    'Cancel',
    'yes',
    'Next',
    'Play my OTP 123456',
    'Make a playlist and play it',
  ])
    assert.deepEqual(titleAlternatives([{ text }, second]), []);
});

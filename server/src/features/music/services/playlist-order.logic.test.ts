import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_COPIED_SONGS,
  MAX_REORDER_ITEMS,
  parseItemIds,
  parseSongIds,
} from './playlist-order.logic';

describe('parseItemIds', () => {
  it('keeps the order it was given', () => {
    assert.deepEqual(parseItemIds([3, 1, 2]), [3, 1, 2]);
  });

  it('accepts ids sent as digit strings', () => {
    assert.deepEqual(parseItemIds(['3', 1]), [3, 1]);
  });

  it('keeps the first place of a repeated id', () => {
    assert.deepEqual(parseItemIds([2, 1, 2]), [2, 1]);
  });

  it('refuses anything that is not a list of row ids', () => {
    for (const raw of [undefined, null, 'x', {}, [], [0], [-1], [1.5], ['1 OR 1=1'], [true]]) {
      assert.equal(parseItemIds(raw), null, JSON.stringify(raw));
    }
  });

  it('refuses a list longer than any playlist', () => {
    const ids = Array.from({ length: MAX_REORDER_ITEMS + 1 }, (_, i) => i + 1);
    assert.equal(parseItemIds(ids), null);
  });
});

describe('parseSongIds', () => {
  it('takes ids or songs, in the order given', () => {
    assert.deepEqual(parseSongIds(['b', { id: 'a' }, { id: 7 }]), ['b', 'a', '7']);
  });

  it('keeps the first place of a repeated song', () => {
    assert.deepEqual(parseSongIds(['a', 'b', { id: 'a' }]), ['a', 'b']);
  });

  it('skips what is not a song id', () => {
    assert.deepEqual(parseSongIds([null, {}, '', 'a b', '../x', { id: true }, 'ok_1-2']), [
      'ok_1-2',
    ]);
  });

  it('is empty for anything but a list', () => {
    for (const raw of [undefined, null, 'a', {}]) assert.deepEqual(parseSongIds(raw), []);
  });

  it('stops at the most a new playlist starts with', () => {
    const many = Array.from({ length: MAX_COPIED_SONGS + 20 }, (_, i) => `s${i}`);
    const ids = parseSongIds(many);
    assert.equal(ids.length, MAX_COPIED_SONGS);
    assert.equal(ids[0], 's0');
  });
});

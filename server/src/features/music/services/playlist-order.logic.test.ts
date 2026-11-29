import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_REORDER_ITEMS, parseItemIds } from './playlist-order.logic';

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

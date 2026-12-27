import { it } from 'node:test';
import assert from 'node:assert/strict';
import { withTurn, withinTurn, turnId } from './turn';

it('isolates concurrent trace IDs and discards arbitrary input', async () => {
  const ids = await Promise.all(
    ['private input', undefined].map((id) =>
      withTurn(id, async () => {
        await Promise.resolve();
        return turnId();
      })
    )
  );
  assert.notEqual(ids[0], ids[1]);
  assert.notEqual(ids[0], 'private input');
  assert.equal(turnId(), undefined);
});
it('cancels non-cooperative reads and prevents new work', async () => {
  const controller = new AbortController();
  const pending = withinTurn(controller.signal, () => new Promise(() => {}));
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(
    withinTurn(controller.signal, () => assert.fail()),
    { name: 'AbortError' }
  );
});

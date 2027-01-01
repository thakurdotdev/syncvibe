import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profileDesign } from './profileDesign.ts';

test('expiry removes premium draft fields while retaining the selected free cover', () => {
  const data = {
    pro: true,
    cover: { id: '3' },
    theme: 'Spotlight',
    frame: 'Ring',
    title: 'Night owl',
    motion: 'Pulse',
  };
  const changes = { theme: '1', motion: 'Float', frame: 'Double', title: 'On repeat' };
  assert.equal(profileDesign(data, {}).theme, '3');
  assert.deepEqual(profileDesign(data, changes), changes);
  assert.deepEqual(profileDesign({ ...data, pro: false }, changes), {
    theme: '1',
    title: '',
    motion: '',
    frame: '',
  });
});

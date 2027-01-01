import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverUpload, profileDesign } from './profileDesign.ts';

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

test('returning from checkout unlocks Pro styling without losing the cover draft', () => {
  const data = { pro: false, cover: { id: '1' }, title: '', motion: '', frame: '' };
  const changes = { theme: '2' };
  const refreshed = { ...data, pro: true, frame: 'Ring' };
  assert.equal(profileDesign(data, changes).frame, '');
  assert.deepEqual(profileDesign(refreshed, changes), {
    theme: '2',
    title: '',
    motion: '',
    frame: 'Ring',
  });
});

test('cover uploads reject GIFs and unknown formats even with missing picker metadata', () => {
  const uri = 'content://picker/42';
  assert.equal(coverUpload({ uri, mimeType: 'image/gif', fileName: 'photo.jpg' }), null);
  assert.equal(coverUpload({ uri, fileName: 'photo.GIF', mimeType: 'image/jpeg' }), null);
  assert.equal(coverUpload({ uri: 'file:///cover.gif?source=picker' }), null);
  assert.equal(coverUpload({ uri, mimeType: 'image/heic' }), null);
  assert.equal(coverUpload({ uri }), null);
});

test('cover uploads infer supported types from names or MIME metadata', () => {
  const uri = 'content://picker/42';
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
    const mimeType = 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    assert.equal(coverUpload({ uri, fileName: 'Photo.' + ext.toUpperCase() }).mimeType, mimeType);
    assert.equal(coverUpload({ uri, mimeType }).mimeType, mimeType);
  }
});

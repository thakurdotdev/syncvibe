import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkThemeRevision,
  designFields,
  visibleCover,
  canSaveDesign,
  retainsFreeCover,
} from './theme-policy';

const free = { id: 1, status: 'published', premium: false };
const pro = { id: 2, status: 'published', premium: true };
const draft = { id: 3, status: 'draft', premium: false };
const archived = { id: 4, status: 'archived', premium: false };
const themes = [draft, pro, archived, free];

test('profiles fall back to a published free cover after expiry or archive', () => {
  assert.equal(visibleCover(themes, 2, true), pro);
  assert.equal(visibleCover(themes, 2, false), free);
  for (const id of [3, 4, 'Spotlight', undefined])
    assert.equal(visibleCover(themes, id, true), free);
});
test('free users can pick a free cover without unlocking Pro styling', () => {
  assert.equal(canSaveDesign(free, false, false), 204);
  assert.equal(canSaveDesign(free, false, true), 403);
  assert.equal(canSaveDesign(pro, false, false), 403);
  assert.equal(canSaveDesign(pro, true, true), 204);
  for (const cover of [draft, archived, null]) assert.equal(canSaveDesign(cover, true, false), 409);
});
test('the last published free cover cannot be archived or converted to Pro', () => {
  assert.equal(retainsFreeCover(themes, '1', 'archived', false), false);
  assert.equal(retainsFreeCover(themes, '1', 'published', true), false);
  assert.equal(retainsFreeCover(themes, '1', 'published', false), true);
  assert.equal(retainsFreeCover(themes, 2, 'archived', true), true);
});

test('editing or archiving a stale theme requires refreshing its revision', () => {
  const current = { revision: 3 };
  assert.equal(checkThemeRevision('1', 2, current), 412);
  assert.equal(checkThemeRevision('1', undefined, current), 412);
  assert.equal(checkThemeRevision('1', 3, current), 204);
  assert.equal(checkThemeRevision('1', 3), 404);
  assert.equal(checkThemeRevision(undefined, undefined), 204);
});
test('old theme writes and new cover saves use independent columns', () => {
  const extras = { title: 'Night owl', motion: 'Pulse', frame: 'Ring' };
  const profile = { theme: 'Stripes', ...designFields(2, extras) };
  assert.equal(profile.theme, 'Stripes');
  profile.theme = 'Spotlight';
  assert.equal(visibleCover(themes, profile.coverId, true), pro);
  assert.deepEqual(designFields(1, {}), { coverId: 1 });
});

test('partial edits preserve other devices’ changes and permit explicit clears only for Pro', () => {
  assert.equal(canSaveDesign(undefined, true, false), 400);
  assert.equal(canSaveDesign(undefined, true, true), 204);
  assert.equal(canSaveDesign(undefined, false, true), 403);
  const latest = { coverId: 2, title: 'Night owl', motion: 'Pulse', frame: 'Ring' };
  assert.deepEqual(
    { ...latest, ...designFields(undefined, { frame: '', motion: undefined }) },
    { ...latest, frame: '' }
  );
  assert.deepEqual({ ...latest, ...designFields(1, {}) }, { ...latest, coverId: 1 });
});

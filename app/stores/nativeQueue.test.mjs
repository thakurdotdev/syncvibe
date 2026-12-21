import assert from 'node:assert/strict';
import { it } from 'node:test';
import { syncQueueWindow } from './nativeQueue.ts';

const songs = Array.from({ length: 1000 }, (_, i) => ({ mediaId: String(i) }));

function playerAt(song) {
  const queue = [song];
  const player = {
    removeMediaItems: (start, end) => queue.splice(start, end - start),
    insertMediaItems: (index, tracks) => queue.splice(index, 0, ...tracks),
    addMediaItems: (tracks) => queue.push(...tracks),
  };
  return {
    queue,
    sync(current, playlist = songs) {
      const i = playlist.indexOf(current);
      const start = Math.max(0, i - 3);
      const active = queue.indexOf(current);
      assert.ok(active >= 0, 'native control must be able to reach the next item');
      syncQueueWindow(
        player,
        queue,
        active,
        playlist.slice(start, i),
        playlist.slice(i + 1, i + 4)
      );
      assert.equal(queue[i - start], current);
      assert.deepEqual(queue, playlist.slice(start, i + 4));
    },
  };
}

it('supports native Next and Previous through the entire playlist in a seven-track window', () => {
  const player = playerAt(songs[0]);
  for (const song of songs) player.sync(song);
  for (const song of songs.toReversed()) player.sync(song);
});

it('restores in the middle, follows reorders and retains the preloaded next item', () => {
  const player = playerAt(songs[50]);
  player.sync(songs[50]);
  const next = player.queue[4];
  player.sync(songs[50], [songs[60], songs[50], { ...next }, songs[49]]);
  assert.equal(player.queue[2], next);
  player.sync(songs[50], [songs[50]]);
});

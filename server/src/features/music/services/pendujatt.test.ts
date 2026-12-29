import assert from 'node:assert/strict';
import test from 'node:test';
import { songPage, downloadLink } from './pendujatt.service';

test('PenduJatt imports only accept the fixed song page and track download hosts', () => {
  const url = 'https://pendujatt.com.se/song/hona-tha-pyar-mp3-song';
  assert.equal(songPage(url + '?share=1'), url);
  for (const bad of [
    null,
    'https://pendujatt.com.se.other/song/a',
    url + '/../album',
    'http://pendujatt.com.se/song/a',
  ])
    assert.equal(songPage(bad), null);
  const media = 'https://bajaao.pendujatt.com.se/load/128/53257596/22501/Hona%20Tha%20Pyar.mp3';
  const tag = '<a class="pj-dlbtn pj-dl-track" data-song-id="22501" href="' + media + '">';
  assert.equal(downloadLink('<a href="other.mp3">' + tag), media);
  for (const bad of [
    tag.replace('bajaao', 'other'),
    tag.replace('22501', '22502'),
    tag.replace('pj-dl-track', 'related'),
  ])
    assert.equal(downloadLink(bad), null);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { songPage, downloadLink, penduResults } from './pendujatt.service';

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

test('song search promotes exact titles and skips duplicate, album and external links', () => {
  const row = (url: string, title: string) =>
    `<a href="${url}"><span class="pj-chart-t">${title}</span><span class="pj-chart-a">Atif &amp; Hadiqa</span></a>`;
  const base = 'https://pendujatt.com.se';
  const url = base + '/song/hona-tha-pyar';
  const html =
    row(base + '/song/other', 'Other') +
    row(base + '/album/bol', 'Hona Tha Pyar') +
    row(url, 'Hona Tha Pyar') +
    row(url, 'Duplicate') +
    row('https://example.org/song/a', 'Other');
  const results = penduResults(html, 'hona tha pyar');
  assert.equal(results.length, 2);
  assert.deepEqual(results[0], { url, title: 'Hona Tha Pyar', artist: 'Atif & Hadiqa' });
  assert.deepEqual(penduResults('<p>Nothing found</p>', 'missing'), []);
});

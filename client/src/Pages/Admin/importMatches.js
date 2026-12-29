const normalize = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export const recordingTitle = (name) =>
  name
    .replace(/\s*\(From .+\)$/i, '')
    .trim()
    .slice(0, 120);
const credits = (value) => value.split(/[,;&]/).map(normalize).filter(Boolean);
const artistMatches = (track, artist) =>
  credits(track.artist).some((name) => credits(artist).includes(name));

export function matchingAlbum(track, albums) {
  if (!track.year) return null;
  const exact = albums.filter(
    (item) => normalize(item.name) === normalize(track.album) && Number(item.year) === track.year
  );
  return exact.length === 1 ? exact[0] : null;
}

export function catalogMatch(track, songs) {
  return (
    songs.find((song) => song.id === 'upload-' + track.id) ??
    songs.find(
      (song) =>
        normalize(recordingTitle(song.name || '')) === normalize(recordingTitle(track.name)) &&
        Math.abs(Number(song.duration) - track.duration) <= 4 &&
        artistMatches(track, (song.artist_map?.primary_artists ?? []).map((a) => a.name).join(','))
    )
  );
}

export function audioMatches(track, downloads, streams) {
  const title = normalize(recordingTitle(track.name));
  const candidates = [];
  for (const item of downloads) {
    const base = recordingTitle(item.title);
    if (normalize(base) !== title || !artistMatches(track, item.artist)) continue;
    const from = item.title.slice(base.length).match(/\(From ["“]?(.+?)["”]?\)$/i)?.[1];
    if (
      from &&
      normalize(from) !== normalize(track.album) &&
      normalize(from) !== normalize(track.name.match(/\(From (.+)\)$/i)?.[1])
    )
      continue;
    // PenduJatt search has no duration. Verify the actual bytes on preview.
    candidates.push({ item, source: 'PenduJatt', score: from ? 90 : 80 });
  }
  for (const item of streams) {
    if (!item.artistMatch || item.delta > 10) continue;
    const score =
      75 + (item.delta <= 3 ? 10 : 0) + (item.albumMatch ? 5 : 0) + (item.verified ? 10 : 0);
    candidates.push({ item, source: 'Audius', score });
  }
  return candidates.sort((a, b) => b.score - a.score);
}

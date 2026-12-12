// Take one distinct track per artist each round, filling gaps from the remaining lists.
export function interleave<T>(groups: T[][], limit: number, key: (song: T) => string) {
  const seen = new Set<string>();
  const queues = groups.map((group) => group.values());
  const songs: T[] = [];
  while (songs.length < limit) {
    const before = songs.length;
    for (const queue of queues) {
      for (let next = queue.next(); !next.done; next = queue.next()) {
        const title = key(next.value);
        if (seen.has(title)) continue;
        seen.add(title);
        songs.push(next.value);
        break;
      }
      if (songs.length === limit) break;
    }
    if (songs.length === before) break;
  }
  return songs;
}

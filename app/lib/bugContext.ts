// Route parameters, titles and user content must never become diagnostic labels.
const screens = new Map([
  ['home', 'Home'],
  ['playlist', 'Library'],
  ['group-music', 'Rooms'],
  ['chat', 'Chat'],
  ['message', 'Chat'],
  ['search', 'Search'],
  ['albums', 'Album'],
  ['artist', 'Artist'],
  ['playlists', 'Playlist'],
  ['user-playlist', 'Playlist'],
  ['browse', 'Browse'],
  ['assistant', 'Assistant'],
  ['appearance', 'Appearance'],
  ['liked', 'Liked songs'],
]);
type Event = { label: string; at: number };
let events: Event[] = [];
function remember(label: string) {
  const at = Date.now();
  if (events.at(-1)?.label === label) events.pop();
  events.push({ label, at });
  events = events.slice(-6);
}
export const bugContext = {
  screen(name: string) {
    const label = screens.get(name);
    if (label) remember(label);
  },
  event(label: 'Player' | 'Queue' | 'Background' | 'Resumed') {
    remember(label);
  },
  snapshot() {
    const now = Date.now();
    return events
      .filter(({ at }) => now >= at && now - at < 300000)
      .map(({ label }) => label)
      .join(' → ');
  },
  clear() {
    events = [];
  },
};

import type { PlayerDevice, sessionState } from '@/stores/playerSessionStore';

type DeviceSession = Pick<
  ReturnType<typeof sessionState>,
  'live' | 'deviceId' | 'devices' | 'playback'
>;
type Target = 'otherPhone' | 'here' | 'other' | 'there' | 'mobile' | 'computer' | { name: string };
const key = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// Only use connected devices belonging to the signed-in listener. A title like "In the End"
// must still reach music search when it isn't a device command.
export function deviceCommand(input: string, devices: PlayerDevice[]): Target | 'invalid' | null {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:please |can you |could you )/, '');
  if (/^(?:is (?:phone|device) (?:pe|par)|yahan|yaha) (?:bajao|chalao|play karo)$/.test(text))
    return 'here';
  if (/^(?:dusre|doosre) device (?:pe|par) (?:bajao|chalao|play karo)$/.test(text)) return 'other';
  if (text === 'another' && devices.length === 2) return 'other';
  if (/^(?:another|the other|other) device$/.test(text)) return 'other';
  const command = text.match(
    /^(?:play|resume|continue|switch|transfer|move)(?: (?:it|this song|the song|this music|my music|the music|music|playback))? (?:(on|in|to) )?(.+)$/
  );
  if (!command) return null;
  const raw = command[2]!;
  if (/^(?:here|this (?:device|phone|mobile))$/.test(raw) || (command[1] && raw === 'this'))
    return 'here';
  if (/^(?:there|that device)$/.test(raw) || (command[1] && raw === 'that')) return 'there';
  if (/^(?:that|another|(?:the )?other) (?:phone|mobile)$/.test(raw)) return 'otherPhone';
  if (
    /^(?:another|(?:(?:my|the) )?other)(?: device| one)?$/.test(raw) &&
    (command[1] || raw.endsWith('device'))
  )
    return 'other';
  if (!command[1]) return /\bdevices?\b/.test(raw) ? 'invalid' : null;
  const name = raw.replace(/^(?:my |the )/, '');
  if (/^(?:phone|mobile|smartphone)$/.test(name)) return 'mobile';
  if (/^(?:computer|laptop|desktop|pc)$/.test(name)) return 'computer';
  const label = name.replace(/^(?:device (?:called |named )?)/, '');
  if (
    label &&
    key(label) &&
    (name.startsWith('device ') ||
      devices.some((d) => key(d.name) === key(label)) ||
      /^(?:chrome|firefox|safari|edge|windows|linux|mac|android|iphone|ipad)$/.test(label))
  )
    return { name: label };
  return /\b(?:device|devices|laptop|desktop|phone|computer)\b/.test(name) ? 'invalid' : null;
}

export function destinationDevice(target: Target, state: DeviceSession) {
  const { live, deviceId, devices, playback } = state;
  if (!live || !deviceId || !devices.some((d) => d.deviceId === deviceId))
    throw new Error('Wait for your devices to reconnect.');
  const active = playback?.active?.deviceId;
  const origin = devices.some((d) => d.deviceId === active) ? active : deviceId;
  const candidates = devices.filter((device) => {
    switch (target) {
      case 'otherPhone':
        return device.mobile && device.deviceId !== deviceId;
      case 'here':
        return device.deviceId === deviceId;
      case 'other':
        return device.deviceId !== origin;
      case 'there':
        return device.deviceId !== deviceId;
      case 'mobile':
        return device.mobile;
      case 'computer':
        return !device.mobile;
      default:
        return key(device.name) === key(target.name);
    }
  });
  if (typeof target === 'object' && !candidates.length) {
    const name = key(target.name);
    if (name.length >= 3)
      candidates.push(
        ...devices.filter((d) => (' ' + key(d.name) + ' ').includes(' ' + name + ' '))
      );
  }
  if (!candidates.length)
    throw new Error('No matching device is connected. Open SyncVibe on the other device.');
  if (candidates.length !== 1) {
    const names = [...new Set(candidates.map((d) => d.name))];
    throw new Error(
      names.length === 1
        ? 'Several devices have the same name. Choose one in the player.'
        : 'Which device? Say “Play on” followed by ' + names.slice(0, 4).join(' or ') + '.'
    );
  }
  return candidates[0]!;
}

export function resolveDevice(target: Target, state: DeviceSession) {
  const device = destinationDevice(target, state);
  const { playback, deviceId } = state;
  if (!playback?.itemId || !playback.song?.id) throw new Error('Choose a song first.');
  const active = playback.active?.deviceId;
  return {
    device,
    local: device.deviceId === deviceId,
    itemId: playback.itemId,
    songId: playback.song.id,
    already: active === device.deviceId && playback.activeOnline && playback.timeline.playing,
  };
}

export function transferConfirmed(goal: ReturnType<typeof resolveDevice>, state: DeviceSession) {
  const playback = state.playback;
  return (
    state.live &&
    playback?.active?.deviceId === goal.device.deviceId &&
    playback.activeOnline &&
    playback.timeline.playing &&
    playback.itemId === goal.itemId &&
    playback.song?.id === goal.songId
  );
}

// Two phrasings can agree even when recognizer transcripts differ. Never equate different
// destinations just because they happen to resolve to the same player at this instant.
export function sameDeviceRequest(a: string, b: string, devices: PlayerDevice[]) {
  const first = deviceCommand(a, devices);
  const other = deviceCommand(b, devices);
  // Only ordinary music requests may fall through to title spelling recovery.
  if (!first && !other) return null;
  if (!first || first === 'invalid') return false;
  if (typeof first === 'string') return first === other;
  return !!other && typeof other === 'object' && key(first.name) === key(other.name);
}

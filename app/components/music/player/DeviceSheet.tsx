import SwipeableModal from '@/components/SwipeableModal';
import PressableScale from '@/components/ui/PressableScale';
import { CachedImage } from '@/components/ui/CachedImage';
import { useTheme } from '@/context/ThemeContext';
import { changeDeviceVolume, localVolume, transferTo } from '@/lib/player';
import { blurredArt } from '@/lib/artwork';
import { alpha } from '@/lib/color';
import {
  useLinkNotice,
  usePlayerSessionStore,
  usePlayingOn,
  type PlayerDevice,
} from '@/stores/playerSessionStore';
import { usePlayerStore } from '@/stores/playerStore';
import Feather from '@expo/vector-icons/Feather';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { memo, useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CustomSlider } from '../MusicCards';
import { PlayingBars } from '../PlayingBars';

const iconOf = (device: PlayerDevice) => (device.mobile ? 'smartphone' : 'monitor');

function ArtworkTint() {
  const uri = usePlayerStore((s) => s.currentSong?.image?.[0]?.link);
  return uri ? <CachedImage {...blurredArt(uri, 40)} style={styles.tint} /> : null;
}

function OutputVolume({
  id,
  level,
  local,
  beforeMute,
}: {
  id: string;
  level?: number;
  local: boolean;
  beforeMute?: number;
}) {
  const { colors } = useTheme();
  const previous = useRef(0.5);
  const [localLevel, setLocalLevel] = useState(() => (local ? localVolume() : undefined));
  const value = level ?? localLevel;
  const [reset, setReset] = useState(0);
  const [saving, setSaving] = useState(false);
  const change = useCallback(
    async (next: number) => {
      if (saving || value === undefined) return;
      if (value > 0) previous.current = value;
      setSaving(true);
      try {
        await changeDeviceVolume(id, Math.round(next * 100) / 100);
        if (local) setLocalLevel(localVolume());
      } finally {
        // CustomSlider holds its last gesture until the value changes, including on failed sends.
        setReset((n) => n + 1);
        setSaving(false);
      }
    },
    [id, local, saving, value]
  );
  if (value === undefined) return null;
  return (
    <View style={styles.volume} pointerEvents={saving ? 'none' : 'auto'}>
      <PressableScale
        style={styles.mute}
        accessibilityRole='button'
        accessibilityLabel={value ? 'Mute' : 'Unmute'}
        onPress={() => void change(value ? 0 : (beforeMute ?? previous.current))}
      >
        <Feather name={value ? 'volume-2' : 'volume-x'} size={18} color={colors.foreground} />
      </PressableScale>
      <View
        style={styles.flex}
        accessible
        accessibilityRole='adjustable'
        accessibilityLabel='Player volume'
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          void change(
            Math.min(
              1,
              Math.max(0, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05))
            )
          )
        }
      >
        <CustomSlider
          key={reset}
          value={value}
          maxValue={1}
          onSeek={change}
          trackHeight={5}
          thumbSize={13}
          trackColor={colors.foreground}
          inactiveTrackColor={alpha(colors.foreground, 0.16)}
        />
      </View>
    </View>
  );
}

export const PlayingOnRow = memo(function PlayingOnRow() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const live = usePlayerSessionStore((s) => s.live);
  const devices = usePlayerSessionStore((s) => s.devices);
  const { remote, offline, deviceId } = usePlayingOn();
  const notice = useLinkNotice();
  const playing = usePlayerSessionStore((s) => s.playback?.timeline.playing);
  const localPlaying = usePlayerStore((s) => s.isPlaying);
  const running = !offline && (live ? (playing ?? localPlaying) : localPlaying);
  const activeId = remote?.deviceId ?? deviceId;
  const current = devices.find((d) => d.deviceId === activeId);
  const others = devices
    .filter((d) => d.deviceId !== activeId)
    .sort((a, b) =>
      a.deviceId === deviceId ? -1 : b.deviceId === deviceId ? 1 : a.name.localeCompare(b.name)
    );
  const name = remote?.name || 'This phone';
  const warning = offline || notice?.kind === 'offline';
  const pick = async (id: string) => {
    if (moving) return;
    setOpen(false);
    setMoving(true);
    try {
      await transferTo(id);
    } finally {
      setMoving(false);
    }
  };
  return (
    <>
      <PressableScale
        style={styles.trigger}
        onPress={() => setOpen(true)}
        accessibilityRole='button'
        accessibilityLabel={name + '. Choose a device'}
      >
        <Animated.View
          style={[
            styles.cap,
            {
              width: moving ? 52 : remote ? 148 : others.length ? 52 : 44,
              backgroundColor:
                remote || others.length || moving ? alpha(colors.foreground, 0.08) : 'transparent',
              transitionProperty: 'width',
              transitionDuration: reduced ? 0 : 280,
            },
          ]}
        >
          {remote && <ArtworkTint />}
          {moving ? (
            <ActivityIndicator size='small' color={colors.foreground} />
          ) : warning ? (
            <Feather name='wifi-off' color={colors.mutedForeground} size={17} />
          ) : remote ? (
            <>
              {running && <PlayingBars color={colors.foreground} active />}
              <Feather name={iconOf(remote)} size={16} color={colors.foreground} />
              <Text numberOfLines={1} style={[styles.capText, { color: colors.foreground }]}>
                {name}
              </Text>
            </>
          ) : others.length ? (
            <MaterialIcons name='devices' size={18} color={colors.foreground} />
          ) : (
            <Feather name='smartphone' size={17} color={colors.mutedForeground} />
          )}
        </Animated.View>
      </PressableScale>
      <SwipeableModal
        isVisible={open}
        onClose={() => setOpen(false)}
        maxHeight='80%'
        scrollable
        useScrollView
      >
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
          <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole='header'>
            Play on
          </Text>
          <View style={[styles.active, { backgroundColor: colors.raised }]}>
            <ArtworkTint />
            <View style={styles.row}>
              <Feather
                name={warning ? 'wifi-off' : remote ? iconOf(remote) : 'smartphone'}
                size={20}
                color={colors.foreground}
              />
              <View style={styles.flex}>
                <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={[styles.status, { color: colors.mutedForeground }]}>
                  {offline
                    ? 'Disconnected'
                    : notice?.kind === 'weak'
                      ? 'Weak connection'
                      : running
                        ? 'Playing now'
                        : 'Paused'}
                </Text>
              </View>
              {running && <PlayingBars color={colors.foreground} active={open} />}
            </View>
            {open && !offline && activeId && (
              <OutputVolume
                key={activeId}
                id={activeId}
                local={!remote}
                level={current?.volume}
                beforeMute={current?.beforeMute}
              />
            )}
          </View>
          {others.map((d) => (
            <PressableScale
              key={d.deviceId}
              accessibilityRole='button'
              disabled={moving}
              onPress={() => void pick(d.deviceId)}
              style={[styles.row, styles.other, { backgroundColor: colors.raised }]}
            >
              <Feather name={iconOf(d)} color={colors.mutedForeground} size={20} />
              <Text
                numberOfLines={1}
                style={[styles.name, styles.flex, { color: colors.foreground }]}
              >
                {d.deviceId === deviceId ? 'This phone' : d.name}
              </Text>
            </PressableScale>
          ))}
          {!others.length && (
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              {live ? 'Open SyncVibe on another device to connect.' : 'Offline'}
            </Text>
          )}
        </View>
      </SwipeableModal>
    </>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  trigger: { minHeight: 44, justifyContent: 'center', alignItems: 'center', maxWidth: '100%' },
  cap: {
    height: 34,
    maxWidth: '100%',
    paddingHorizontal: 10,
    borderRadius: 18,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  capText: { flexShrink: 1, fontSize: 13, fontWeight: '600' },
  tint: { ...StyleSheet.absoluteFill, opacity: 0.23 },
  sheet: { paddingHorizontal: 16, gap: 8 },
  title: { fontSize: 21, fontWeight: '700', marginBottom: 6, marginLeft: 4 },
  active: { borderRadius: 20, overflow: 'hidden', paddingVertical: 6 },
  row: {
    paddingHorizontal: 16,
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  name: { fontSize: 15, fontWeight: '600' },
  status: { fontSize: 13, marginTop: 2 },
  other: { borderRadius: 16 },
  volume: { flexDirection: 'row', alignItems: 'center', paddingLeft: 5, paddingRight: 22, gap: 9 },
  mute: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 13, textAlign: 'center', padding: 8 },
});

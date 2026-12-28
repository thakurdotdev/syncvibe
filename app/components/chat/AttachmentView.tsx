import PressableScale from '@/components/ui/PressableScale';
import { useTheme } from '@/context/ThemeContext';
import { toast } from '@/context/ToastContext';
import {
  fileIcon,
  formatBytes,
  formatDuration,
  isVoiceMessage,
  typeLabel,
} from '@/lib/attachments';
import { freshAttachment, refreshAttachment } from '@/lib/chat';
import {
  autoSaveToGallery,
  downloadToCache,
  isDownloaded,
  onDownloaded,
  openFile,
} from '@/lib/chatFiles';
import { BUTTON_PRESS_SCALE, LIST_PRESS_DELAY, ROW_PRESS_SCALE } from '@/lib/motion';
import { useChatStore, type ChatMessage } from '@/stores/chatStore';
import { getOptimizedImageUrl } from '@/utils/Cloudinary';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useAudioPlayer, useAudioPlayerStatus, type AudioPlayer } from 'expo-audio';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { CachedImage } from '@/components/ui/CachedImage';
import { ChatGif } from './ChatGif';
import Svg, { Circle } from 'react-native-svg';

const MEDIA_WIDTH = 240;

/** A theme colour (#rrggbb) see-through by `alpha`. */
const fade = (hex: string, alpha: number) =>
  /^#[0-9a-f]{6}$/i.test(hex)
    ? `${hex}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0')}`
    : hex;
const LONG_PRESS_MS = 300;

interface AttachmentViewProps {
  message: ChatMessage;
  isOwn: boolean;
  /** Uploading right now. */
  sending: boolean;
  /** The bubble's corners, so a photo lines up with the run of messages it is in. */
  corners: ViewStyle;
  onOpenMedia: (message: ChatMessage) => void;
  onLongPress: (message: ChatMessage) => void;
  onCancel: (message: ChatMessage) => void;
}

/** How far along an upload or download is: a ring that fills, with a way to stop in the middle. */
const ProgressRing = ({
  progress,
  size = 44,
  color,
  track,
  children,
}: {
  progress: number | null | undefined;
  size?: number;
  color: string;
  track: string;
  children?: React.ReactNode;
}) => {
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={track}
          strokeWidth={stroke}
          fill='none'
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={stroke}
          fill='none'
          strokeLinecap='round'
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - Math.max(0.02, progress ?? 0))}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {children}
    </View>
  );
};

const useUpload = (message: ChatMessage) => useChatStore((s) => s.uploads[message.clientId]);

/** A photo or a video, as a picture in the conversation. Tapping opens the viewer. */
const MediaTile = ({
  message,
  isOwn,
  sending,
  corners,
  onOpenMedia,
  onLongPress,
  onCancel,
}: AttachmentViewProps) => {
  const { colors } = useTheme();
  const progress = useUpload(message);
  // Chat profile → Save to gallery: what they send you also lands in the phone's gallery.
  useEffect(() => {
    if (!isOwn) autoSaveToGallery(message);
  }, [isOwn, message]);
  const attachment = message.attachment!;
  const video = attachment.kind === 'video';
  const legacy = !attachment.id;
  const pending = message.id == null;
  const height =
    attachment.width && attachment.height
      ? Math.min(360, Math.max(120, (MEDIA_WIDTH * attachment.height) / attachment.width))
      : video
        ? (MEDIA_WIDTH * 9) / 16
        : MEDIA_WIDTH;
  const uri =
    message.localUrl ||
    (legacy ? getOptimizedImageUrl(attachment.url ?? '', { thumbnail: true }) : attachment.url);

  return (
    <PressableScale
      onPress={() => !pending && onOpenMedia(message)}
      onLongPress={() => onLongPress(message)}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole={video ? 'button' : 'imagebutton'}
      accessibilityLabel={`${video ? 'Video' : 'Photo'}. Tap to ${video ? 'play' : 'view'}, hold for options`}
    >
      <View
        style={[
          styles.media,
          corners,
          { height, backgroundColor: video ? '#0c0c0d' : colors.raised },
        ]}
      >
        {!video && uri ? (
          <CachedImage
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            onError={() => !message.localUrl && refreshAttachment(message)}
          />
        ) : null}

        {video && !sending ? (
          <View style={styles.center}>
            <View style={styles.playBadge}>
              <Ionicons name='play' size={22} color='#fff' style={{ marginLeft: 3 }} />
            </View>
          </View>
        ) : null}
        {video && attachment.durationSec ? (
          <View style={styles.duration}>
            <Text style={styles.durationText}>{formatDuration(attachment.durationSec)}</Text>
          </View>
        ) : null}

        {sending ? (
          <View style={[styles.center, styles.dim]}>
            <PressableScale
              onPress={() => onCancel(message)}
              hitSlop={8}
              scaleTo={BUTTON_PRESS_SCALE}
              accessibilityRole='button'
              accessibilityLabel={`Uploading, ${Math.round((progress ?? 0) * 100)}%. Cancel`}
              style={styles.ringBackdrop}
            >
              <ProgressRing progress={progress} color='#fff' track='rgba(255,255,255,0.25)'>
                <Ionicons name='close' size={18} color='#fff' />
              </ProgressRing>
            </PressableScale>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
};

const GIF_WIDTH = 200;

/** How long a tapped GIF keeps playing before it rests on its frame again. */
const GIF_PLAY_MS = 10_000;
/** Stops the GIF that is playing: only one plays at a time. */
let stopPlayingGif: (() => void) | null = null;

/**
 * A GIF rests on its first frame until it's tapped, then plays for a while. Every GIF in a chat
 * playing at once kept the phone busy decoding frames, which made the whole chat stutter.
 */
const GifTile = ({ message, corners, onLongPress }: AttachmentViewProps) => {
  const { colors } = useTheme();
  const { url, width, height } = message.attachment!;
  const tall =
    width && height ? Math.min(300, Math.max(100, (GIF_WIDTH * height) / width)) : GIF_WIDTH * 0.75;

  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return undefined;
    const stop = () => setPlaying(false);

    if (stopPlayingGif) stopPlayingGif();
    stopPlayingGif = stop;

    const timer = setTimeout(stop, GIF_PLAY_MS);
    return () => {
      clearTimeout(timer);
      if (stopPlayingGif === stop) stopPlayingGif = null;
    };
  }, [playing]);

  return (
    <PressableScale
      onPress={() => setPlaying((on) => !on)}
      onLongPress={() => onLongPress(message)}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='imagebutton'
      accessibilityLabel={
        playing ? 'GIF. Tap to stop, hold for options' : 'GIF. Tap to play, hold for options'
      }
    >
      <View
        style={[
          styles.media,
          corners,
          { width: GIF_WIDTH, height: tall, backgroundColor: colors.raised },
        ]}
      >
        {url ? (
          <ChatGif
            key={url}
            url={url}
            preview={message.attachment?.preview}
            mp4={message.attachment?.mp4}
            playing={playing}
          />
        ) : null}
        {playing ? null : (
          <View style={styles.center} pointerEvents='none'>
            <View style={styles.gifBadge}>
              <Text style={styles.gifBadgeText}>GIF</Text>
            </View>
          </View>
        )}
      </View>
    </PressableScale>
  );
};

/** Only one clip plays at a time. */
let playingClip: AudioPlayer | null = null;
/** Pauses whichever chat audio clip is currently playing (e.g. before voice preview playback). */
export const pausePlayingClip = () => {
  playingClip?.pause();
};

/** Faster for long voice messages. The last speed picked carries on to the next clip. */
const CLIP_RATES = [1, 1.5, 2] as const;
let clipRate: number = 1;

/** Remembers where each clip left off so switching messages or scrolling keeps your place. */
const clipPositions = new Map<string, number>();
const saveClipPosition = (key: string, seconds: number) => {
  if (seconds <= 0) {
    clipPositions.delete(key);
    return;
  }
  if (clipPositions.size >= 500) {
    const oldest = clipPositions.keys().next().value;
    if (oldest != null) clipPositions.delete(oldest);
  }
  clipPositions.set(key, seconds);
};

const ClipControls = ({
  clipKey,
  uri,
  isOwn,
  duration: knownDuration,
  autoPlay,
  label,
  size,
  onLongPress,
}: {
  clipKey: string;
  uri: string;
  isOwn: boolean;
  duration?: number;
  autoPlay: boolean;
  label: string;
  size?: number;
  onLongPress: () => void;
}) => {
  const { colors } = useTheme();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const started = useRef(false);
  const restored = useRef(false);
  const savedStart = clipPositions.get(clipKey) ?? 0;
  const initialSaved = useRef(savedStart);
  const latestTime = useRef(savedStart);
  const [scrub, setScrub] = useState<number | null>(null);
  const [rate, setRate] = useState(clipRate);

  // Voices keep their pitch at any speed: expo-audio corrects it unless told not to.
  useEffect(() => {
    player.setPlaybackRate(rate);
  }, [player, rate]);

  const nextRate = () => {
    const next =
      CLIP_RATES[(CLIP_RATES.indexOf(rate as (typeof CLIP_RATES)[number]) + 1) % CLIP_RATES.length];
    clipRate = next;
    setRate(next);
  };

  useEffect(() => {
    if (!autoPlay || started.current) return;
    started.current = true;
    if (playingClip && playingClip !== player) playingClip.pause();
    playingClip = player;
    player.play();
  }, [autoPlay, player]);

  const duration = status.duration || knownDuration || 0;

  // Restore saved position once the clip's duration is known.
  useEffect(() => {
    if (restored.current || duration <= 0) return;
    restored.current = true;
    const saved = initialSaved.current;
    if (saved > 0 && saved < duration - 0.5) {
      void player.seekTo(saved);
    }
  }, [duration, player]);

  useEffect(() => {
    // Wait until resume seek ran so early 0.x ticks don't wipe the saved position.
    if (!restored.current || status.didJustFinish) return;
    if (status.currentTime > 0) {
      latestTime.current = status.currentTime;
      saveClipPosition(clipKey, status.currentTime);
    }
  }, [clipKey, status.currentTime, status.didJustFinish]);

  useEffect(
    () => () => {
      if (latestTime.current > 0) saveClipPosition(clipKey, latestTime.current);
      if (playingClip === player) playingClip = null;
    },
    [clipKey, player]
  );

  // Back to the start, stopped. On Android the player is still set to play after a clip ends,
  // so seeking alone started it again, and it played on a loop.
  useEffect(() => {
    if (!status.didJustFinish) return;
    latestTime.current = 0;
    saveClipPosition(clipKey, 0);
    player.pause();
    void player.seekTo(0);
  }, [clipKey, status.didJustFinish, player]);

  const toggle = () => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (playingClip && playingClip !== player) playingClip.pause();
    playingClip = player;
    player.play();
  };

  const liveTime = scrub != null ? scrub * duration : status.currentTime;
  const position =
    scrub != null ? scrub : duration ? Math.min(1, status.currentTime / duration) : 0;
  const tint = isOwn ? colors.primaryForeground : colors.foreground;
  const [trackWidth, setTrackWidth] = useState(0);

  const fractionAt = (x: number) => (trackWidth > 0 ? Math.max(0, Math.min(1, x / trackWidth)) : 0);

  return (
    <ClipLayout
      tint={tint}
      button={
        <PlayButton
          isOwn={isOwn}
          playing={status.playing}
          onPress={toggle}
          onLongPress={onLongPress}
          label={label}
        />
      }
      label={label}
      position={position}
      showThumb={duration > 0}
      onScrubMove={(x) => {
        if (duration && trackWidth) setScrub(fractionAt(x));
      }}
      onSeek={(x) => {
        setScrub(null);
        if (!duration || !trackWidth) return;
        restored.current = true;
        const target = fractionAt(x) * duration;
        latestTime.current = target;
        saveClipPosition(clipKey, target);
        void player.seekTo(target);
      }}
      onScrubCancel={() => setScrub(null)}
      onTrackLayout={setTrackWidth}
      detail={`${formatDuration(status.playing || liveTime > 0 || scrub != null ? liveTime : duration)} · ${formatBytes(size)}`}
      speed={
        <PressableScale
          onPress={nextRate}
          onLongPress={onLongPress}
          delayLongPress={LONG_PRESS_MS}
          scaleTo={BUTTON_PRESS_SCALE}
          hitSlop={8}
          accessibilityRole='button'
          accessibilityLabel={`Playback speed ${rate} times. Tap to change`}
          style={[styles.speed, { borderColor: tint }]}
        >
          <Text style={[styles.speedText, { color: tint }]}>{`${rate}×`}</Text>
        </PressableScale>
      }
    />
  );
};

const PlayButton = ({
  isOwn,
  playing,
  onPress,
  onLongPress,
  label,
}: {
  isOwn: boolean;
  playing: boolean;
  onPress: () => void;
  onLongPress: () => void;
  label: string;
}) => {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={BUTTON_PRESS_SCALE}
      accessibilityRole='button'
      accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${label}`}
      style={[
        styles.play,
        { backgroundColor: isOwn ? colors.primaryForeground : colors.foreground },
      ]}
    >
      <Ionicons
        name={playing ? 'pause' : 'play'}
        size={20}
        color={isOwn ? colors.primary : colors.background}
        style={playing ? null : { marginLeft: 2 }}
      />
    </PressableScale>
  );
};

const ClipLayout = ({
  tint,
  button,
  label,
  position,
  showThumb = false,
  detail,
  onSeek,
  onScrubMove,
  onScrubCancel,
  onTrackLayout,
  speed,
}: {
  tint: string;
  button: React.ReactNode;
  label: string;
  position: number;
  showThumb?: boolean;
  detail: string;
  onSeek?: (x: number) => void;
  onScrubMove?: (x: number) => void;
  onScrubCancel?: () => void;
  onTrackLayout?: (width: number) => void;
  /** The speed button, once the clip is playing. */
  speed?: React.ReactNode;
}) => (
  <View style={styles.clip}>
    {button}
    <View style={styles.clipBody}>
      <Text style={[styles.fileName, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
      <View
        style={styles.trackHit}
        onLayout={(e) => onTrackLayout?.(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => Boolean(onSeek)}
        onMoveShouldSetResponder={() => Boolean(onSeek)}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => onScrubMove?.(e.nativeEvent.locationX)}
        onResponderMove={(e) => onScrubMove?.(e.nativeEvent.locationX)}
        onResponderRelease={(e) => onSeek?.(e.nativeEvent.locationX)}
        onResponderTerminate={() => onScrubCancel?.()}
      >
        <View style={[styles.track, { backgroundColor: tint, opacity: 0.22 }]} />
        <View
          style={[
            styles.track,
            styles.trackFill,
            { backgroundColor: tint, width: `${Math.max(0, Math.min(1, position)) * 100}%` },
          ]}
        />
        {showThumb ? (
          <View
            pointerEvents='none'
            style={[
              styles.trackThumb,
              { backgroundColor: tint, left: `${Math.max(0, Math.min(1, position)) * 100}%` },
            ]}
          />
        ) : null}
      </View>
      <View style={styles.clipFoot}>
        <Text style={[styles.fileMeta, { color: tint }]}>{detail}</Text>
        {speed}
      </View>
    </View>
  </View>
);

/** A song or a recording: plays in the bubble. The player is made only once it's first played. */
const AudioClip = ({ message, isOwn, sending, onCancel, onLongPress }: AttachmentViewProps) => {
  const { colors } = useTheme();
  const progress = useUpload(message);
  const attachment = message.attachment!;
  const [active, setActive] = useState(false);
  const uri = message.localUrl || attachment.url;
  const clipKey = message.id != null ? `msg-${message.id}` : (uri ?? message.clientId);
  const savedTime = clipPositions.get(clipKey) ?? 0;
  const savedPosition =
    attachment.durationSec && savedTime > 0 ? Math.min(1, savedTime / attachment.durationSec) : 0;
  const label = isVoiceMessage(attachment) ? 'Voice message' : attachment.name || 'Audio';
  const tint = isOwn ? colors.primaryForeground : colors.foreground;
  const openActions = () => onLongPress(message);

  if (active && uri) {
    return (
      <ClipControls
        clipKey={clipKey}
        uri={uri}
        isOwn={isOwn}
        duration={attachment.durationSec}
        autoPlay
        label={label}
        size={attachment.size}
        onLongPress={openActions}
      />
    );
  }

  return (
    <ClipLayout
      tint={tint}
      button={
        sending ? (
          <PressableScale
            onPress={() => onCancel(message)}
            scaleTo={BUTTON_PRESS_SCALE}
            accessibilityRole='button'
            accessibilityLabel='Cancel upload'
          >
            <ProgressRing progress={progress} color={tint} track={fade(tint, 0.25)}>
              <Ionicons name='close' size={18} color={tint} />
            </ProgressRing>
          </PressableScale>
        ) : (
          <PlayButton
            isOwn={isOwn}
            playing={false}
            // A clip kept on the phone from days ago has run-out links: new ones come first.
            onPress={() => {
              if (message.localUrl) setActive(true);
              else
                void freshAttachment(message)
                  .catch(() => null)
                  .finally(() => setActive(true));
            }}
            onLongPress={openActions}
            label={label}
          />
        )
      }
      label={label}
      position={savedPosition}
      detail={`${formatDuration(savedTime > 0 ? savedTime : attachment.durationSec)} · ${formatBytes(attachment.size)}`}
    />
  );
};

/** A document or archive: what it is and how big. Tapping downloads it once and opens it. */
const FileCard = ({ message, isOwn, sending, onLongPress, onCancel }: AttachmentViewProps) => {
  const { colors } = useTheme();
  const upload = useUpload(message);
  const attachment = message.attachment!;
  const name = attachment.name || 'File';
  const pending = message.id == null;
  const [download, setDownload] = useState<number | null>(null);
  // Once it's on the phone the card stops offering to download it; it just opens.
  const downloaded = useSyncExternalStore(onDownloaded, () => isDownloaded(attachment));
  const tint = isOwn ? colors.primaryForeground : colors.foreground;

  const open = async () => {
    if (pending || download != null) return;
    setDownload(0);
    try {
      const { file } = await downloadToCache(message, setDownload);
      setDownload(null);
      await openFile(file, name);
    } catch (error) {
      setDownload(null);
      toast(
        error instanceof Error && error.message === 'no-app'
          ? `No app on this phone opens .${name.split('.').pop()} files. Hold the file to save it.`
          : "Couldn't open the file. Try again.",
        { type: 'error' }
      );
    }
  };

  const busy = sending ? upload : download;
  const detail =
    sending && upload != null && attachment.size
      ? `${formatBytes(Math.round(upload * attachment.size))} of ${formatBytes(attachment.size)}`
      : download != null && attachment.size
        ? `Opening… ${Math.round(download * 100)}%`
        : `${typeLabel(name)} · ${formatBytes(attachment.size)}`;

  return (
    <PressableScale
      onPress={open}
      onLongPress={() => onLongPress(message)}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={ROW_PRESS_SCALE}
      unstable_pressDelay={LIST_PRESS_DELAY}
      accessibilityRole='button'
      accessibilityLabel={`${name}, ${typeLabel(name)}, ${formatBytes(attachment.size)}. ${downloaded ? 'Downloaded. ' : ''}Tap to open, hold for options`}
      style={styles.file}
    >
      <View style={[styles.fileIcon, { backgroundColor: fade(tint, 0.12) }]}>
        <MaterialCommunityIcons
          name={fileIcon(name, attachment.kind) as any}
          size={22}
          color={tint}
        />
      </View>
      <View style={styles.clipBody}>
        <Text style={[styles.fileName, { color: tint }]} numberOfLines={1} ellipsizeMode='middle'>
          {name}
        </Text>
        <Text style={[styles.fileMeta, { color: tint }]}>{detail}</Text>
      </View>
      {busy != null || sending ? (
        <PressableScale
          onPress={() => sending && onCancel(message)}
          disabled={!sending}
          scaleTo={BUTTON_PRESS_SCALE}
          hitSlop={8}
          accessibilityRole='button'
          accessibilityLabel={sending ? 'Cancel upload' : 'Downloading'}
        >
          <ProgressRing progress={busy} size={34} color={tint} track={fade(tint, 0.25)}>
            {sending ? <Ionicons name='close' size={15} color={tint} /> : null}
          </ProgressRing>
        </PressableScale>
      ) : pending || downloaded ? null : (
        <View style={[styles.fileAction, { borderColor: fade(tint, 0.25) }]}>
          <Ionicons name='arrow-down' size={16} color={tint} />
        </View>
      )}
    </PressableScale>
  );
};

/** Whatever a message carries, drawn for its kind. */
const AttachmentView = (props: AttachmentViewProps) => {
  const { colors } = useTheme();
  const kind = props.message.attachment?.kind ?? 'image';
  if (props.message.type === 'gif') return <GifTile {...props} />;
  if (kind === 'image' || kind === 'video') return <MediaTile {...props} />;

  const card = [
    styles.card,
    props.corners,
    { backgroundColor: props.isOwn ? colors.primary : colors.raised },
  ];
  if (kind !== 'audio') {
    return (
      <View style={card}>
        <FileCard {...props} />
      </View>
    );
  }
  // Holding a voice message opens its actions, as with every other message. Its buttons pass the
  // hold on too, since a touch on them never reaches the card.
  return (
    <PressableScale
      onLongPress={() => props.onLongPress(props.message)}
      delayLongPress={LONG_PRESS_MS}
      scaleTo={ROW_PRESS_SCALE}
      accessibilityHint='Hold for options'
      style={card}
    >
      <AudioClip {...props} />
    </PressableScale>
  );
};

const RADIUS = 18;

const styles = StyleSheet.create({
  media: { width: MEDIA_WIDTH, borderRadius: RADIUS, overflow: 'hidden' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: 'rgba(0,0,0,0.25)' },
  ringBackdrop: { borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)' },
  playBadge: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  gifBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  gifBadgeText: { color: '#fff', fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  duration: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  durationText: { color: '#fff', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  card: { width: 264, borderRadius: RADIUS, padding: 10 },
  clip: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  clipBody: { flex: 1, minWidth: 0 },
  clipFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  speed: {
    marginTop: 2,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  speedText: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  trackHit: { height: 16, justifyContent: 'center' },
  track: { position: 'absolute', left: 0, right: 0, height: 3, borderRadius: 2 },
  trackFill: { right: undefined, opacity: 1 },
  trackThumb: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: -5,
  },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileIcon: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: { fontSize: 14.5, fontWeight: '600' },
  fileMeta: { fontSize: 12, opacity: 0.72, marginTop: 2, fontVariant: ['tabular-nums'] },
  fileAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default React.memo(AttachmentView);

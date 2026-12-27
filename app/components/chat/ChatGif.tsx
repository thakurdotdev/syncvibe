import { memo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { CachedImage } from '@/components/ui/CachedImage';
import { useTheme } from '@/context/ThemeContext';

function Loop({
  url,
  onError,
  onReady,
}: {
  url: string;
  onError: () => void;
  onReady: () => void;
}) {
  const player = useVideoPlayer({ uri: url, useCaching: true }, (p) => {
    p.muted = true;
    p.audioMixingMode = 'mixWithOthers';
    p.loop = true;
    p.play();
  });
  useEventListener(player, 'statusChange', (e) => {
    if (e.status === 'error') onError();
  });
  return (
    <VideoView
      style={StyleSheet.absoluteFill}
      surfaceType='textureView'
      nativeControls={false}
      player={player}
      onFirstFrameRender={onReady}
      contentFit='contain'
      pointerEvents='none'
    />
  );
}
export const ChatGif = memo(function ChatGif({
  url,
  preview,
  mp4,
  playing = true,
}: {
  url: string;
  preview?: string;
  mp4?: string;
  playing?: boolean;
}) {
  const { colors } = useTheme();
  const [fallback, setFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, retry] = useState(0);
  const video = playing && mp4 && !fallback;
  const poster = preview && !playing && !fallback;
  return (
    <>
      {video && preview && (
        <CachedImage
          source={{ uri: preview }}
          style={StyleSheet.absoluteFill}
          contentFit='contain'
        />
      )}
      {video ? (
        <Loop url={mp4} onReady={() => setReady(true)} onError={() => setFallback(true)} />
      ) : (
        <CachedImage
          key={attempt + String(playing)}
          autoplay={playing}
          contentFit='contain'
          source={{ uri: poster ? preview : url }}
          style={StyleSheet.absoluteFill}
          onLoad={() => setReady(true)}
          onError={() => (poster ? setFallback(true) : setFailed(true))}
        />
      )}
      {!ready && !failed && (
        <ActivityIndicator
          color={colors.foreground}
          style={StyleSheet.absoluteFill}
          pointerEvents='none'
        />
      )}
      {failed && (
        <Pressable
          accessibilityRole='button'
          onPress={() => {
            retry((n) => n + 1);
            setFailed(false);
          }}
          style={[
            StyleSheet.absoluteFill,
            { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised },
          ]}
        >
          <Text style={{ color: colors.foreground }}>Retry GIF</Text>
        </Pressable>
      )}
    </>
  );
});

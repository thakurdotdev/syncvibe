import TrackPlayer from '@rntp/player';
import { Platform } from 'react-native';

if (Platform.OS === 'android') {
  TrackPlayer.registerBackgroundEventHandler(() => async (event) => {
    const { dispatchTrackPlayerEvent } = await import('@/stores/trackPlayerBridge');
    await dispatchTrackPlayerEvent(event);
  });
}

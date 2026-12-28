import { AppState } from 'react-native';
import TrackPlayer from '@rntp/player';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from 'expo-audio';
import type { AudioStatus } from 'expo-audio/build/Audio.types';

const SFX_AUTOPLAY_KEY = '@syncvibe_sfx_autoplay';
const SFX_VOLUME = 0.8;

interface EventSubscription {
  remove(): void;
}

type AudioPlayerWithEvents = AudioPlayer & {
  addListener(
    eventName: 'playbackStatusUpdate' | 'audioSampleUpdate' | string,
    listener: (status: AudioStatus) => void
  ): EventSubscription;
};

/**
 * Sound effects must play over the room's music, not stop it. The music player gives up Android
 * audio focus to anyone who asks, and until an audio mode is set expo-audio's native side asks for
 * it on every play, despite documenting `mixWithOthers` as the default. Setting it explicitly
 * makes effects take no focus at all.
 */
let mixing: Promise<void> | null = null;
const ensureMixing = (): Promise<void> => {
  mixing ??= setAudioModeAsync({
    interruptionMode: 'mixWithOthers',
    playsInSilentMode: true,
    shouldPlayInBackground: false,
  }).catch((err) => {
    mixing = null;
    console.warn('Failed to set sound effect audio mode:', err);
  });
  return mixing;
};

class SoundEffectsManager {
  private isAutoPlayEnabled: boolean = true;
  /** Bumped by every preview start and stop, so a preview that was replaced while waiting doesn't play. */
  private restore?: () => void;
  private previewToken = 0;
  private previewPlayer: AudioPlayerWithEvents | null = null;

  private currentOnEnd: (() => void) | null = null;

  constructor() {
    this.loadAutoPlaySetting();
  }

  private async loadAutoPlaySetting() {
    try {
      const stored = await AsyncStorage.getItem(SFX_AUTOPLAY_KEY);
      if (stored !== null) {
        this.isAutoPlayEnabled = stored !== 'false';
      }
    } catch (e) {
      console.warn('Failed to load SFX autoplay setting:', e);
    }
  }

  public getAutoPlay(): boolean {
    return this.isAutoPlayEnabled;
  }

  public async setAutoPlay(enabled: boolean): Promise<void> {
    this.isAutoPlayEnabled = enabled;
    try {
      await AsyncStorage.setItem(SFX_AUTOPLAY_KEY, String(enabled));
    } catch (e) {
      console.warn('Failed to save SFX autoplay setting:', e);
    }
  }

  /**
   * Play a preview sound clip (in sound picker or sound message)
   */
  public playPreview(
    url: string,
    onEnd?: () => void,
    onError?: (err: any) => void,
    progress?: (seconds: number, duration: number) => void,
    offset = 0
  ): (() => void) | undefined {
    this.stopPreview();

    if (!url) return;

    this.currentOnEnd = onEnd || null;
    const token = this.previewToken;
    const stop = () => {
      if (token === this.previewToken) this.stopPreview();
    };
    const background = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stop();
    });
    let restoreMusic: (() => void) | undefined;
    const timeout = setTimeout(stop, 15000);
    this.restore = () => {
      background.remove();
      clearTimeout(timeout);
      try {
        restoreMusic?.();
      } catch {
        /* The player was released. */
      }
    };

    void ensureMixing().then(() => {
      if (token !== this.previewToken) return;
      try {
        const player = createAudioPlayer(
          { uri: url },
          { updateInterval: 100 }
        ) as AudioPlayerWithEvents;
        player.volume = SFX_VOLUME;
        this.previewPlayer = player;

        player.addListener('playbackStatusUpdate', (status) => {
          if (token !== this.previewToken) return;
          if (status.playbackState === 'error') {
            this.stopPreview();
            onError?.(new Error('Playback failed'));
            return;
          }
          if (status.playing) {
            clearTimeout(timeout);
            if (!restoreMusic) {
              try {
                const volume = TrackPlayer.getVolume();
                const quiet = volume * 0.25;
                TrackPlayer.setVolume(quiet);
                restoreMusic = () => {
                  if (Math.abs(TrackPlayer.getVolume() - quiet) < 0.001)
                    TrackPlayer.setVolume(volume);
                };
              } catch {
                /* Music may not be initialized yet. */
              }
            }
          }
          if (status.isLoaded && (offset === 0 || status.playing))
            progress?.(status.currentTime, status.duration);
          if (status.didJustFinish) {
            progress?.(0, status.duration);
            this.stopPreview();
          }
        });

        if (offset > 0)
          void player
            .seekTo(offset)
            .then(() => {
              if (token === this.previewToken) player.play();
            })
            .catch(() => {
              if (token === this.previewToken) this.stopPreview();
            });
        else player.play();
      } catch (err) {
        console.error('Sound preview playback error:', err);
        this.stopPreview();
        onError?.(err);
      }
    });
    return stop;
  }

  /**
   * Stop active preview playback and cleanup resources
   */
  public stopPreview(): void {
    this.previewToken++;
    this.restore?.();
    this.restore = undefined;
    if (this.previewPlayer) {
      try {
        this.previewPlayer.pause();
        this.previewPlayer.remove();
      } catch (err) {
        console.warn('Error stopping sound preview:', err);
      }
      this.previewPlayer = null;
    }

    if (this.currentOnEnd) {
      const cb = this.currentOnEnd;
      this.currentOnEnd = null;
      cb();
    }
  }

  /**
   * Play live room sound effect triggered by group members
   */
  public playRoomEffect(url: string): void {
    if (!url || !this.isAutoPlayEnabled) return;

    void ensureMixing().then(() => {
      try {
        const player = createAudioPlayer({ uri: url }) as AudioPlayerWithEvents;
        player.volume = SFX_VOLUME;

        player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) {
            try {
              player.remove();
            } catch {}
          }
        });

        player.play();
      } catch (err) {
        console.error('Room sound effect playback error:', err);
      }
    });
  }
}

export const soundEffectsManager = new SoundEffectsManager();

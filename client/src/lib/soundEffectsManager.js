import { getAudioElement } from '@/stores/playerStore';
/**
 * Sound Effects Audio Manager
 * Manages preview audio and room sound effect playback independently from the main music stream.
 */

let previewAudio = null;
let previewUrl = null;
let currentOnEnd = null;

const SFX_VOLUME = 0.75;

export const soundEffectsManager = {
  /**
   * Play a sound effect for previewing
   * @param {string} url
   * @param {() => void} [onEnd]
   * @param {(err: any) => void} [onError]
   * @returns {HTMLAudioElement}
   */
  playPreview: (url, onEnd, onError) => {
    soundEffectsManager.stopPreview();
    const music = getAudioElement();
    const volume = music?.volume;
    const quiet = volume * 0.25;

    const audio = new Audio(url);
    audio.volume = SFX_VOLUME;
    audio.preload = 'auto';
    const timeout = setTimeout(() => {
      if (previewAudio === audio) soundEffectsManager.stopPreview();
    }, 15000);
    const hidden = () => {
      if (document.hidden && previewAudio === audio) soundEffectsManager.stopPreview();
    };
    document.addEventListener('visibilitychange', hidden);
    let ducked = false;
    audio.onplaying = () => {
      clearTimeout(timeout);
      if (previewAudio === audio && music && music.volume === volume) {
        music.volume = quiet;
        ducked = true;
      }
    };
    previewAudio = audio;
    previewUrl = url;
    currentOnEnd = () => {
      clearTimeout(timeout);
      document.removeEventListener('visibilitychange', hidden);
      audio.onplaying = null;
      if (ducked && music && music.volume === quiet) music.volume = volume;
      onEnd?.();
    };

    const cleanup = () => {
      if (previewAudio === audio) {
        previewAudio = null;
        previewUrl = null;
        const cb = currentOnEnd;
        currentOnEnd = null;
        cb?.();
      }
    };

    audio.onended = cleanup;
    audio.onerror = (e) => {
      if (previewAudio !== audio) return;
      cleanup();
      onError?.(e);
    };

    audio.play().catch((err) => {
      if (previewAudio !== audio) return;
      cleanup();
      onError?.(err);
    });

    return audio;
  },

  /**
   * Stop the active preview
   */
  stopPreview: () => {
    if (previewAudio) {
      previewAudio.pause();
      previewAudio.onended = null;
      previewAudio.onerror = null;
      previewAudio.removeAttribute('src');
      previewAudio = null;
      previewUrl = null;
      if (currentOnEnd) {
        const cb = currentOnEnd;
        currentOnEnd = null;
        cb();
      }
    }
  },

  /**
   * Check if a specific URL is currently being previewed
   * @param {string} url
   * @returns {boolean}
   */
  isPlayingPreview: (url) => {
    return !!(previewAudio && previewUrl === url && !previewAudio.paused);
  },

  /**
   * Play a live room sound effect triggered by group members
   * @param {string} url
   * @returns {Promise<void>}
   */
  playRoomEffect: async (url) => {
    if (!url) return;
    try {
      const roomAudio = new Audio(url);
      roomAudio.volume = SFX_VOLUME;
      await roomAudio.play();
      roomAudio.onended = () => {
        roomAudio.src = '';
      };
    } catch (err) {
      // Autoplay might be restricted by browser before user interaction
      console.warn('Auto-play sound effect restricted or failed:', err);
    }
  },
};

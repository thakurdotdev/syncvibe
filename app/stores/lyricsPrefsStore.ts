import { createDeferredStorage } from '@/utils/deferredStorage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type LyricsPrefs = {
  originalLyrics: boolean;
  setOriginalLyrics: (original: boolean) => void;
  /** Show the lyric preview on the full player artwork. */
  showLyrics: boolean;
  setShowLyrics: (showLyrics: boolean) => void;
};

export const useLyricsPrefs = create<LyricsPrefs>()(
  persist(
    (set) => ({
      originalLyrics: false,
      setOriginalLyrics: (originalLyrics) => set({ originalLyrics }),
      showLyrics: true,
      setShowLyrics: (showLyrics) => set({ showLyrics }),
    }),
    {
      name: 'lyrics-prefs',
      storage: createDeferredStorage(),
      partialize: (s) =>
        ({ originalLyrics: s.originalLyrics, showLyrics: s.showLyrics }) as LyricsPrefs,
    }
  )
);

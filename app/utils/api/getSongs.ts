import type { Song } from '@/types/song';
import { api } from '@/utils/hooks/useApi';
import { ensureHttpsForSongUrls } from '../getHttpsUrls';

type Results = {
  songs: Song[];
  suggestions?: string[];
  interpretation?: string;
  matches?: Record<string, { text: string; before?: string; after?: string; positionMs?: number }>;
};

export async function songResults(query: string, signal?: AbortSignal): Promise<Results> {
  const { data } = await api.get<{ data: Results }>('/api/music/search', {
    params: { q: query },
    signal,
  });
  const results = data.data;
  return { ...results, songs: results.songs.map(ensureHttpsForSongUrls) };
}

export const searchSongs = async (query: string, signal?: AbortSignal) =>
  (await songResults(query, signal)).songs;

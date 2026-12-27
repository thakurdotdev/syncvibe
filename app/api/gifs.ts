import { KLIPY_API_URL } from '@/constants';
import axios from 'axios';

export type MediaType = 'gifs' | 'clips' | 'stickers';

export interface KlipyMediaItem {
  id: string;
  title: string;
  url: string;
  preview: string;
  gif: string;
  mp4: string;
  still?: string;
  animated?: string;
  full?: string;
  aspectRatio?: number;
}

export type GifItem = KlipyMediaItem;

// Cache successful discovery pages briefly. Images and videos use their own disk caches.
const pages = new Map<string, { until: number; response: import('axios').AxiosResponse }>();
async function mediaPage(path: string, options: import('axios').AxiosRequestConfig) {
  const key = path + JSON.stringify(options.params);
  const cached = pages.get(key);
  if (cached && cached.until > Date.now()) return cached.response;
  const response = await axios.get(path, options);
  if (response.data?.data?.length) {
    if (pages.size >= 24) pages.delete(pages.keys().next().value!);
    pages.set(key, { until: Date.now() + 120000, response });
  }
  return response;
}

/**
 * Fetch trending media items from Klipy API
 */
export const fetchTrendingMedia = async ({
  type = 'gifs',
  page = 1,
  signal,
}: {
  type?: MediaType;
  page?: number;
  signal?: AbortSignal;
} = {}): Promise<{ data: KlipyMediaItem[]; page: number; type: string }> => {
  const response = await mediaPage(`${KLIPY_API_URL}/api/trending`, {
    params: { type, page },
    signal,
    timeout: 10000,
  });
  return {
    data: response.data?.data || [],
    page: response.data?.page || page,
    type: response.data?.type || type,
  };
};

/**
 * Search media items by query from Klipy API
 */
export const searchMedia = async ({
  query,
  type = 'gifs',
  page = 1,
  signal,
}: {
  query: string;
  type?: MediaType;
  page?: number;
  signal?: AbortSignal;
}): Promise<{ data: KlipyMediaItem[]; page: number; type: string; query: string }> => {
  const cleanQuery = query ? query.trim() : '';
  if (!cleanQuery) {
    return { data: [], page, type, query: '' };
  }
  const response = await mediaPage(`${KLIPY_API_URL}/api/search`, {
    params: { q: cleanQuery, type, page },
    signal,
    timeout: 10000,
  });
  return {
    data: response.data?.data || [],
    page: response.data?.page || page,
    type: response.data?.type || type,
    query: response.data?.query || cleanQuery,
  };
};

/**
 * Backwards compatible helper for trending GIFs
 */
export const fetchTrendingGifs = async (page = 1): Promise<GifItem[]> => {
  const res = await fetchTrendingMedia({ type: 'gifs', page });
  return res.data;
};

/**
 * Backwards compatible helper for searching GIFs
 */
export const searchGifs = async (query: string, page = 1): Promise<GifItem[]> => {
  const res = await searchMedia({ query, type: 'gifs', page });
  return res.data;
};

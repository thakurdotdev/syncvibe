import axios from 'axios';

const KLIPY_API_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_KLIPY_API_URL) ||
  'https://klipy.thakur.dev';

// Cache successful discovery pages briefly. Images and videos use their own disk caches.
const pages = new Map();
async function mediaPage(path, options) {
  const key = path + JSON.stringify(options.params);
  const cached = pages.get(key);
  if (cached && cached.until > Date.now()) return cached.response;
  const response = await axios.get(path, options);
  if (response.data?.data?.length) {
    if (pages.size >= 24) pages.delete(pages.keys().next().value);
    pages.set(key, { until: Date.now() + 120000, response });
  }
  return response;
}

/**
 * @typedef {'gifs' | 'stickers' | 'clips'} MediaType
 *
 * @typedef {Object} KlipyMediaItem
 * @property {string} id
 * @property {string} title
 * @property {string} url
 * @property {string} preview
 * @property {string} gif
 * @property {string} mp4
 */

/**
 * Fetch trending media items from Klipy API
 * @param {Object} [params]
 * @param {MediaType} [params.type='gifs']
 * @param {number} [params.page=1]
 * @param {AbortSignal} [params.signal]
 * @returns {Promise<{ data: KlipyMediaItem[], page: number, type: string }>}
 */
export const fetchTrendingMedia = async ({ type = 'gifs', page = 1, signal } = {}) => {
  const response = await mediaPage(`${KLIPY_API_URL}/api/trending`, {
    params: {
      type,
      page,
    },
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
 * Search media items by keyword from Klipy API
 * @param {Object} params
 * @param {string} params.query
 * @param {MediaType} [params.type='gifs']
 * @param {number} [params.page=1]
 * @param {AbortSignal} [params.signal]
 * @returns {Promise<{ data: KlipyMediaItem[], page: number, type: string, query: string }>}
 */
export const searchMedia = async ({ query, type = 'gifs', page = 1, signal } = {}) => {
  const cleanQuery = query ? query.trim() : '';
  if (!cleanQuery) {
    return { data: [], page, type, query: '' };
  }

  const response = await mediaPage(`${KLIPY_API_URL}/api/search`, {
    params: {
      q: cleanQuery,
      type,
      page,
    },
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
 * @param {AbortSignal} [signal]
 * @param {number} [page=1]
 * @returns {Promise<KlipyMediaItem[]>}
 */
export const fetchTrendingGifs = async (signal, page = 1) => {
  const res = await fetchTrendingMedia({ type: 'gifs', page, signal });
  return res.data;
};

/**
 * Backwards compatible helper for searching GIFs
 * @param {string} query
 * @param {AbortSignal} [signal]
 * @param {number} [page=1]
 * @returns {Promise<KlipyMediaItem[]>}
 */
export const searchGifs = async (query, signal, page = 1) => {
  const res = await searchMedia({ query, type: 'gifs', page, signal });
  return res.data;
};

import axios from 'axios';
import { markRecommendations, sessionSignals } from '@/stores/playEvents';

const SONG_URL = import.meta.env.VITE_SONG_URL;

export const songKeys = {
  all: ['songs'],
  search: (query) => [...songKeys.all, 'search', query],
  backendSearch: (query) => [...songKeys.all, 'backendSearch', query],
  album: (id) => [...songKeys.all, 'album', id],
  artist: (id) => [...songKeys.all, 'artist', id],
  externalPlaylist: (id) => [...songKeys.all, 'externalPlaylist', id],
  recommendations: (id) => [...songKeys.all, 'recommendations', id],
  song: (id) => [...songKeys.all, 'song', id],
};

export const searchSongs = async (query) => {
  if (!query?.trim()) return null;
  const { data } = await axios.get(`${SONG_URL}/search?q=${query}`);
  return data?.data;
};

const API_URL = import.meta.env.VITE_API_URL;

export const searchSongsBackend = async (query, limit = 10, signal) => {
  if (!query?.trim()) return null;
  const { data } = await axios.get(`${API_URL}/api/music/search`, {
    params: { q: query, limit },
    withCredentials: true,
    signal,
  });
  return data?.data;
};

export const fetchAlbum = async (id) => {
  const { data } = await axios
    .get(`${API_URL}/api/music/albums/${encodeURIComponent(id)}`, {
      withCredentials: true,
      timeout: 10000,
    })
    .catch(() => axios.get(`${SONG_URL}/album`, { params: { id } }));
  return data?.data;
};

export const fetchArtist = async (id) => {
  const { data } = await axios.get(`${SONG_URL}/artist?id=${id}`);
  return data?.data;
};

export const fetchExternalPlaylist = async (id) => {
  const { data } = await axios.get(`${SONG_URL}/playlist?id=${id}`);
  return data?.data;
};

/**
 * What plays after a song. This session's quick skips and finished songs go along so autoplay
 * follows them.
 */
export const fetchSongRecommendations = async (id, { exclude, signal } = {}) => {
  try {
    const { skipped, finished } = sessionSignals();
    const params = new URLSearchParams({ limit: exclude !== undefined ? '6' : '20' });
    if (exclude) params.set('exclude', exclude);
    if (skipped.length) params.set('skipped', skipped.join(','));
    if (finished.length) params.set('finished', finished.join(','));
    const { data } = await axios.get(`${API_URL}/api/play-next/${id}?${params}`, {
      signal,
      withCredentials: true,
    });
    const songs = data?.data || [];
    markRecommendations(id, songs);
    return songs;
  } catch (error) {
    if (signal) throw error;
    return [];
  }
};

export const fetchSongById = async (id) => {
  const { data } = await axios.get(`${SONG_URL}/song?id=${id}`);
  return data?.data?.[0] || data?.data;
};

import axios from 'axios';

export const endpoint = import.meta.env.VITE_API_URL + '/api/music/uploads';

export function uploadMessage(error, stage) {
  const status = error.response?.status;
  if (status === 413) return 'The upload was rejected as too large. Choose an MP3 up to 32 MB.';
  if (status === 401) return 'Your session expired. Sign in again before publishing.';
  if (status === 403)
    return stage === 'upload'
      ? 'The upload link was rejected or expired. Retry to get a new link.'
      : 'You need music admin access to publish.';
  if (status === 429) return 'Too many requests. Wait a moment and retry.';
  if (status === 408 || status === 504 || ['ETIMEDOUT', 'ECONNABORTED'].includes(error.code))
    return stage === 'publish'
      ? 'Publishing timed out. Retry to check whether it finished.'
      : 'The upload timed out. Please retry.';
  if (stage === 'upload')
    return 'Could not send the MP3 to storage. Retry or check the R2 upload permissions.';
  const reason = error.response?.data?.message;
  if (typeof reason === 'string' && reason) return reason;
  if (!error.response) return 'Could not reach SyncVibe. Check your connection and retry.';
  return 'Could not publish this recording. Please retry.';
}

// The signed request goes straight to R2, without the API session or an inferred file type.
export async function sendMusicFile(ticket, file, controller, onProgress) {
  let timer;
  let stalled = false;
  function resetTimer() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, 30000);
  }
  resetTimer();
  try {
    await axios.put(ticket.url, file, {
      headers: ticket.headers,
      withCredentials: false,
      timeout: 300000,
      signal: controller.signal,
      onUploadProgress: ({ loaded }) => {
        if (!timer || controller.signal.aborted) return;
        resetTimer();
        onProgress(Math.min(100, Math.floor((loaded * 100) / file.size)));
      },
    });
  } catch (error) {
    if (stalled) throw new Error('Upload stalled for 30 seconds. Please retry.', { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
    timer = null;
  }
}

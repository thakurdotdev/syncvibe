import { CONTENT_IN } from '@/lib/motion';
import { useState } from 'react';

/**
 * The entering animation for content that replaces a spinner: CONTENT_IN if the screen opened
 * while still loading, nothing if its data was already there. Content from the cache is in the
 * first frame and stays still; only content you waited for fades in.
 */
export function useArrival(loading: boolean) {
  const [waited] = useState(loading);
  return waited ? CONTENT_IN : undefined;
}

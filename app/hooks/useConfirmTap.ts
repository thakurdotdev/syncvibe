import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a button stays asking "sure?" before it goes back to normal. */
const ARMED_MS = 3000;

/**
 * Confirm in place: the first tap turns the button into its question ("Clear all?"), a second
 * tap within 3 seconds does it. For small destructive actions inside a sheet or list, where a
 * dialog would cover what is being cleared, and a second sheet would stack on the first.
 */
export function useConfirmTap(action: () => void) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const tap = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (armed) {
      setArmed(false);
      action();
      return;
    }
    setArmed(true);
    timer.current = setTimeout(() => setArmed(false), ARMED_MS);
  }, [armed, action]);

  return { armed, tap };
}

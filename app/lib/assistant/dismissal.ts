// Android can extend the reading time. A late reply must never reopen a canceled timer.
export function scheduleDismissal(
  message: string,
  recommendedTimeout: (delay: number) => Promise<number>,
  canLeave: () => boolean,
  leave: () => void
) {
  const delay = Math.min(3500, Math.max(1400, message.length * 45));
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  void recommendedTimeout(delay)
    .catch(() => delay)
    .then((ms) => {
      if (cancelled) return;
      timer = setTimeout(
        () => {
          if (!cancelled && canLeave()) leave();
        },
        Math.max(delay, ms)
      );
    });
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

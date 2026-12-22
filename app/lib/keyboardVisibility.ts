/** A fresh keyboard event takes priority over an older window snapshot. */
export function keyboardVisibility(
  read: () => Promise<boolean | null>,
  publish: (visible: boolean) => void,
  initial = false
) {
  let visible = initial;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const invalidate = () => {
    revision++;
    clearTimeout(timer);
  };

  // A lost hide can also happen without a route change. Only check while the keyboard
  // is keeping the controls hidden, and stop as soon as the window reports it gone.
  const checkWhileHidden = () => {
    if (visible) timer = setTimeout(reconcile, 1500);
  };
  const event = (next: boolean) => {
    invalidate();
    visible = next;
    publish(next);
    checkWhileHidden();
  };
  async function reconcile() {
    invalidate();
    const request = revision;
    const result = await read().catch(() => null);
    if (request !== revision) return;
    if (result !== null) {
      visible = result;
      publish(result);
    }
    checkWhileHidden();
  }
  const afterTransition = () => {
    invalidate();
    // Insets can still belong to the departing screen during a navigation transition.
    timer = setTimeout(reconcile, 300);
  };
  return { event, reconcile, afterTransition, dispose: invalidate };
}

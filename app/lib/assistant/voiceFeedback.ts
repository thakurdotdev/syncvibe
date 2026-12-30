// One wait spans recognition, planning and execution. These timers never complete a request.
export function scheduleVoiceFeedback(show: (stage: 'dots' | 'hint') => void) {
  const dots = setTimeout(() => show('dots'), 250);
  const hint = setTimeout(() => show('hint'), 3200);
  return () => {
    clearTimeout(dots);
    clearTimeout(hint);
  };
}

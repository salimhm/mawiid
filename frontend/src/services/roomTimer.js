// Meeting duration as seconds, fed by `room.timer` events from the event socket.
// The backend computes room_elapsed_ms; between events it only advances on the
// monotonic clock, so a wrong system clock on this device does not change it.
export function createRoomTimer() {
  const listeners = new Set();
  let anchor = null;
  let seconds = null;
  let tick;

  const elapsedMs = () =>
    anchor
      ? Math.max(0, anchor.elapsedMs + performance.now() - anchor.receivedAt)
      : null;

  const emit = (next) => {
    if (next === seconds) return;
    seconds = next;
    listeners.forEach((listener) => listener());
  };

  const run = () => {
    clearTimeout(tick);
    const elapsed = elapsedMs();
    emit(elapsed === null ? null : Math.floor(elapsed / 1000));
    if (elapsed !== null) tick = setTimeout(run, 1000 - (elapsed % 1000) + 5);
  };

  const update = (event) => {
    anchor =
      typeof event?.room_elapsed_ms === 'number'
        ? { elapsedMs: event.room_elapsed_ms, receivedAt: performance.now() }
        : null;
    run();
  };

  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    update,
    clear: () => update(null),
    subscribe,
    getSnapshot: () => seconds,
  };
}

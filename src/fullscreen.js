// Best-effort fullscreen helper for web play. Must be invoked synchronously from a
// user gesture (tap/click/keydown) or browsers will reject the request.
// Every failure mode is swallowed so the game still runs in a normal tab — e.g.
// iPhone Safari does not expose Element.requestFullscreen outside of video.

export function isFullscreenActive(doc = globalThis.document) {
  if (!doc) return false;
  return Boolean(
    doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.webkitCurrentFullScreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement
  );
}

export function requestGameFullscreen(root = globalThis.document?.documentElement) {
  const doc = root?.ownerDocument || globalThis.document;
  if (!root || isFullscreenActive(doc)) return Promise.resolve(false);

  const request =
    root.requestFullscreen ||
    root.webkitRequestFullscreen ||
    root.webkitRequestFullScreen ||
    root.mozRequestFullScreen ||
    root.msRequestFullscreen;
  if (typeof request !== 'function') return Promise.resolve(false);

  const lockPortrait = () => {
    try {
      const orientation = globalThis.screen?.orientation;
      const result = orientation?.lock?.('portrait');
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // Orientation lock is optional and unsupported on most desktop browsers.
    }
  };

  try {
    const result = request.call(root, { navigationUI: 'hide' });
    if (result && typeof result.then === 'function') {
      return result
        .then(() => {
          lockPortrait();
          return true;
        })
        .catch(() => false);
    }
    lockPortrait();
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}

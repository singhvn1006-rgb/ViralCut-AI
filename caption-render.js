/*
 * ViralCut AI
 * Caption renderer for video overlay
 *
 * Sub-Phase 1C — placeholder caption rendering
 *
 * HONESTY NOTE:
 * - Words are placeholder data with fake timing, not real transcription.
 * - Real transcription (Whisper WASM) comes in Sub-Phase 1B.
 * - Downloaded MP4 does NOT have captions baked in.
 *   (Caption is a CSS overlay shown only during preview.)
 */

export function generatePlaceholderWords(duration, language) {
  const text = language === "hinglish"
    ? "Sample Hinglish caption demo"
    : "Sample English caption demo";

  const safeDuration =
    Number.isFinite(duration) && duration > 0 ? duration : 5;

  const words = text.trim().split(/\s+/);

  if (words.length === 0) return [];

  const wordDuration = safeDuration / words.length;

  return words.map((word, i) => ({
    word,
    start: i * wordDuration,
    end: (i + 1) * wordDuration
  }));
}

export function createOverlay() {
  const overlay = document.createElement("div");
  overlay.className = "caption-overlay";
  overlay.hidden = true;

  const container = document.createElement("div");
  container.className = "caption-words";
  overlay.appendChild(container);

  return overlay;
}

export function updateOverlay(overlay, state) {
  if (!overlay) return;

  if (!state || state.status !== "ready" || !state.words.length) {
    overlay.hidden = true;
    return;
  }

  overlay.hidden = false;
  overlay.dataset.position = state.style.position;

  const container = overlay.querySelector(".caption-words");
  if (!container) return;

  container.innerHTML = "";
  container.style.fontSize = state.style.fontSize + "px";
  container.style.color = state.style.color;

  state.words.forEach((wordObj, i) => {
    const span = document.createElement("span");
    span.className = "caption-word";
    span.dataset.index = String(i);
    span.textContent = wordObj.word;
    container.appendChild(span);

    if (i < state.words.length - 1) {
      container.appendChild(document.createTextNode(" "));
    }
  });
}

export function updateOverlayTime(overlay, state, currentTime) {
  if (!overlay || !state || state.status !== "ready") return;
  if (overlay.hidden) return;

  const container = overlay.querySelector(".caption-words");
  if (!container) return;

  const wordSpans = container.querySelectorAll(".caption-word");
  if (!wordSpans.length) return;

  const t = Number(currentTime) || 0;

  state.words.forEach((wordObj, i) => {
    const span = wordSpans[i];
    if (!span) return;

    const isPast = t >= wordObj.end;
    const isCurrent = t >= wordObj.start && t < wordObj.end;
    const isFuture = t < wordObj.start;

    span.classList.toggle("past", isPast);
    span.classList.toggle("active", isCurrent);
    span.classList.toggle("future", isFuture);
  });
}

export function getVideoDuration(video) {
  if (!video) return Promise.resolve(5);

  if (Number.isFinite(video.duration) && video.duration > 0) {
    return Promise.resolve(video.duration);
  }

  return new Promise((resolve) => {
    let settled = false;

    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    video.addEventListener("loadedmetadata", () => {
      done(video.duration || 5);
    }, { once: true });

    setTimeout(() => done(video.duration || 5), 3000);
  });
}


import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Mp4OutputFormat
} from "https://esm.sh/mediabunny";

function createOverlayCanvas(width, height) {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function wrapCaption(ctx, text, maxWidth) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];

  const lines = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? line + " " + word : word;

    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }

  if (line) lines.push(line);
  return lines;
}

function drawCaption(ctx, text, width, height, overlay) {
  const cleanText = String(text || "").trim();
  if (!cleanText) return;

  const baseSize = Number(overlay.fontSize) || 32;
  const fontSize = Math.max(
    18,
    Math.min(baseSize, Math.round(width * 0.075))
  );

  const maxTextWidth = width * 0.88;
  const lineHeight = Math.round(fontSize * 1.22);

  ctx.save();
  ctx.font = `bold ${fontSize}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  const lines = wrapCaption(ctx, cleanText, maxTextWidth);
  const visibleLines = lines.slice(0, 3);

  const blockHeight = visibleLines.length * lineHeight;
  const paddingX = Math.round(fontSize * 0.55);
  const paddingY = Math.round(fontSize * 0.3);

  let centerY;

  if (overlay.position === "top") {
    centerY = Math.max(
      blockHeight / 2 + paddingY + 12,
      height * 0.12
    );
  } else if (overlay.position === "center") {
    centerY = height / 2;
  } else {
    centerY = height - Math.max(
      blockHeight / 2 + paddingY + 12,
      height * 0.12
    );
  }

  const widestLine = Math.max(
    0,
    ...visibleLines.map(line => ctx.measureText(line).width)
  );

  const boxWidth = Math.min(
    width * 0.94,
    widestLine + paddingX * 2
  );

  const boxHeight = blockHeight + paddingY * 2;
  const boxX = (width - boxWidth) / 2;
  const boxY = centerY - boxHeight / 2;

  ctx.fillStyle = "rgba(0, 0, 0, 0.58)";
  ctx.fillRect(boxX, boxY, boxWidth, boxHeight);

  const firstY =
    centerY - blockHeight / 2 + lineHeight / 2;

  visibleLines.forEach((line, index) => {
    const y = firstY + index * lineHeight;

    ctx.lineWidth = Math.max(2, fontSize * 0.12);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.95)";
    ctx.strokeText(line, width / 2, y, maxTextWidth);

    ctx.fillStyle = overlay.color || "#ffffff";
    ctx.fillText(line, width / 2, y, maxTextWidth);
  });

  ctx.restore();
}

export async function exportSelectedMoments(
  file,
  moments,
  onProgress,
  onClip,
  options = {}
) {
  if (!file || !file.size) {
    throw new Error("Original video is missing.");
  }

  if (!Array.isArray(moments) || moments.length === 0) {
    throw new Error("No video moments selected.");
  }

  const presets = {
    original: null,
    "9:16": { width: 1080, height: 1920 },
    "16:9": { width: 1920, height: 1080 },
    "1:1": { width: 1080, height: 1080 }
  };

  const selectedRatio = options.aspectRatio || "original";
  const preset = presets[selectedRatio];

  if (!(selectedRatio in presets)) {
    throw new Error("Unsupported aspect ratio: " + selectedRatio);
  }

  const overlay = options.overlay || {};

  const subtitles = Array.isArray(overlay.subtitles)
    ? overlay.subtitles
        .filter(item =>
          item &&
          Number.isFinite(Number(item.start)) &&
          Number.isFinite(Number(item.end)) &&
          Number(item.end) > Number(item.start) &&
          String(item.text || "").trim()
        )
        .map(item => ({
          start: Number(item.start),
          end: Number(item.end),
          text: String(item.text).trim()
        }))
        .sort((a, b) => a.start - b.start)
    : [];

  const hasOverlay =
    Boolean(String(overlay.text || "").trim()) ||
    subtitles.length > 0;

  let completed = 0;

  for (let i = 0; i < moments.length; i++) {
    const moment = moments[i];
    const start = Number(moment.start);
    const end = Number(moment.end);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start
    ) {
      throw new Error("Invalid time range in moment " + (i + 1));
    }

    const input = new Input({
      source: new BlobSource(file),
      formats: ALL_FORMATS
    });

    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget()
    });

    let overlayCanvas = null;
    let overlayCtx = null;

    const videoOptions = (preset || hasOverlay)
      ? {
          ...(preset
            ? {
                width: preset.width,
                height: preset.height,
                fit: options.fit || "cover"
              }
            : {}),

          forceTranscode: true,
          hardwareAcceleration: "prefer-hardware",

          process: hasOverlay
            ? (sample) => {
                const width = sample.displayWidth;
                const height = sample.displayHeight;

                if (
                  !overlayCanvas ||
                  overlayCanvas.width !== width ||
                  overlayCanvas.height !== height
                ) {
                  overlayCanvas = createOverlayCanvas(
                    width,
                    height
                  );

                  overlayCtx = overlayCanvas.getContext("2d");

                  if (!overlayCtx) {
                    throw new Error(
                      "Could not create the video overlay canvas."
                    );
                  }
                }

                overlayCtx.clearRect(0, 0, width, height);
                sample.draw(overlayCtx, 0, 0);

                const sourceTime =
                  Number(sample.timestamp) + start;

                const activeSubtitle = subtitles.find(item =>
                  sourceTime >= item.start &&
                  sourceTime < item.end
                );

                const displayText = activeSubtitle
                  ? activeSubtitle.text
                  : overlay.text;

                drawCaption(
                  overlayCtx,
                  displayText,
                  width,
                  height,
                  overlay
                );

                return overlayCanvas;
              }
            : undefined
        }
      : undefined;

    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      trim: { start, end },
      audio: options.mute ? { discard: true } : undefined,
      video: videoOptions
    });

    if (!conversion.isValid) {
      throw new Error(
        "Cannot export moment " + (i + 1) +
        ". Unsupported video or audio format."
      );
    }

    conversion.onProgress = value => {
      if (onProgress) {
        onProgress({
          clip: i + 1,
          totalClips: moments.length,
          progress: value,
          overallProgress:
            ((completed + value) / moments.length) * 100,
          start,
          end,
          score: moment.score
        });
      }
    };

    await conversion.execute();

    const buffer = output.target.buffer;

    if (!buffer || !buffer.byteLength) {
      throw new Error("Clip " + (i + 1) + " is empty.");
    }

    const blob = new Blob(
      [buffer],
      { type: "video/mp4" }
    );

    if (onClip) {
      await onClip({
        blob,
        index: i + 1,
        start,
        end,
        score: moment.score,
        totalClips: moments.length
      });
    }

    completed++;
  }

  return {
    completed: true,
    totalClips: completed
  };
}

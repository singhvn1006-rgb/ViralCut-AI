
import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Mp4OutputFormat
} from "https://esm.sh/mediabunny";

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

  const total = moments.length;
  let completed = 0;

  const presets = {
    original: null,
    "9:16": { width: 1080, height: 1920 },
    "16:9": { width: 1920, height: 1080 },
    "1:1": { width: 1080, height: 1080 }
  };

  const selectedRatio = options.aspectRatio || "original";
  const preset = presets[selectedRatio];

  for (let i = 0; i < total; i++) {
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

    const overlay = options.overlay || {};

    const hasOverlay =
      Boolean(overlay.text) ||
      (Array.isArray(overlay.subtitles) &&
        overlay.subtitles.length > 0);

    let overlayCanvas = null;
    let overlayCtx = null;

    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      trim: { start, end },

      audio: options.mute
        ? { discard: true }
        : undefined,

      video: (preset || hasOverlay) ? {
        ...(preset ? {
          width: preset.width,
          height: preset.height,
          fit: options.fit || "cover"
        } : {}),

        forceTranscode: true,
        hardwareAcceleration: "prefer-hardware",

        process: hasOverlay ? (sample) => {
          const width = sample.displayWidth;
          const height = sample.displayHeight;

          if (!overlayCanvas) {
            overlayCanvas = new OffscreenCanvas(width, height);
            overlayCtx = overlayCanvas.getContext("2d");
          }

          overlayCtx.clearRect(0, 0, width, height);
          sample.draw(overlayCtx, 0, 0);

          const clipTime = sample.timestamp + start;

          const activeSubtitle = Array.isArray(overlay.subtitles)
            ? overlay.subtitles.find(item =>
                clipTime >= Number(item.start) &&
                clipTime < Number(item.end)
              )
            : null;

          const displayText = activeSubtitle
            ? activeSubtitle.text
            : overlay.text;

          if (displayText) {
            const size = Number(overlay.fontSize) || 32;
            const margin = size * 1.5;

            let y = height - margin;

            if (overlay.position === "top") {
              y = margin;
            } else if (overlay.position === "center") {
              y = height / 2;
            }

            overlayCtx.font = `bold ${size}px Arial`;
            overlayCtx.textAlign = "center";
            overlayCtx.textBaseline = "middle";
            overlayCtx.fillStyle = overlay.color || "#ffffff";
            overlayCtx.shadowColor = "#000000";
            overlayCtx.shadowBlur = 5;

            overlayCtx.fillText(
              displayText,
              width / 2,
              y,
              width * 0.9
            );
          }

          return overlayCanvas;
        } : undefined
      } : undefined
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
          totalClips: total,
          progress: value,
          overallProgress:
            ((completed + value) / total) * 100,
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

    const blob = new Blob([buffer], {
      type: "video/mp4"
    });

    if (onClip) {
      await onClip({
        blob,
        index: i + 1,
        start,
        end,
        score: moment.score,
        totalClips: total
      });
    }

    completed++;
  }

  return {
    completed: true,
    totalClips: completed
  };
}

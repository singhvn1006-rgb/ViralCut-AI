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

  if (!Array.isArray(moments) || !moments.length) {
    throw new Error("No video moments selected.");
  }

  const presets = {
    original: null,
    "9:16": { width: 720, height: 1280 },
    "16:9": { width: 1280, height: 720 },
    "1:1": { width: 720, height: 720 }
  };

  const ratio = options.aspectRatio || "original";

  if (!Object.prototype.hasOwnProperty.call(presets, ratio)) {
    throw new Error("Unsupported aspect ratio: " + ratio);
  }

  const preset = presets[ratio];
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
      throw new Error("Invalid clip time.");
    }

    const input = new Input({
      source: new BlobSource(file),
      formats: ALL_FORMATS
    });

    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget()
    });

    const videoOptions = preset
      ? {
          width: preset.width,
          height: preset.height,
          fit: options.fit || "cover",
          forceTranscode: true,
          hardwareAcceleration: "prefer-software"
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
        "Video format is not supported for export."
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
      throw new Error("Exported clip is empty.");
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

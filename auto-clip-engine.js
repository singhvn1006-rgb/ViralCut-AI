
import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Mp4OutputFormat
} from "https://esm.sh/mediabunny";

const PRESETS = {
  original: null,
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 }
};

function validateMoment(moment, index, duration) {
  const start = Number(moment.start);
  const end = Number(moment.end);

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start ||
    end > duration + 0.5
  ) {
    throw new Error("Invalid scene time: " + (index + 1));
  }

  return { start, end };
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

  if (!Array.isArray(moments) || !moments.length) {
    throw new Error("Select at least one scene.");
  }

  const ratio = options.aspectRatio || "original";

  if (!Object.prototype.hasOwnProperty.call(PRESETS, ratio)) {
    throw new Error("Unsupported aspect ratio.");
  }

  const preset = PRESETS[ratio];

  let completed = 0;
  const total = moments.length;

  // Read source video metadata
  const metadataInput = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS
  });

  const duration = await metadataInput.computeDuration();

  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("Could not read video duration.");
  }

  for (let i = 0; i < total; i++) {
    const moment = moments[i];
    const { start, end } = validateMoment(
      moment,
      i,
      duration
    );

    let input;
    let output;
    let conversion;

    try {
      input = new Input({
        source: new BlobSource(file),
        formats: ALL_FORMATS
      });

      output = new Output({
        format: new Mp4OutputFormat(),
        target: new BufferTarget()
      });

      const conversionOptions = {
        input,
        output,
        tracks: "primary",
        trim: { start, end }
      };

      if (options.mute) {
        conversionOptions.audio = { discard: true };
      }

      // Re-encode only when aspect ratio conversion is requested.
      if (preset) {
        conversionOptions.video = {
          width: preset.width,
          height: preset.height,
          fit: options.fit || "contain",
          forceTranscode: true,
          hardwareAcceleration: "no-preference"
        };
      }

      conversion = await Conversion.init(conversionOptions);

      if (!conversion.isValid) {
        throw new Error(
          "Video format cannot be converted for scene " + (i + 1)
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

      if (!buffer || buffer.byteLength === 0) {
        throw new Error("Empty MP4 generated.");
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
          totalClips: total,
          aspectRatio: ratio
        });
      }

      completed++;

    } catch (error) {
      throw new Error(
        "Scene " + (i + 1) + " export failed: " +
        (error.message || "Unknown encoding error")
      );
    } finally {
      if (conversion && typeof conversion.cancel === "function") {
        // No action needed after completed conversion.
      }
    }
  }

  return {
    completed: true,
    totalClips: completed,
    aspectRatio: ratio
  };
}

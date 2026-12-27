import { detectViralScenes } from "./ai-engine.js";
import { generateMetadata } from "./metadata-engine.js";

import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Mp4OutputFormat
} from "https://esm.sh/mediabunny";

/*
 * ViralCut AI
 * AI scene detection + 30 second clip export
 */

export async function generateClips(file, options = {}) {
  if (!file || !file.size) {
    throw new Error("Please upload a video first.");
  }

  const {
    aspectRatio = "9:16",
    onStatus,
    onProgress,
    onClip
  } = options;

  const status = message => {
    if (typeof onStatus === "function") {
      onStatus(message);
    }
  };

  const progress = (percent, message) => {
    if (typeof onProgress === "function") {
      onProgress(percent, message);
    }
  };

  status("AI video analysis starting...");
  progress(0, "Preparing video");

  // STEP 1: AI scene detection
  const analysis = await detectViralScenes(file, {
    maxFrames: 60,
    sampleEverySeconds: 4,

    onStatus: message => {
      status(message);
    },

    onProgress: data => {
      const percent = Math.round(
        Number(data?.percent) || 0
      );

      progress(
        Math.min(40, Math.round(percent * 0.4)),
        "AI analysing video..."
      );
    }
  });

  const duration = Number(analysis.duration);

  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("Could not read video duration.");
  }

  const scenes = Array.isArray(analysis.scenes)
    ? analysis.scenes
    : [];

  if (scenes.length === 0) {
    throw new Error(
      "AI could not find suitable moments in this video."
    );
  }

  // STEP 2: Prepare approximately 30-second clips
  const moments = scenes
    .map(scene => {
      const time = Number(scene.time);

      if (!Number.isFinite(time)) return null;

      const start = Math.max(
        0,
        Math.min(duration, time - 15)
      );

      const end = Math.min(
        duration,
        start + 30
      );

      if (end <= start) return null;

      return {
        start,
        end,
        score: scene.score,
        label: scene.label
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .sort((a, b) => a.start - b.start);

  if (moments.length === 0) {
    throw new Error("No usable clips were found.");
  }

  status(`${moments.length} moments selected. Creating clips...`);

  // STEP 3: Export clips one by one
  const presets = {
    original: null,
    "9:16": { width: 720, height: 1280 },
    "16:9": { width: 1280, height: 720 },
    "1:1": { width: 720, height: 720 }
  };

  if (!Object.prototype.hasOwnProperty.call(presets, aspectRatio)) {
    throw new Error("Unsupported aspect ratio.");
  }

  const preset = presets[aspectRatio];
  let completed = 0;

  for (let i = 0; i < moments.length; i++) {
    const moment = moments[i];

    status(`Creating clip ${i + 1} of ${moments.length}...`);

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
          fit: "cover",
          forceTranscode: true
        }
      : undefined;

    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      trim: {
        start: moment.start,
        end: moment.end
      },
      video: videoOptions
    });

    if (!conversion.isValid) {
      throw new Error(
        `Clip ${i + 1} cannot be exported in this format.`
      );
    }

    conversion.onProgress = value => {
      const clipProgress = Math.max(
        0,
        Math.min(1, Number(value) || 0)
      );

      const overall = 40 + (
        (completed + clipProgress) / moments.length
      ) * 60;

      progress(
        Math.round(overall),
        `Creating clip ${i + 1} of ${moments.length}`
      );
    };

    await conversion.execute();

    const buffer = output.target.buffer;

    if (!buffer || !buffer.byteLength) {
      throw new Error(`Clip ${i + 1} is empty.`);
    }

    const blob = new Blob(
      [buffer],
      { type: "video/mp4" }
    );

    const metadata = generateMetadata(moment);

    if (typeof onClip === "function") {
      await onClip(blob, i + 1, metadata);
    }

    completed++;
  }

  progress(100, "All clips created successfully.");
  status(`${completed} clips are ready to download.`);

  return {
    completed: true,
    totalClips: completed
  };
}

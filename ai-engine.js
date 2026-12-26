
import {
  pipeline,
  RawImage
} from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

const MODEL_ID = "onnx-community/mobilenet_v2_1.0_224";

let classifierPromise = null;

// Load AI model once and reuse it.
async function getClassifier(onStatus) {
  if (!classifierPromise) {
    classifierPromise = pipeline(
      "image-classification",
      MODEL_ID,
      {
        dtype: "q8"
      }
    );
  }

  if (onStatus) {
    onStatus("AI model loading...");
  }

  try {
    return await classifierPromise;
  } catch (error) {
    classifierPromise = null;
    throw error;
  }
}

function waitForEvent(element, eventName) {
  return new Promise((resolve, reject) => {
    const onSuccess = () => {
      cleanup();
      resolve();
    };

    const onError = () => {
      cleanup();
      reject(new Error("Video could not be read."));
    };

    const cleanup = () => {
      element.removeEventListener(eventName, onSuccess);
      element.removeEventListener("error", onError);
    };

    element.addEventListener(eventName, onSuccess, {
      once: true
    });

    element.addEventListener("error", onError, {
      once: true
    });
  });
}

async function seekVideo(video, time) {
  if (Math.abs(video.currentTime - time) < 0.05) {
    return;
  }

  const seekPromise = waitForEvent(video, "seeked");
  video.currentTime = time;
  await seekPromise;
}

function compareFrames(previous, current) {
  if (!previous || !current) return 0;

  let difference = 0;
  let samples = 0;

  for (let i = 0; i < current.length; i += 48) {
    difference += Math.abs(
      current[i] - previous[i]
    );
    samples++;
  }

  if (!samples) return 0;

  return Math.min(
    100,
    (difference / samples / 255) * 100 * 2
  );
}

function makeCandidate(time, label, confidence, motion) {
  const aiScore = Math.round(
    confidence * 65 + motion * 0.35
  );

  return {
    time,
    start: Math.max(0, time - 5),
    end: time + 5,
    label,
    confidence: Math.round(confidence * 100),
    motion: Math.round(motion),
    score: Math.min(100, aiScore)
  };
}

export async function detectViralScenes(
  file,
  options = {}
) {
  if (!file || !file.size) {
    throw new Error("Please select a video first.");
  }

  const onProgress = options.onProgress || (() => {});
  const onStatus = options.onStatus || (() => {});

  const classifier = await getClassifier(onStatus);

  const video = document.createElement("video");
  const videoURL = URL.createObjectURL(file);

  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.src = videoURL;

  try {
    onStatus("Reading video...");

    await waitForEvent(video, "loadedmetadata");

    const duration = video.duration;

    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Video duration not detected.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = 224;
    canvas.height = 224;

    const context = canvas.getContext("2d", {
      willReadFrequently: true
    });

    if (!context) {
      throw new Error("Canvas is not supported.");
    }

    const maxFrames = options.maxFrames || 100;

    const interval = Math.max(
      options.sampleEverySeconds || 3,
      duration / maxFrames
    );

    const totalFrames = Math.ceil(duration / interval);

    let previousPixels = null;
    const candidates = [];

    for (let index = 0; index < totalFrames; index++) {
      const time = Math.min(
        index * interval,
        Math.max(0, duration - 0.1)
      );

      await seekVideo(video, time);

      context.drawImage(
        video,
        0,
        0,
        224,
        224
      );

      const pixels = context.getImageData(
        0,
        0,
        224,
        224
      ).data;

      const motion = compareFrames(
        previousPixels,
        pixels
      );

      previousPixels = new Uint8ClampedArray(pixels);

      const image = RawImage.fromCanvas(canvas);

      const predictions = await classifier(image, {
        top_k: 1
      });

      const best = predictions[0];

      if (best) {
        candidates.push(
          makeCandidate(
            time,
            best.label,
            best.score,
            motion
          )
        );
      }

      onProgress({
        current: index + 1,
        total: totalFrames,
        percent: Math.round(
          ((index + 1) / totalFrames) * 100
        ),
        time
      });

      onStatus(
        `Analyzing frame ${index + 1} of ${totalFrames}`
      );
    }

    // Select high-scoring, non-overlapping moments.
    const ranked = [...candidates].sort(
      (a, b) => b.score - a.score
    );

    const selected = [];

    for (const item of ranked) {
      const overlaps = selected.some(
        existing =>
          Math.abs(existing.time - item.time) < 8
      );

      if (!overlaps) {
        selected.push(item);
      }

      if (selected.length >= 10) break;
    }

    selected.sort((a, b) => a.time - b.time);

    onStatus("AI scene analysis completed.");

    return {
      duration,
      totalFrames,
      scenes: selected,
      method: "Frame classification + visual change heuristic",
      note: "Experimental highlight score, not a prediction of viral views."
    };

  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(videoURL);
  }
}

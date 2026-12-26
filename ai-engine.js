
import { pipeline } from
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

const MODEL_ID = "onnx-community/mobilenet_v2_1.0_224";

let classifierPromise = null;

async function getClassifier(onStatus) {
  if (!classifierPromise) {
    classifierPromise = pipeline(
      "image-classification",
      MODEL_ID,
      {
        device: "wasm"
      }
    );
  }

  if (onStatus) {
    onStatus("Loading AI model...");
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
      reject(new Error("Could not read video frame."));
    };

    const cleanup = () => {
      element.removeEventListener(eventName, onSuccess);
      element.removeEventListener("error", onError);
    };

    element.addEventListener(eventName, onSuccess, { once: true });
    element.addEventListener("error", onError, { once: true });
  });
}

async function seekVideo(video, time) {
  if (Math.abs(video.currentTime - time) < 0.05) {
    return;
  }

  const ready = waitForEvent(video, "seeked");

  video.currentTime = time;

  await ready;
}

function compareFrames(previous, current) {
  const width = 32;
  const height = 32;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d", {
    willReadFrequently: true
  });

  context.drawImage(current, 0, 0, width, height);

  const currentPixels = context.getImageData(
    0, 0, width, height
  ).data;

  if (!previous) {
    return 0;
  }

  context.drawImage(previous, 0, 0, width, height);

  const previousPixels = context.getImageData(
    0, 0, width, height
  ).data;

  let difference = 0;
  let count = 0;

  for (let i = 0; i < currentPixels.length; i += 4) {
    const currentGray =
      (currentPixels[i] +
       currentPixels[i + 1] +
       currentPixels[i + 2]) / 3;

    const previousGray =
      (previousPixels[i] +
       previousPixels[i + 1] +
       previousPixels[i + 2]) / 3;

    difference += Math.abs(currentGray - previousGray);
    count++;
  }

  return difference / count / 255;
}

function makeFrame(video) {
  const canvas = document.createElement("canvas");

  const scale = Math.min(
    1,
    224 / Math.max(video.videoWidth, video.videoHeight)
  );

  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

  const context = canvas.getContext("2d", {
    willReadFrequently: true
  });

  context.drawImage(video, 0, 0, canvas.width, canvas.height);

  return canvas;
}

export async function detectViralScenes(file, options = {}) {
  if (!file) {
    throw new Error("Please select a video first.");
  }

  const {
    maxFrames = 60,
    sampleEverySeconds = 4,
    onStatus = () => {},
    onProgress = () => {}
  } = options;

  const video = document.createElement("video");

  const videoUrl = URL.createObjectURL(file);

  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = videoUrl;

  try {
    onStatus("Loading video...");

    await new Promise((resolve, reject) => {
      video.addEventListener("loadedmetadata", resolve, { once: true });
      video.addEventListener("error", () => {
        reject(new Error("Video could not be opened."));
      }, { once: true });
    });

    const duration = video.duration;

    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Invalid video duration.");
    }

    const classifier = await getClassifier(onStatus);

    const totalFrames = Math.min(
      maxFrames,
      Math.max(1, Math.ceil(duration / sampleEverySeconds))
    );

    const step = duration / totalFrames;

    const scenes = [];

    let previousFrame = null;

    for (let i = 0; i < totalFrames; i++) {
      const time = Math.min(
        duration - 0.1,
        i * step + step / 2
      );

      onStatus(`Analyzing frame ${i + 1} of ${totalFrames}...`);

      await seekVideo(video, time);

      const frame = makeFrame(video);

      const predictions = await classifier(frame, {
        top_k: 5
      });

      const movement = compareFrames(previousFrame, frame);

      const topPrediction = predictions[0];

      const confidence = topPrediction
        ? Number(topPrediction.score) || 0
        : 0;

      const score =
        confidence * 0.65 +
        Math.min(movement * 3, 1) * 0.35;

      scenes.push({
        time,
        score,
        label: topPrediction?.label || "Highlight"
      });

      previousFrame = frame;

      onProgress({
        percent: Math.round(((i + 1) / totalFrames) * 100),
        current: i + 1,
        total: totalFrames
      });
    }

    scenes.sort((a, b) => b.score - a.score);

    const selectedScenes = [];

    for (const scene of scenes) {
      const tooClose = selectedScenes.some(
        selected => Math.abs(selected.time - scene.time) < 30
      );

      if (!tooClose) {
        selectedScenes.push(scene);
      }

      if (selectedScenes.length >= 8) {
        break;
      }
    }

    selectedScenes.sort((a, b) => a.time - b.time);

    return {
      duration,
      scenes: selectedScenes
    };

  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();

    URL.revokeObjectURL(videoUrl);
  }
}

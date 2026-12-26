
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

let captionerPromise = null;

async function getCaptioner(onStatus) {
  if (!captionerPromise) {
    captionerPromise = pipeline(
      "image-to-text",
      "Xenova/vit-gpt2-image-captioning",
      { dtype: "q8" }
    );
  }

  if (onStatus) onStatus("Loading Smart Description AI...");

  try {
    return await captionerPromise;
  } catch (error) {
    captionerPromise = null;
    throw error;
  }
}

function cleanCaption(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,-]+|[\s.,-]+$/g, "")
    .trim();
}

function makeSmartTitle(caption) {
  let title = cleanCaption(caption);
  if (!title) return "Video Highlights";
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return title.length > 65
    ? title.slice(0, 62).trim() + "..."
    : title;
}

function makeSmartHashtags(captions) {
  const stopWords = new Set([
    "this", "that", "with", "from", "there", "their",
    "about", "while", "where", "which", "when", "what",
    "into", "over", "under", "some", "very", "then",
    "they", "them", "have", "has", "been", "being",
    "the", "and", "for", "are", "was", "were", "a",
    "an", "is", "in", "on", "of", "to", "at", "by"
  ]);

  const words = captions
    .join(" ")
    .toLowerCase()
    .match(/[a-z]{4,}/g) || [];

  const unique = [...new Set(
    words.filter(word => !stopWords.has(word))
  )].slice(0, 5);

  return [
    ...unique.map(word => "#" + word),
    "#Shorts",
    "#Reels",
    "#ViralCutAI"
  ].join(" ");
}

export async function generateSmartDescription(file, options = {}) {
  if (!file || !file.size) {
    throw new Error("Please select a video first.");
  }

  const onStatus = options.onStatus || (() => {});
  const captioner = await getCaptioner(onStatus);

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
    canvas.width = 384;
    canvas.height = 384;

    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Canvas is not supported.");
    }

    const samplePoints = [
      duration * 0.15,
      duration * 0.50,
      duration * 0.85
    ];

    const captions = [];

    for (let i = 0; i < samplePoints.length; i++) {
      const time = Math.min(
        samplePoints[i],
        Math.max(0, duration - 0.1)
      );

      onStatus(`Understanding video frame ${i + 1} of 3...`);

      await seekVideo(video, time);

      context.fillStyle = "#000000";
      context.fillRect(0, 0, 384, 384);

      const scale = Math.min(
        384 / video.videoWidth,
        384 / video.videoHeight
      );

      const width = video.videoWidth * scale;
      const height = video.videoHeight * scale;

      context.drawImage(
        video,
        (384 - width) / 2,
        (384 - height) / 2,
        width,
        height
      );

      const image = RawImage.fromCanvas(canvas);

      const result = await captioner(image, {
        max_new_tokens: 40
      });

      const caption = cleanCaption(
        result && result[0] ? result[0].generated_text : ""
      );

      if (
        caption &&
        !captions.some(
          old => old.toLowerCase() === caption.toLowerCase()
        )
      ) {
        captions.push(caption);
      }
    }

    if (!captions.length) {
      throw new Error("Could not describe the video frames.");
    }

    const title = makeSmartTitle(captions[0]);

    const description = captions
      .map((caption, index) => {
        const sentence = caption.charAt(0).toUpperCase() +
          caption.slice(1).replace(/[.!?]+$/, "");

        return index === 0
          ? sentence + "."
          : "The video also shows " + sentence.charAt(0).toLowerCase() +
            sentence.slice(1) + ".";
      })
      .join(" ");

    const hashtags = makeSmartHashtags(captions);

    return {
      title,
      captions,
      description:
        description +
        "\n\nWhich moment did you like the most? Tell us in the comments!" +
        "\n\nLike, share and follow for more videos." +
        "\n\n" + hashtags
    };

  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(videoURL);
  }
}// SMART AI DESCRIPTION ENGINE

let captionerPromise = null;

async function getCaptioner(onStatus = () => {}) {
  if (!captionerPromise) {
    onStatus("Loading Smart AI model...");

    captionerPromise = pipeline(
      "image-to-text",
      "Xenova/vit-gpt2-image-captioning",
      { dtype: "q8" }
    );
  }

  try {
    return await captionerPromise;
  } catch (error) {
    captionerPromise = null;
    throw error;
  }
}

export async function generateSmartDescription(file, options = {}) {
  if (!file || !file.size) {
    throw new Error("Please upload a video first.");
  }

  const onStatus = options.onStatus || (() => {});

  let videoURL = null;

  try {
    onStatus("Loading Smart AI...");

    const captioner = await getCaptioner(onStatus);

    videoURL = URL.createObjectURL(file);

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = videoURL;

    onStatus("Reading video...");

    await waitForEvent(video, "loadedmetadata");

    const duration = video.duration;

    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Video duration could not be read.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 384;

    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Canvas is not supported.");
    }

    const samplePoints = [
      duration * 0.15,
      duration * 0.50,
      duration * 0.85
    ];

    const captions = [];

    for (let i = 0; i < samplePoints.length; i++) {
      onStatus(`AI is analyzing scene ${i + 1} of 3...`);

      const time = Math.min(
        samplePoints[i],
        Math.max(0, duration - 0.1)
      );

      await seekVideo(video, time);

      context.drawImage(video, 0, 0, 384, 384);

      const image = RawImage.fromCanvas(canvas);

      const result = await captioner(image, {
        max_new_tokens: 40
      });

      const caption = result?.[0]?.generated_text;

      if (caption) {
        captions.push(caption.trim());
      }
    }

    video.pause();
    video.removeAttribute("src");
    video.load();

    if (!captions.length) {
      throw new Error("AI could not describe the video scenes.");
    }

    const cleanCaptions = captions
      .map(text => text.replace(/[.!?]+$/, "").trim())
      .filter(Boolean);

    const title = cleanCaptions[0]
      .split(" ")
      .slice(0, 8)
      .join(" ");

    const description =
      cleanCaptions.join(". ") +
      ". Watch the video and share your thoughts!\n\n" +
      "#ViralVideo #Trending #Shorts #Reels";

    onStatus("Smart Description completed.");

    return {
      title,
      captions: cleanCaptions,
      description
    };

  } finally {
    if (videoURL) {
      URL.revokeObjectURL(videoURL);
    }
  }
}



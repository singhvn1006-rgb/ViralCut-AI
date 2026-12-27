/*
 * ViralCut AI
 * Whisper WASM transcription engine (browser-based)
 *
 * HONESTY NOTE:
 * - Uses Xenova/whisper-tiny (multilingual, ~40MB quantized)
 * - First use downloads model (~40MB). Cached after first load.
 * - Speech-to-text is slow in browser (10-90s for 30s clip)
 * - Hinglish accuracy is LIMITED with whisper-tiny.
 *   Hindi words may be transcribed as English approximations.
 * - For better Hinglish, backend API (Deepgram/Whisper API) is required.
 */

import { pipeline } from
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

const MODEL_ID = "Xenova/whisper-tiny";
const TARGET_SAMPLE_RATE = 16000;

let transcriberPromise = null;
let modelLoaded = false;

async function getTranscriber(onProgress) {
  if (!transcriberPromise) {
    transcriberPromise = pipeline(
      "automatic-speech-recognition",
      MODEL_ID,
      {
        dtype: "q8",
        progress_callback: (data) => {
          if (typeof onProgress === "function") {
            onProgress(data);
          }
        }
      }
    );
  }

  try {
    const transcriber = await transcriberPromise;
    modelLoaded = true;
    return transcriber;
  } catch (error) {
    transcriberPromise = null;
    throw error;
  }
}

export function isModelLoaded() {
  return modelLoaded;
}

async function extractAudioMono16kHz(blob, onStatus) {
  if (onStatus) onStatus("⏳ Extracting audio from clip...");

  const arrayBuffer = await blob.arrayBuffer();

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const sourceRate = audioBuffer.sampleRate;
    const channels = audioBuffer.numberOfChannels;
    const length = audioBuffer.length;

    // Downmix to mono
    const mono = new Float32Array(length);

    if (channels === 1) {
      mono.set(audioBuffer.getChannelData(0));
    } else {
      for (let ch = 0; ch < channels; ch++) {
        const chData = audioBuffer.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          mono[i] += chData[i] / channels;
        }
      }
    }

    // Resample if needed
    if (sourceRate === TARGET_SAMPLE_RATE) {
      return mono;
    }

    const ratio = sourceRate / TARGET_SAMPLE_RATE;
    const targetLength = Math.floor(length / ratio);
    const resampled = new Float32Array(targetLength);

    for (let i = 0; i < targetLength; i++) {
      const srcIndex = i * ratio;
      const srcFloor = Math.floor(srcIndex);
      const srcCeil = Math.min(srcFloor + 1, length - 1);
      const frac = srcIndex - srcFloor;
      resampled[i] =
        mono[srcFloor] * (1 - frac) + mono[srcCeil] * frac;
    }

    return resampled;
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore
    }
  }
}

function normalizeChunksToWords(chunks) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return [];
  }

  // Check if chunks are word-level (each chunk = 1 word)
  const isWordLevel = chunks.every(
    (c) =>
      c &&
      typeof c.text === "string" &&
      c.text.trim().length > 0 &&
      c.text.trim().split(/\s+/).length <= 2
  );

  const words = [];

  if (isWordLevel) {
    for (const chunk of chunks) {
      const text = (chunk.text || "").trim();
      if (!text) continue;

      const ts = Array.isArray(chunk.timestamp)
        ? chunk.timestamp
        : [0, 0];

      const start = Number(ts[0]) || 0;
      const end =
        Number(ts[1]) ||
        start + Math.max(0.3, text.length * 0.1);

      words.push({ word: text, start, end });
    }
    return words;
  }

  // Fallback: chunk-level — interpolate to words
  for (const chunk of chunks) {
    const text = (chunk.text || "").trim();
    if (!text) continue;

    const chunkWords = text.split(/\s+/).filter(Boolean);
    if (chunkWords.length === 0) continue;

    const ts = Array.isArray(chunk.timestamp)
      ? chunk.timestamp
      : [0, 0];

    const chunkStart = Number(ts[0]) || 0;
    const chunkEnd = Number(ts[1]) || chunkStart + chunkWords.length * 0.4;
    const chunkDuration = Math.max(0.1, chunkEnd - chunkStart);
    const wordDuration = chunkDuration / chunkWords.length;

    chunkWords.forEach((word, i) => {
      words.push({
        word,
        start: chunkStart + i * wordDuration,
        end: chunkStart + (i + 1) * wordDuration
      });
    });
  }

  return words;
}

export async function transcribeClipBlob(blob, options = {}) {
  if (!blob) {
    throw new Error("No audio data available.");
  }

  const {
    language = "en",
    onStatus,
    onProgress
  } = options;

  const status = (msg) => {
    if (typeof onStatus === "function") onStatus(msg);
  };

  // 1. Extract audio
  const audio = await extractAudioMono16kHz(blob, status);

  if (!audio || audio.length === 0) {
    throw new Error("Clip has no audio track to transcribe.");
  }

  // 2. Load model
  const wasLoaded = modelLoaded;
  if (!wasLoaded) {
    status("📥 Loading Whisper model (first time: ~40MB)...");
  } else {
    status("📥 Loading Whisper model...");
  }

  const transcriber = await getTranscriber((data) => {
    if (
      data &&
      data.status === "progress" &&
      typeof data.progress === "number"
    ) {
      status(
        `📥 Downloading model: ${Math.round(data.progress)}%`
      );
    } else if (
      data &&
      data.status === "ready"
    ) {
      status("📥 Model ready. Preparing transcription...");
    }
  });

  // 3. Transcribe
  status("🎙️ Transcribing audio...");

  const asrOptions = {
    chunk_length_s: 30,
    stride_length_s: 5,
    task: "transcribe",
    return_timestamps: "word"
  };

  // Note: For Hinglish, we still pass "en" because whisper-tiny
  // approximation is more readable than Devanagari output.
  // For pure Hindi audio, auto-detect would be better.
  if (language && language !== "auto") {
    asrOptions.language = language;
  }

  let result;
  try {
    result = await transcriber(audio, asrOptions);
  } catch (error) {
    // Fallback to chunk-level if word-level not supported
    console.warn(
      "Word-level transcription failed, trying chunk-level:",
      error
    );

    const fallbackOptions = { ...asrOptions };
    fallbackOptions.return_timestamps = true;
    result = await transcriber(audio, fallbackOptions);
  }

  const text = (result?.text || "").trim();
  const chunks = Array.isArray(result?.chunks)
    ? result.chunks
    : [];

  let words = normalizeChunksToWords(chunks);

  // If no chunks but text exists — create a single word fallback
  if (words.length === 0 && text) {
    const duration = audio.length / TARGET_SAMPLE_RATE;
    words = [{ word: text, start: 0, end: duration }];
  }

  return {
    text,
    words,
    language: result?.language || language || "en"
  };
}

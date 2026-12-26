
import { pipeline } from
"https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

let subtitleModel = null;

export async function generateSubtitles(file, onProgress = () => {}) {
  if (!file) {
    throw new Error("Please upload a video first.");
  }

  onProgress("Loading AI subtitle model...");

  if (!subtitleModel) {
    subtitleModel = await pipeline(
      "automatic-speech-recognition",
      "onnx-community/whisper-tiny",
      {
        dtype: "q8"
      }
    );
  }

  onProgress("Reading video audio...");

  const audioContext = new AudioContext();
  let audioBuffer;

  try {
    const data = await file.arrayBuffer();
    audioBuffer = await audioContext.decodeAudioData(data);
  } finally {
    await audioContext.close();
  }

  const sampleRate = 16000;
  const duration = audioBuffer.duration;
  const outputLength = Math.floor(duration * sampleRate);

  const audio = new Float32Array(outputLength);
  const channels = [];

  for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
    channels.push(audioBuffer.getChannelData(c));
  }

  for (let i = 0; i < outputLength; i++) {
    const position = i * audioBuffer.sampleRate / sampleRate;
    const index = Math.floor(position);
    const next = Math.min(index + 1, audioBuffer.length - 1);
    const fraction = position - index;

    let value = 0;

    for (const channel of channels) {
      value += channel[index] * (1 - fraction) +
        channel[next] * fraction;
    }

    audio[i] = value / channels.length;
  }

  onProgress("AI is recognizing speech...");

  const result = await subtitleModel(audio, {
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5
  });

  const subtitles = (result.chunks || [])
    .filter(chunk => chunk.timestamp && chunk.text)
    .map((chunk, index) => ({
      id: index + 1,
      start: Number(chunk.timestamp[0] || 0),
      end: Number(
        chunk.timestamp[1] || duration
      ),
      text: chunk.text.trim()
    }));

  onProgress("Subtitle generation completed!");

  return subtitles;
}

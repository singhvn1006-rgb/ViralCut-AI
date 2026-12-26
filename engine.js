
import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Mp4OutputFormat
} from "https://esm.sh/mediabunny";

export async function cutIntoClips(file, clipDuration, onProgress, onClip) {
  if (!file || !file.size) {
    throw new Error("Video file is missing.");
  }

  if (!Number.isFinite(clipDuration) || clipDuration <= 0) {
    throw new Error("Invalid clip duration.");
  }

  const metadataInput = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS
  });

  const totalDuration = await metadataInput.computeDuration();

  if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
    throw new Error("Video duration could not be detected.");
  }

  const totalClips = Math.ceil(totalDuration / clipDuration);

  for (let index = 0; index < totalClips; index++) {
    const start = index * clipDuration;
    const end = Math.min(start + clipDuration, totalDuration);

    const input = new Input({
      source: new BlobSource(file),
      formats: ALL_FORMATS
    });

    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget()
    });

    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      trim: {
        start,
        end
      }
    });

    if (!conversion.isValid) {
      throw new Error(
        "This video cannot be processed with the available browser codecs."
      );
    }

    conversion.onProgress = (progress) => {
      if (onProgress) {
        onProgress({
          clip: index + 1,
          totalClips,
          progress
        });
      }
    };

    await conversion.execute();

    const buffer = output.target.buffer;

    if (!buffer || buffer.byteLength === 0) {
      throw new Error("Generated clip is empty.");
    }

    const blob = new Blob([buffer], {
      type: "video/mp4"
    });

    if (onClip) {
      await onClip({
        blob,
        index: index + 1,
        start,
        end
      });
    }
  }

  return totalClips;
}

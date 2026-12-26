
import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Mp4OutputFormat
} from "https://esm.sh/mediabunny";

export async function cutIntoClips(
  file,
  clipDuration,
  onProgress,
  onClip,
  options = {}
) {
  if (!file || !file.size) {
    throw new Error("Video file is missing.");
  }

  if (!Number.isFinite(clipDuration) || clipDuration <= 0) {
    throw new Error("Invalid clip duration.");
  }

  // Read original video metadata
  const metadataInput = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS
  });

  const totalDuration = await metadataInput.computeDuration();

  if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
    throw new Error("Video duration could not be detected.");
  }

  const videoTrack = await metadataInput.getPrimaryVideoTrack();

  if (!videoTrack) {
    throw new Error("No video track found.");
  }

  const originalWidth = await videoTrack.getDisplayWidth();
  const originalHeight = await videoTrack.getDisplayHeight();

  if (!originalWidth || !originalHeight) {
    throw new Error("Video resolution could not be detected.");
  }

  const longEdge = Math.max(originalWidth, originalHeight);
  const shortEdge = Math.min(originalWidth, originalHeight);

  const is4K = longEdge >= 3840 && shortEdge >= 2160;

  const resolutionInfo = {
    width: originalWidth,
    height: originalHeight,
    label: `${originalWidth}x${originalHeight}`,
    is4K,
    quality: is4K ? "4K or higher" : "Original resolution"
  };

  const totalClips = Math.ceil(totalDuration / clipDuration);

  const startIndex = Math.max(
    0,
    Math.min(totalClips, Number(options.startIndex) || 0)
  );

  for (let index = startIndex; index < totalClips; index++) {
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
      trim: { start, end },

      // Keep the original display dimensions.
      // No artificial 4K upscaling.
      video: {
        width: originalWidth,
        height: originalHeight
      }
    });

    if (!conversion.isValid) {
      throw new Error(
        "Unsupported video or audio codec."
      );
    }

    conversion.onProgress = (value) => {
      if (onProgress) {
        onProgress({
          clip: index + 1,
          totalClips,
          progress: value,
          overallProgress:
            ((index + value) / totalClips) * 100,
          resolution: resolutionInfo
        });
      }
    };

    await conversion.execute();

    const buffer = output.target.buffer;

    if (!buffer || !buffer.byteLength) {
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
        end,
        totalClips,
        resolution: resolutionInfo
      });
    }
  }

  return {
    totalClips,
    completed: true,
    resolution: resolutionInfo
  };
}

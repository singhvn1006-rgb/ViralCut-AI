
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
  onClip
) {
  if (!file || !file.size) {
    throw new Error("Original video is missing.");
  }

  if (!Array.isArray(moments) || moments.length === 0) {
    throw new Error("No AI moments selected.");
  }

  const total = moments.length;
  let completed = 0;

  for (let i = 0; i < total; i++) {
    const moment = moments[i];

    const start = Number(moment.start);
    const end = Number(moment.end);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start
    ) {
      throw new Error("Invalid time range in moment " + (i + 1));
    }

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
      trim: { start, end }
    });

    if (!conversion.isValid) {
      throw new Error(
        "Cannot export moment " + (i + 1) +
        ". Unsupported video or audio format."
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

    if (!buffer || !buffer.byteLength) {
      throw new Error("Clip " + (i + 1) + " is empty.");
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
        totalClips: total
      });
    }

    completed++;
  }

  return {
    completed: true,
    totalClips: completed
  };
}

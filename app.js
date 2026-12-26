
import { generateClips } from "./clip-engine.js";

const $ = (id) => document.getElementById(id);

let sourceFile = null;
let sourceUrl = null;
let busy = false;
let clipUrls = [];

const videoInput = $("videoFile");
const preview = $("sourcePreview");
const videoInfo = $("videoInfo");
const generateBtn = $("generateBtn");
const status = $("status");

function setStatus(message) {
  status.textContent = message;
}

function setProgress(percent, message) {
  $("progressArea").hidden = false;
  $("progressBar").value = Math.max(0, Math.min(100, percent));
  $("progressPercent").textContent =
    Math.round(percent) + "%";

  if (message) {
    $("progressText").textContent = message;
  }
}

function clearClips() {
  clipUrls.forEach((url) => URL.revokeObjectURL(url));
  clipUrls = [];

  $("clips").innerHTML = `
    <div class="empty-state">
      <span>🎬</span>
      <p>Your generated clips will appear here.</p>
    </div>
  `;
}

function showClip(blob, index) {
  const url = URL.createObjectURL(blob);
  clipUrls.push(url);

  const card = document.createElement("div");
  card.className = "clip-card";

  const heading = document.createElement("h3");
  heading.textContent = `Clip ${index}`;

  const video = document.createElement("video");
  video.src = url;
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";

  const download = document.createElement("a");
  download.href = url;
  download.download = `ViralCut-Clip-${index}.mp4`;
  download.textContent = "⬇ Download MP4";

  card.append(heading, video, download);

  if (index === 1) {
    $("clips").innerHTML = "";
  }

  $("clips").appendChild(card);
}

videoInput.addEventListener("change", (event) => {
  const file = event.currentTarget.files?.item(0);

  console.log("Selected video:", file);

  if (!file) {
    setStatus("No video selected. Please try again.");
    return;
  }

  if (!file) return;

  if (!file.type.startsWith("video/")) {
    setStatus("Please select a valid video file.");
    videoInput.value = "";
    return;
  }

  if (sourceUrl) {
    URL.revokeObjectURL(sourceUrl);
  }

  sourceFile = file;
  sourceUrl = URL.createObjectURL(file);

  preview.src = sourceUrl;
  preview.hidden = false;

  videoInfo.textContent =
    `${file.name} · ${(file.size / 1048576).toFixed(1)} MB`;

  generateBtn.disabled = false;

  $("progressArea").hidden = true;

  clearClips();

  setStatus("Video ready. Select aspect ratio and generate clips.");
});

generateBtn.addEventListener("click", async () => {
  if (!sourceFile || busy) return;

  busy = true;
  generateBtn.disabled = true;

  clearClips();
  setProgress(0, "Starting...");

  try {
    const aspectRatio = document.querySelector(
      'input[name="aspectRatio"]:checked'
    )?.value || "9:16";

    setStatus("Preparing video processing...");

    const result = await generateClips(sourceFile, {
      aspectRatio,

      onStatus(message) {
        setStatus(message);
      },

      onProgress(percent, message) {
        setProgress(percent, message);
      },

      onClip(blob, index) {
        showClip(blob, index);
      }
    });

    setProgress(100, "Completed");

    setStatus(
      `Completed! ${result.totalClips} clips are ready to download.`
    );

  } catch (error) {
    console.error("ViralCut AI error:", error);

    setStatus(
      "Could not generate clips: " +
      (error.message || String(error))
    );

  } finally {
    busy = false;
    generateBtn.disabled = !sourceFile;
  }
});

window.addEventListener("pagehide", () => {
  if (sourceUrl) {
    URL.revokeObjectURL(sourceUrl);
  }

  clipUrls.forEach((url) => URL.revokeObjectURL(url));
});

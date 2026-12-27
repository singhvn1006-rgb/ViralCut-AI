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

function viralityLevel(score) {
  if (score >= 65) return "high";
  if (score >= 40) return "medium";
  return "low";
}

function buildMetadataBlock(metadata) {
  const metaBlock = document.createElement("div");
  metaBlock.className = "clip-metadata";

  if (metadata.title) {
    const titleEl = document.createElement("p");
    titleEl.className = "clip-title";
    titleEl.textContent = metadata.title;
    metaBlock.appendChild(titleEl);
  }

  if (Array.isArray(metadata.hashtags) && metadata.hashtags.length) {
    const tagsEl = document.createElement("div");
    tagsEl.className = "clip-hashtags";

    metadata.hashtags.forEach((tag) => {
      const tagEl = document.createElement("span");
      tagEl.className = "clip-hashtag";
      tagEl.textContent = tag;
      tagsEl.appendChild(tagEl);
    });

    metaBlock.appendChild(tagsEl);
  }

  if (metadata.isExperimental) {
    const noteEl = document.createElement("p");
    noteEl.className = "clip-experimental-note";
    noteEl.textContent =
      "Virality score and metadata are experimental — not a real view prediction.";
    metaBlock.appendChild(noteEl);
  }

  return metaBlock;
}

function showClip(blob, index, metadata) {
  const url = URL.createObjectURL(blob);
  clipUrls.push(url);

  const card = document.createElement("div");
  card.className = "clip-card";

  const header = document.createElement("div");
  header.className = "clip-card-header";

  const heading = document.createElement("h3");
  heading.textContent = `Clip ${index}`;
  header.appendChild(heading);

  if (metadata && typeof metadata.viralityScore === "number") {
    const badge = document.createElement("span");
    badge.className =
      `clip-virality ${viralityLevel(metadata.viralityScore)}`;

    const emoji = metadata.viralityEmoji || "";
    badge.textContent = `${emoji} ${metadata.viralityScore}`.trim();
    badge.title =
      `Experimental score (${metadata.viralityLabel || "Low"}) — not a real view prediction`;

    header.appendChild(badge);
  }

  const video = document.createElement("video");
  video.src = url;
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";

  const download = document.createElement("a");
  download.href = url;
  download.download = `ViralCut-Clip-${index}.mp4`;
  download.textContent = "⬇ Download MP4";

  const children = [header, video];

  if (metadata) {
    children.push(buildMetadataBlock(metadata));
  }

  children.push(download);

  card.append(...children);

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

      onClip(blob, index, metadata) {
        showClip(blob, index, metadata);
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

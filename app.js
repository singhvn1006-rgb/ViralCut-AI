import { generateClips } from "./clip-engine.js";
import {
  createOverlay,
  updateOverlay,
  updateOverlayTime
} from "./caption-renderer.js";
import { transcribeClipBlob } from "./transcription-engine.js";
import {
  buildAssFile,
  downloadAssFile
} from "./subtitle-engine.js";

const $ = (id) => document.getElementById(id);

let sourceFile = null;
let sourceUrl = null;
let busy = false;
let clipUrls = [];

const captionStates = new Map();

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
  captionStates.clear();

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

function getOrCreateCaptionState(index) {
  if (!captionStates.has(index)) {
    captionStates.set(index, {
      language: "english",
      style: {
        fontSize: 24,
        color: "#ffffff",
        position: "bottom"
      },
      words: [],
      text: "",
      status: "idle"
    });
  }
  return captionStates.get(index);
}

function buildCaptionSection(state, video, overlay, blob, clipIndex) {
  const section = document.createElement("div");
  section.className = "clip-captions";

  const heading = document.createElement("h4");
  heading.className = "caption-heading";
  heading.textContent = "📝 Captions";
  section.appendChild(heading);

  const previewBox = document.createElement("div");
  previewBox.className = "caption-preview";
  previewBox.dataset.position = state.style.position;

  const previewText = document.createElement("p");
  previewText.className = "caption-preview-text";
  previewBox.appendChild(previewText);

  function updatePreview() {
    previewBox.dataset.position = state.style.position;

    if (state.text) {
      previewText.textContent = state.text;
      previewText.classList.remove("caption-preview-empty");
    } else {
      const langName =
        state.language === "hinglish" ? "Hinglish" : "English";
      previewText.textContent =
        `Your ${langName} captions will appear here.`;
      previewText.classList.add("caption-preview-empty");
    }

    previewText.style.fontSize = state.style.fontSize + "px";
    previewText.style.color = state.style.color;
  }

  // ── Language row ──
  const langRow = document.createElement("div");
  langRow.className = "caption-row";

  const langLabel = document.createElement("span");
  langLabel.className = "caption-label";
  langLabel.textContent = "Language";

  const langOptions = document.createElement("div");
  langOptions.className = "caption-language";

  const radioGroupName =
    "captionLang-" + Math.random().toString(36).slice(2, 9);

  ["english", "hinglish"].forEach((lang) => {
    const radioLabel = document.createElement("label");
    radioLabel.className = "caption-radio";

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = radioGroupName;
    radio.value = lang;
    radio.checked = state.language === lang;
    radio.addEventListener("change", () => {
      if (radio.checked && state.language !== lang) {
        state.language = lang;

        if (state.status !== "idle") {
          state.words = [];
          state.text = "";
          state.status = "idle";
          updateOverlay(overlay, state);
          statusEl.hidden = true;
          assBtn.hidden = true;
          genBtn.textContent = "✨ Generate Captions";
        }

        updatePreview();
      }
    });

    const text = document.createElement("span");
    text.textContent = lang.charAt(0).toUpperCase() + lang.slice(1);

    radioLabel.append(radio, text);
    langOptions.appendChild(radioLabel);
  });

  langRow.append(langLabel, langOptions);
  section.appendChild(langRow);

  // ── Style row ──
  const styleRow = document.createElement("div");
  styleRow.className = "caption-row";

  const styleLabel = document.createElement("span");
  styleLabel.className = "caption-label";
  styleLabel.textContent = "Style";

  const styleControls = document.createElement("div");
  styleControls.className = "caption-style";

  const sizeItem = document.createElement("label");
  sizeItem.className = "caption-style-item";
  const sizeLabel = document.createElement("span");
  sizeLabel.className = "caption-style-label";
  sizeLabel.textContent = "Size";
  const sizeInput = document.createElement("input");
  sizeInput.type = "range";
  sizeInput.min = "14";
  sizeInput.max = "48";
  sizeInput.value = String(state.style.fontSize);
  sizeInput.className = "caption-size";
  sizeInput.addEventListener("input", () => {
    state.style.fontSize = Number(sizeInput.value);
    updatePreview();
    updateOverlay(overlay, state);
  });
  sizeItem.append(sizeLabel, sizeInput);

  const colorItem = document.createElement("label");
  colorItem.className = "caption-style-item";
  const colorLabel = document.createElement("span");
  colorLabel.className = "caption-style-label";
  colorLabel.textContent = "Color";
  const colorInput = document.createElement("input");
  colorInput.type = "color";
  colorInput.value = state.style.color;
  colorInput.className = "caption-color";
  colorInput.addEventListener("input", () => {
    state.style.color = colorInput.value;
    updatePreview();
    updateOverlay(overlay, state);
  });
  colorItem.append(colorLabel, colorInput);

  const posItem = document.createElement("label");
  posItem.className = "caption-style-item";
  const posLabel = document.createElement("span");
  posLabel.className = "caption-style-label";
  posLabel.textContent = "Position";
  const posSelect = document.createElement("select");
  posSelect.className = "caption-position";
  ["top", "middle", "bottom"].forEach((pos) => {
    const opt = document.createElement("option");
    opt.value = pos;
    opt.textContent = pos.charAt(0).toUpperCase() + pos.slice(1);
    opt.selected = state.style.position === pos;
    posSelect.appendChild(opt);
  });
  posSelect.addEventListener("change", () => {
    state.style.position = posSelect.value;
    updatePreview();
    updateOverlay(overlay, state);
  });
  posItem.append(posLabel, posSelect);

  styleControls.append(sizeItem, colorItem, posItem);
  styleRow.append(styleLabel, styleControls);
  section.appendChild(styleRow);

  updatePreview();
  section.appendChild(previewBox);

  // ── Generate button ──
  const genBtn = document.createElement("button");
  genBtn.type = "button";
  genBtn.className = "caption-generate-btn";
  genBtn.textContent = "✨ Generate Captions";

  const statusEl = document.createElement("p");
  statusEl.className = "caption-status";
  statusEl.hidden = true;

  // ── ASS download button (new in 1C-final) ──
  const assBtn = document.createElement("button");
  assBtn.type = "button";
  assBtn.className = "caption-ass-btn";
  assBtn.textContent = "📄 Download .ass Subtitles";
  assBtn.hidden = true;

  assBtn.addEventListener("click", () => {
    if (state.status !== "ready" || !state.words.length) {
      return;
    }

    const dims = {
      width: video.videoWidth || 720,
      height: video.videoHeight || 1280
    };

    const assContent = buildAssFile(state, dims);

    if (!assContent) {
      statusEl.hidden = false;
      statusEl.textContent =
        "❌ Could not generate ASS file — captions not ready.";
      return;
    }

    downloadAssFile(assContent, `ViralCut-Clip-${clipIndex}.ass`);
  });

  genBtn.addEventListener("click", async () => {
    if (state.status === "generating") return;

    state.status = "generating";
    statusEl.hidden = false;
    statusEl.classList.add("loading");
    statusEl.textContent = "⏳ Starting transcription...";
    genBtn.disabled = true;
    assBtn.hidden = true;

    try {
      const langCode = "en";

      const result = await transcribeClipBlob(blob, {
        language: langCode,
        onStatus: (msg) => {
          statusEl.textContent = msg;
        },
        onProgress: (data) => {
          if (
            data &&
            data.status === "progress" &&
            typeof data.progress === "number"
          ) {
            statusEl.textContent =
              `📥 Downloading model: ${Math.round(data.progress)}%`;
          }
        }
      });

      if (!result.words || result.words.length === 0) {
        throw new Error(
          "No speech detected in this clip. Try a clip with clearer audio."
        );
      }

      state.words = result.words;
      state.text = result.text;
      state.status = "ready";

      updateOverlay(overlay, state);
      updatePreview();

      const langNote =
        state.language === "hinglish"
          ? " Note: Hinglish accuracy is limited with whisper-tiny — Hindi words may appear as English approximations."
          : "";

      statusEl.classList.remove("loading");
      statusEl.textContent =
        `✅ Transcription complete (${state.words.length} words).${langNote}`;

      genBtn.textContent = "🔄 Regenerate Captions";
      assBtn.hidden = false;
    } catch (error) {
      console.error("Transcription failed:", error);
      state.status = "error";

      statusEl.classList.remove("loading");
      statusEl.textContent =
        "❌ Transcription failed: " +
        (error.message || String(error));
    } finally {
      genBtn.disabled = false;
    }
  });

  section.appendChild(genBtn);
  section.appendChild(assBtn);
  section.appendChild(statusEl);

  return section;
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

  const videoWrapper = document.createElement("div");
  videoWrapper.className = "clip-video-wrapper";

  const video = document.createElement("video");
  video.src = url;
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";

  const overlay = createOverlay();

  videoWrapper.appendChild(video);
  videoWrapper.appendChild(overlay);

  const captionState = getOrCreateCaptionState(index);
  const captionSection = buildCaptionSection(
    captionState,
    video,
    overlay,
    blob,
    index
  );

  video.addEventListener("timeupdate", () => {
    updateOverlayTime(overlay, captionState, video.currentTime);
  });

  video.addEventListener("seeked", () => {
    updateOverlayTime(overlay, captionState, video.currentTime);
  });

  const download = document.createElement("a");
  download.href = url;
  download.download = `ViralCut-Clip-${index}.mp4`;
  download.textContent = "⬇ Download MP4";

  const children = [header, videoWrapper, captionSection];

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

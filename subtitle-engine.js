/*
 * ViralCut AI
 * ASS subtitle file generator
 *
 * Generates industry-standard ASS subtitles with word-level timing.
 * Compatible with VLC, Premiere, DaVinci Resolve, YouTube upload,
 * and most video editors.
 */

const MAX_WORDS_PER_LINE = 5;
const POSITION_ALIGNMENT = { top: 8, middle: 5, bottom: 2 };
const HIGHLIGHT_COLOR = "&H0000E1FF"; // yellow #FFE100

function formatAssTime(seconds) {
  const totalCs = Math.max(0, Math.round((Number(seconds) || 0) * 100));
  const h = Math.floor(totalCs / 360000);
  const m = Math.floor((totalCs % 360000) / 6000);
  const s = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function cssColorToAss(hex) {
  const clean = String(hex || "").replace(/^#/, "");
  const m = clean.match(/^([0-9a-fA-F]{6})$/);
  if (!m) return "&H00FFFFFF";
  const r = m[1].substring(0, 2);
  const g = m[1].substring(2, 4);
  const b = m[1].substring(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

function sanitizeText(text) {
  return String(text || "")
    .replace(/[\\{}\r\n]/g, " ")
    .trim();
}

function groupWordsIntoLines(words) {
  const lines = [];
  let current = [];
  let currentStart = 0;

  for (const word of words) {
    if (current.length === 0) {
      currentStart = word.start;
    }

    current.push(word);

    if (current.length >= MAX_WORDS_PER_LINE) {
      lines.push({
        words: current,
        start: currentStart,
        end: word.end
      });
      current = [];
    }
  }

  if (current.length) {
    lines.push({
      words: current,
      start: currentStart,
      end: current[current.length - 1].end
    });
  }

  return lines;
}

export function buildAssFile(state, videoDimensions) {
  const { words, style } = state || {};

  if (!Array.isArray(words) || !words.length) return null;

  const width = Math.max(1, Number(videoDimensions?.width) || 720);
  const height = Math.max(1, Number(videoDimensions?.height) || 1280);

  // Scale CSS font size to ASS resolution
  const fontSize = Math.max(14, Math.round(style.fontSize * 2));
  const primaryColor = cssColorToAss(style.color);
  const alignment = POSITION_ALIGNMENT[style.position] || 2;
  const marginV = 40;

  const lines = groupWordsIntoLines(words);

  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,Inter,${fontSize},${primaryColor},${HIGHLIGHT_COLOR},&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,${alignment},20,20,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"
  ];

  for (const line of lines) {
    const lineWords = line.words;

    for (let i = 0; i < lineWords.length; i++) {
      const currentWord = lineWords[i];
      const eventStart = currentWord.start;
      const eventEnd = (i < lineWords.length - 1)
        ? lineWords[i + 1].start
        : line.end;

      if (eventEnd <= eventStart) continue;

      let text = "";

      for (let j = 0; j < lineWords.length; j++) {
        const w = lineWords[j];
        const escaped = sanitizeText(w.word);

        if (j === i) {
          text += `{\\c${HIGHLIGHT_COLOR}}${escaped}{\\c${primaryColor}}`;
        } else {
          text += escaped;
        }

        if (j < lineWords.length - 1) text += " ";
      }

      ass.push(
        `Dialogue: 0,${formatAssTime(eventStart)},${formatAssTime(eventEnd)},Default,,0,0,0,,${text}`
      );
    }
  }

  return ass.join("\n");
}

export function downloadAssFile(content, filename) {
  if (!content) return;

  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename || "ViralCut-Subtitles.ass";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

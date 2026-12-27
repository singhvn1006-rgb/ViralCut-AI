/*
 * ViralCut AI
 * Template-based metadata generation
 *
 * HONESTY NOTE:
 * - "Virality score" is derived from ai-engine scene.score
 *   (visual interest: classification confidence + frame movement).
 *   It is NOT a real view prediction.
 * - Titles are template-based, not LLM-generated.
 * - Hashtags are template-based.
 */

const KEYWORD_MAP = {
  person: "people",
  man: "men",
  woman: "women",
  boy: "boys",
  girl: "girls",
  dog: "dogs",
  cat: "cats",
  car: "cars",
  bicycle: "cycling",
  guitar: "music",
  piano: "music",
  keyboard: "music"
};

function cleanLabel(label) {
  if (!label || typeof label !== "string") return null;
  const lower = label.toLowerCase().trim();
  if (lower.length < 3 || lower.length > 40) return null;
  return lower;
}

function safeHashtag(label) {
  if (!label) return null;
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 20);
  return cleaned.length >= 3 ? `#${cleaned}` : null;
}

function titleFromLabel(label) {
  if (!label) return "Check out this highlight moment!";
  const kw = KEYWORD_MAP[label] || label;
  return `This ${kw} moment is worth watching!`;
}

function viralityTier(score) {
  if (score >= 65) {
    return { label: "High", emoji: "🔥" };
  }
  if (score >= 40) {
    return { label: "Medium", emoji: "⚡" };
  }
  return { label: "Low", emoji: "📊" };
}

/**
 * Generate template-based metadata for a clip moment.
 *
 * @param {Object} moment - { start, end, score, label }
 * @returns {Object} metadata
 */
export function generateMetadata(moment) {
  const score = Number(moment?.score) || 0;
  const label = cleanLabel(moment?.label);

  const viralityScore = Math.max(
    0,
    Math.min(100, Math.round(score * 100))
  );

  const tier = viralityTier(viralityScore);

  const title = titleFromLabel(label);

  const hashtags = ["#viral", "#shorts", "#fyp", "#trending"];
  const labelTag = safeHashtag(label);
  if (labelTag && !hashtags.includes(labelTag)) {
    hashtags.push(labelTag);
  }

  return {
    viralityScore,
    viralityLabel: tier.label,
    viralityEmoji: tier.emoji,
    isExperimental: true,
    title,
    hashtags,
    sourceLabel: label || null
  };
}

// Links a flag to the moment in the video, and to the confidence of that part
// of the translation, using only what the API returned.
export const LOW_CONFIDENCE = 0.6;

/** Finds where each timed segment sits in the full translation text. */
export function placeSegments(text, segments = []) {
  let from = 0;
  return segments.map((seg) => {
    const at = seg.text ? text.indexOf(seg.text, from) : -1;
    if (at >= 0) from = at + seg.text.length;
    return { ...seg, at: at >= 0 ? [at, from] : null };
  });
}

export function annotate(items, translation) {
  const placed = placeSegments(translation.text, translation.segments ?? []);
  return items.map((item) => {
    const hits = placed.filter((s) => s.at && item.evidence.some((e) => e.start < s.at[1] && e.end > s.at[0]));
    const scores = hits.map((s) => s.confidence).filter((c) => typeof c === 'number');
    const confidence = scores.length ? Math.min(...scores) : translation.confidence ?? null;
    return {
      ...item,
      time: hits.find((s) => typeof s.start === 'number')?.start ?? null,
      confidence,
      weak: confidence !== null && confidence < LOW_CONFIDENCE,
    };
  });
}

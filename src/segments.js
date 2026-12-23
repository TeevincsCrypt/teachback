// Links a flag to the moment in the video, using the timed segments from the API.
// The API gives one confidence score for the whole video, not one per segment,
// and says it is for spotting weak results, not a probability of being right.
export const LOW_CONFIDENCE = 0.6; // our own cut-off; tune it on real clips

/** Finds where each timed segment sits in the full translation text. */
export function placeSegments(text, segments = []) {
  let from = 0;
  return segments.map((seg) => {
    const at = seg.text ? text.indexOf(seg.text, from) : -1;
    if (at >= 0) from = at + seg.text.length;
    return { ...seg, at: at >= 0 ? [at, from] : null };
  });
}

export function addTimes(items, translation) {
  const placed = placeSegments(translation.text, translation.segments);
  return items.map((item) => ({
    ...item,
    time: placed.find((s) => s.at && item.evidence.some((e) => e.start < s.at[1] && e.end > s.at[0]))?.start ?? null,
  }));
}

export const isWeak = ({ confidence }) => typeof confidence === 'number' && confidence < LOW_CONFIDENCE;

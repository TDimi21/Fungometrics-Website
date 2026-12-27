const clamp = value => Math.max(1, Math.min(100000, Math.round(Number(value) || 1)))
const leading = text => text.match(/^\s*(?:(\d+)\s*[×x]\s*)?(\d+)(?:\s*(?:–|-|\/)\s*(\d+))?(.*)$/s)
const timedOrDistance = suffix => /^\s*(?:sec(?:onds)?|min(?:utes)?|yd|yards?|ft|feet|meters?|metres?|m)\b/i.test(suffix)
export function inlineReps(exercise, band = false) {
  if (exercise.reps_min != null && exercise.reps_min !== '') return clamp(exercise.reps_min)
  const match = leading(exercise.prescription_text || '')
  return match && (band || !timedOrDistance(match[4])) ? clamp(match[2]) : 1
}
export function setInlineReps(exercise, value, band = false) {
  const reps = clamp(value), text = String(exercise.prescription_text || '').trim(), match = leading(text)
  const sets = exercise.sets_min ?? (match?.[1] ? Number(match[1]) : null)
  let detail = ''
  if (match) {
    if (timedOrDistance(match[4])) {
      // Keep movement distances and hold times; Band Work is explicitly rep-based.
      detail = band ? match[4].replace(/^\s*(?:sec(?:onds)?|min(?:utes)?)\b\s*/i, '') : `· ${match[2]}${match[4]}`
    } else {
      detail = text.includes('/') && match[3] ? 'each side' : match[4].trim().replace(/^(?:controlled\s+)?reps?\b\s*/i, '')
    }
  } else if (text && text !== 'Coach sets') detail = `· ${text}`
  return {
    ...exercise,
    ...(sets != null ? {sets_min: Number(sets)} : {}),
    reps_min: reps,
    reps_max: reps,
    ...(band ? {duration_seconds: null} : {}),
    prescription_text: `${sets ? `${sets} × ` : ''}${reps} ${/controlled reps?/i.test(text) ? 'controlled ' : ''}reps${detail ? ` ${detail}` : ''}`,
  }
}

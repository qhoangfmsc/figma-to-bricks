// Lost content at a breakpoint is a severe miss: the frame draws texts the render does not show. The build tries one data remedy by itself
// (responsive.json `whole: true`: the frame is built by itself, not paired) and keeps it only when it really brings content back.
// Everything here reads the frames of THIS build (verify.*.json): nothing from an older build.

export const missingCount = (frame) => frame?.verify?.coverage?.missing?.length ?? 0;

// Breakpoint frames (not the desktop one) that lost content and have not been tried with the remedy.
export function framesToRemedy(frames, variants) {
  const tried = new Set((variants ?? []).filter((v) => v.whole === true).map((v) => v.key));
  return frames.filter((f) => f.key !== 'desktop' && missingCount(f) > 0 && !tried.has(f.key));
}

// Keep the remedy when this frame shows more of Figma's text and no other frame shows less.
export function remedyHelped(before, after, key) {
  const was = new Map(before.map((f) => [f.key, missingCount(f)]));
  const now = new Map(after.map((f) => [f.key, missingCount(f)]));
  if (!(now.get(key) < was.get(key))) return false;
  return after.every((f) => f.key === key || now.get(f.key) <= (was.get(f.key) ?? 0));
}

// What the report says about content: every frame that still lacks text after the remedies.
export function contentLost(frames) {
  return frames.filter((f) => missingCount(f) > 0).map((f) => ({ key: f.key, missing: missingCount(f), total: f.verify.coverage.total }));
}

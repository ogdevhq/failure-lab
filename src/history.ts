import type { Snapshot } from "./model";

/** Most frames kept per session; older frames drop off first. */
export const maxFrames = 300;

/** Identifies a distinct pipeline state: every invoice's checkpoint plus the newest event. */
export function frameKey(snapshot: Snapshot) {
  const newest = snapshot.events.reduce((max, e) => Math.max(max, e.id), 0);
  return (
    snapshot.jobs.map((j) => `${j.id}:${j.stage}:${j.attempts}`).join("|") +
    `#${newest}`
  );
}

/**
 * Record a polled snapshot for rewinding. Repeated polls of an unchanged
 * pipeline, and empty pipelines, add nothing. Works for both adapters because
 * it only reads snapshots.
 */
export function appendFrame(
  frames: Snapshot[],
  snapshot: Snapshot,
  limit = maxFrames,
): Snapshot[] {
  if (!snapshot.jobs.length) return frames;
  const last = frames[frames.length - 1];
  if (last && frameKey(last) === frameKey(snapshot)) return frames;
  return [...frames, structuredClone(snapshot)].slice(-limit);
}

/** Time of a frame: its newest event, formatted as UTC hh:mm:ss. */
export function frameTime(snapshot: Snapshot) {
  const newest = snapshot.events.reduce<Snapshot["events"][number] | undefined>(
    (max, e) => (!max || e.id > max.id ? e : max),
    undefined,
  );
  return newest ? new Date(newest.created_at).toISOString().slice(11, 19) : "";
}

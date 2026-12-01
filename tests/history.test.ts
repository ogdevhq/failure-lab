import { test } from "node:test";
import assert from "node:assert/strict";
import { Simulation } from "../src/adapter";
import { appendFrame, frameTime } from "../src/history";
import type { Snapshot } from "../src/model";

test("records one frame per distinct pipeline state", async () => {
  let now = 0;
  const a = new Simulation(1800, () => now);
  let frames: Snapshot[] = [];
  frames = appendFrame(frames, await a.snapshot());
  assert.equal(frames.length, 0, "an empty pipeline is not a frame");
  await a.fault("outage");
  await a.submit(2, "rewind");
  frames = appendFrame(frames, await a.snapshot());
  // Polling an unchanged pipeline adds nothing.
  for (let i = 0; i < 3; i++) frames = appendFrame(frames, await a.snapshot());
  assert.equal(frames.length, 1);
  for (let i = 0; i < 6; i++) {
    now += 1800;
    frames = appendFrame(frames, await a.snapshot());
  }
  const stages = frames.map((f) => f.jobs[0].stage);
  assert.equal(stages[0], "queued");
  assert.equal(stages.at(-1), "dead");
  // Each retry is its own frame, so the slide into the dead-letter queue is visible.
  assert.deepEqual(
    frames
      .map((f) => f.jobs[0].attempts)
      .filter((n, i, all) => n !== all[i - 1]),
    [0, 1, 2, 3],
  );
});

test("frames are independent copies and the history is bounded", async () => {
  const a = new Simulation();
  await a.submit(1, "copy");
  const live = await a.snapshot();
  let frames = appendFrame([], live);
  live.jobs[0].stage = "dead";
  assert.notEqual(frames[0].jobs[0].stage, "dead");
  for (let i = 0; i < 10; i++) {
    await a.submit(1, `more-${i}`);
    frames = appendFrame(frames, await a.snapshot(), 4);
  }
  assert.equal(frames.length, 4);
  assert.equal(frames.at(-1)!.jobs.length, 11);
  assert.match(frameTime(frames.at(-1)!), /^\d\d:\d\d:\d\d$/);
});

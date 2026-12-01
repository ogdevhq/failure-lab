import { test } from "node:test";
import assert from "node:assert/strict";
import { Simulation } from "../src/adapter";
import { safeguardReport } from "../src/safeguards";

async function settle(a: Simulation, rounds = 6) {
  for (let i = 0; i < rounds; i++) await a.snapshot();
  return a.snapshot();
}

test("a healthy run reports no incidents", async () => {
  const a = new Simulation();
  await a.submit(3, "healthy");
  const report = safeguardReport(await settle(a));
  assert.equal(report.incidents.length, 0);
  assert.equal(report.duplicateDeliveriesPrevented, 0);
});

test("outage and replay count only the failed invoice's batchmates", async () => {
  const a = new Simulation();
  await a.submit(2, "earlier-batch");
  await settle(a);
  await a.fault("outage");
  await a.submit(4, "challenge");
  let s = await settle(a);
  const failed = s.jobs.find((j) => j.stage === "dead")!;
  let report = safeguardReport(s);
  const outage = report.incidents.find((i) => i.kind === "outage")!;
  assert.equal(outage.jobId, failed.id);
  assert.match(outage.actual, /3 bounded retries/);
  // Three batchmates delivered; the earlier batch is not part of this one.
  assert.match(outage.actual, /3 other invoices delivered/);
  assert.equal(report.retryLoopsAvoided, 1);

  await a.replay(failed.id);
  s = await settle(a);
  report = safeguardReport(s);
  const replay = report.incidents.find((i) => i.kind === "replay")!;
  assert.match(replay.naive, /re-sends 3 invoices/);
  assert.equal(replay.duplicateDeliveries, 3);
  // The outage incident survives recovery: it is read from events, not current attempts.
  assert.match(
    report.incidents.find((i) => i.kind === "outage")!.actual,
    /3 bounded retries/,
  );
});

test("duplicate, crash and poison faults each map to their safeguard", async () => {
  const a = new Simulation();
  for (const fault of ["duplicate", "crash", "poison"] as const) {
    await a.fault(fault);
    await a.submit(2, fault);
    await settle(a);
  }
  const s = await a.snapshot();
  const report = safeguardReport(s);
  const kinds = report.incidents.map((i) => i.kind).sort();
  assert.deepEqual(kinds, ["crash", "duplicate", "poison"]);
  assert.equal(report.duplicateDeliveriesPrevented, 2);
  assert.equal(report.invalidInvoicesStopped, 1);
  assert.match(
    report.incidents.find((i) => i.kind === "poison")!.naive,
    /-\$125\.00 invoice/,
  );
});

test("messages from the real services are recognized too", () => {
  const job = {
    id: "INV-1a2b3c4d",
    customer: "Synthetic",
    amount: 12500,
    stage: "delivered" as const,
    attempts: 0,
    fault: "none" as const,
    created_at: "2026-01-01T12:00:00Z",
  };
  const live = [
    "Duplicate or stale render message ignored by durable checkpoint",
    "Worker crash after PDF write; redelivery will reuse output",
    "Renderer unavailable · attempt 1/3",
  ].map((message, i) => ({
    id: i + 1,
    job_id: job.id,
    message,
    created_at: job.created_at,
  }));
  const kinds = safeguardReport({
    jobs: [job],
    events: live,
    fault: "none",
  }).incidents.map((i) => i.kind);
  assert.deepEqual(kinds, ["duplicate", "crash", "outage"]);
});

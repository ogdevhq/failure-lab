import type { Event, Job, Snapshot } from "./model";

/**
 * A counterfactual read of the event log: for each failure this run survived,
 * what a pipeline without the matching safeguard would have done instead.
 * Nothing here is executed; it is derived from the same events in both modes.
 */
export type IncidentKind =
  "duplicate" | "crash" | "outage" | "poison" | "replay";
export interface Incident {
  key: string;
  jobId: string;
  kind: IncidentKind;
  title: string;
  naive: string;
  actual: string;
  safeguard: string;
  /** Deliveries a naive pipeline would have repeated. */
  duplicateDeliveries: number;
}
export interface SafeguardReport {
  incidents: Incident[];
  duplicateDeliveriesPrevented: number;
  retryLoopsAvoided: number;
  invalidInvoicesStopped: number;
}

const money = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    amount / 100,
  );
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

// Patterns match the checkpoint messages written by both the simulation and the services.
const patterns: Record<IncidentKind, RegExp> = {
  duplicate: /duplicate event ignored|duplicate or stale/i,
  crash: /worker crash/i,
  outage: /renderer unavailable/i,
  poison: /validation failed/i,
  replay: /manual replay|amount corrected/i,
};

function incidentFor(
  kind: IncidentKind,
  job: Job,
  events: Event[],
  batchmates: Job[],
): Incident {
  const base = { key: `${job.id}:${kind}`, jobId: job.id, kind };
  switch (kind) {
    case "duplicate":
      return {
        ...base,
        title: "Duplicate message",
        naive:
          "Processes the message twice: the customer gets the invoice twice.",
        actual: "The repeated message was ignored; one delivery recorded.",
        safeguard: "Stage checkpoint",
        duplicateDeliveries: 1,
      };
    case "crash":
      return {
        ...base,
        title: "Worker crash",
        naive:
          "Redelivery after the restart generates and sends a second copy.",
        actual: "The saved PDF was reused; one delivery recorded.",
        safeguard: "Stable output + checkpoint",
        duplicateDeliveries: 1,
      };
    case "outage": {
      const attempts = events.filter((e) =>
        patterns.outage.test(e.message),
      ).length;
      const others = batchmates.filter((j) => j.stage === "delivered").length;
      return {
        ...base,
        title: "Renderer outage",
        naive: "Retries forever, holding up every invoice queued behind it.",
        actual: `Stopped after ${plural(attempts, "bounded retry", "bounded retries")} and parked it; ${plural(others, "other invoice")} delivered meanwhile.`,
        safeguard: "Bounded retries + dead-letter queue",
        duplicateDeliveries: 0,
      };
    }
    case "poison":
      return {
        ...base,
        title: "Invalid invoice",
        naive: `Retries bad data forever, or sends a ${money(-Math.abs(job.amount))} invoice to the customer.`,
        actual:
          "Rejected at validation with zero retries and parked for correction.",
        safeguard: "Validation + non-retryable errors",
        duplicateDeliveries: 0,
      };
    case "replay": {
      const healthy = batchmates.filter((j) => j.stage === "delivered").length;
      return {
        ...base,
        title: "Recovery",
        naive: healthy
          ? `Re-running the whole batch re-sends ${plural(healthy, "invoice")} that already succeeded.`
          : "Re-running the whole batch repeats work that already succeeded.",
        actual: "Recovered one invoice by its ID; nothing else was touched.",
        safeguard: "Per-invoice replay",
        duplicateDeliveries: healthy,
      };
    }
  }
}

export function safeguardReport(snapshot: Snapshot): SafeguardReport {
  const incidents: Incident[] = [];
  for (const job of snapshot.jobs) {
    const events = snapshot.events.filter((e) => e.job_id === job.id);
    // Invoices accepted in the same batch share an acceptance time in both modes.
    const batchmates = snapshot.jobs.filter(
      (j) => j.id !== job.id && j.created_at === job.created_at,
    );
    for (const kind of Object.keys(patterns) as IncidentKind[])
      if (events.some((e) => patterns[kind].test(e.message)))
        incidents.push(incidentFor(kind, job, events, batchmates));
  }
  const count = (kind: IncidentKind) =>
    incidents.filter((i) => i.kind === kind).length;
  return {
    incidents,
    duplicateDeliveriesPrevented: incidents.reduce(
      (sum, i) => sum + i.duplicateDeliveries,
      0,
    ),
    retryLoopsAvoided: count("outage") + count("poison"),
    invalidInvoicesStopped: count("poison"),
  };
}

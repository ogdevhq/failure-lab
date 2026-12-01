export type Fault = "none" | "duplicate" | "outage" | "crash" | "poison";
export const faultIds: Fault[] = [
  "none",
  "duplicate",
  "outage",
  "crash",
  "poison",
];
export type Stage = "queued" | "validated" | "rendered" | "delivered" | "dead";
export interface Job {
  id: string;
  customer: string;
  amount: number;
  stage: Stage;
  attempts: number;
  fault: Fault;
  created_at: string;
}
export interface Event {
  id: number;
  job_id: string;
  message: string;
  created_at: string;
}
export interface Snapshot {
  jobs: Job[];
  events: Event[];
  fault: Fault;
}
export interface Adapter {
  snapshot(): Promise<Snapshot>;
  submit(count: number, key: string): Promise<void>;
  fault(fault: Fault): Promise<void>;
  replay(id: string): Promise<void>;
  /** Fix a rejected (poison) invoice's data, then send the same ID through again. */
  correct(id: string): Promise<void>;
  reset(): Promise<void>;
  pdf(id: string): string;
}
export const maxAttempts = 3;
export function canReplay(stage: Stage) {
  return stage === "dead";
}
/** A poison invoice failed validation: bad data is non-retryable, so it skips retries entirely. */
export function isRejected(job: Pick<Job, "stage" | "fault">) {
  return job.stage === "dead" && job.fault === "poison";
}
export const rejectionMessage =
  "Validation failed · amount must be positive · non-retryable → dead-letter queue";
export const correctionMessage = "Amount corrected by operator · revalidated";
export const replayRefusal =
  "This invoice has invalid data. Replaying it unchanged would fail again; correct it first.";
export function nextStage(stage: Stage): Stage {
  return (
    {
      queued: "validated",
      validated: "rendered",
      rendered: "delivered",
      delivered: "delivered",
      dead: "dead",
    } as const
  )[stage];
}

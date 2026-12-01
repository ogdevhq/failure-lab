import type { Snapshot } from "./model";
import { safeguardReport } from "./safeguards";

export function SafeguardPanel({
  snapshot,
  onInspect,
}: {
  snapshot: Snapshot;
  onInspect: (id: string) => void;
}) {
  const report = safeguardReport(snapshot);
  const stats = [
    [
      "Duplicate deliveries prevented",
      report.duplicateDeliveriesPrevented,
      "Invoices a customer would have received twice",
    ],
    [
      "Retry loops avoided",
      report.retryLoopsAvoided,
      "Failures that would have retried forever",
    ],
    [
      "Invalid invoices stopped",
      report.invalidInvoicesStopped,
      "Bad data caught before PDF and delivery",
    ],
  ] as const;
  return (
    <section className="panel safeguards" aria-labelledby="safeguards-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">THE COUNTERFACTUAL</p>
          <h2 id="safeguards-title">Without these safeguards</h2>
          <p>
            What a naive pipeline would have done with the same failures. Read
            from this run's events; nothing here was executed.
          </p>
        </div>
      </div>
      <dl className="safeguard-stats">
        {stats.map(([label, value, detail]) => (
          <div key={label} className={value ? "prevented" : ""}>
            <dt>{label}</dt>
            <dd>
              <strong>{value}</strong>
              <small>{detail}</small>
            </dd>
          </div>
        ))}
      </dl>
      {report.incidents.length ? (
        <ul
          className="incidents"
          aria-label="Failures and how they were contained"
        >
          {report.incidents.map((incident) => (
            <li key={incident.key} className={"incident " + incident.kind}>
              <div className="incident-heading">
                <button
                  className="invoice-link"
                  onClick={() => onInspect(incident.jobId)}
                  aria-label={`Inspect ${incident.jobId}`}
                >
                  {incident.jobId}
                </button>
                <strong>{incident.title}</strong>
                <span className="safeguard-tag">{incident.safeguard}</span>
              </div>
              <div className="incident-compare">
                <p className="naive">
                  <span>Without safeguards</span>
                  {incident.naive}
                </p>
                <p className="actual">
                  <span>In this run</span>
                  {incident.actual}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="safeguards-empty">
          No failures yet. Run the recovery challenge or a custom experiment to
          see what each safeguard prevented.
        </p>
      )}
    </section>
  );
}

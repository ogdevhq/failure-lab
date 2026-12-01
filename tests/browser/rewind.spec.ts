import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("rewinding the pipeline shows earlier checkpoints while processing stays live", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
  await page.goto("./");
  const graph = page.getByRole("region", { name: "Execution pipeline" });
  const rewind = graph.getByRole("group", { name: "Rewind this run" });
  await expect(rewind).toHaveCount(0);

  await page.getByRole("button", { name: "Run recovery challenge" }).click();
  const node = (invoice: string, stage: string) =>
    graph.getByRole("button", { name: new RegExp(`${invoice} · ${stage}:`) });
  for (let i = 0; i < 5; i++) await page.clock.runFor(2400);
  await expect(node("INV-0001", "Generate PDF")).toContainText("Failed · 3/3");
  const status = rewind.locator(".rewind-status");
  await expect(status).toHaveAttribute("aria-live", "polite");
  await expect(status).toContainText(/Live · \d+ checkpoints recorded/);
  const recorded = Number(
    (await status.textContent())!.match(/(\d+) checkpoints/)![1],
  );
  expect(recorded).toBeGreaterThanOrEqual(5);

  // Jump to the first checkpoint: the batch was just accepted.
  await rewind.getByRole("slider", { name: "Rewind" }).fill("0");
  await expect(status).toHaveText(
    new RegExp(`Checkpoint 1 of ${recorded} · \\d\\d:\\d\\d:\\d\\d UTC`),
  );
  await expect(node("INV-0001", "Validate invoice")).toContainText(
    "In progress",
  );
  await expect(node("INV-0002", "Record delivery")).toContainText("Waiting");
  await expect(
    rewind.getByRole("button", { name: "← Step back" }),
  ).toBeDisabled();
  await expect(graph).toContainText("Rewound view");

  // Step forward through the retries.
  await rewind.getByRole("button", { name: "Step forward →" }).click();
  await expect(status).toContainText(`Checkpoint 2 of ${recorded}`);

  // Actions outside the panel stay live: replay while the view is rewound.
  await page.getByRole("button", { name: "Replay challenge invoice" }).click();
  await page.clock.runFor(2400);
  await expect(status).toContainText(`Checkpoint 2 of`);
  await expect(node("INV-0001", "Record delivery")).not.toContainText("Passed");

  await page.clock.runFor(4800);
  await rewind.getByRole("button", { name: "Back to live" }).click();
  await expect(node("INV-0001", "Record delivery")).toContainText("Passed");
  await expect(status).toContainText("Live");
  await expect(graph).not.toContainText("Rewound view");

  // Accessibility of the rewound view (axe needs running timers).
  await page.clock.resume();
  await rewind.getByRole("slider", { name: "Rewind" }).fill("0");
  await expect(graph).toContainText("Rewound view");
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Reset lab" }).click();
  await expect(rewind).toHaveCount(0);
});

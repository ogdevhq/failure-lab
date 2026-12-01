import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("a poison invoice is rejected without retries, corrected under the same ID, and explained by the counterfactual", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
  await page.goto("./");
  const safeguards = page.getByRole("region", {
    name: "Without these safeguards",
  });
  await expect(safeguards).toContainText("No failures yet");

  await page.getByRole("button", { name: /Custom experiment/ }).click();
  const poison = page.getByRole("button", { name: /Poison invoice/ });
  await poison.click();
  await expect(poison).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("spinbutton", { name: "Batch size" }).fill("3");
  await page.getByRole("button", { name: "Process batch →" }).click();

  const graph = page.getByRole("region", { name: "Execution pipeline" });
  const node = (invoice: string, stage: string) =>
    graph.getByRole("button", { name: new RegExp(`${invoice} · ${stage}:`) });
  await page.clock.runFor(2400);
  await expect(node("INV-0001", "Validate invoice")).toContainText(
    "Rejected · invalid data",
  );
  await expect(node("INV-0001", "Generate PDF")).toContainText("Blocked");
  await expect(node("INV-0001", "Record delivery")).toContainText("Blocked");
  await page.clock.runFor(4800);
  await expect(node("INV-0002", "Record delivery")).toContainText("Passed");
  await expect(node("INV-0003", "Record delivery")).toContainText("Passed");

  const row = page.getByRole("row").filter({ hasText: "INV-0001" });
  await expect(row).toContainText("-$125.00");
  await expect(row).toContainText("Rejected");
  await expect(row).toContainText("not retried");
  await expect(safeguards).toContainText("Invalid invoice");
  await expect(safeguards).toContainText("-$125.00 invoice");
  await expect(
    safeguards
      .locator(".safeguard-stats > div")
      .filter({ hasText: "Invalid invoices stopped" })
      .locator("strong"),
  ).toHaveText("1");

  await row.getByRole("button").click();
  await page.getByRole("button", { name: "Correct amount & replay" }).click();
  await page.clock.runFor(4800);
  await expect(node("INV-0001", "Record delivery")).toContainText("Passed");
  await expect(row).toContainText("$125.00");
  await expect(row).not.toContainText("-$125.00");
  await expect(safeguards).toContainText("Per-invoice replay");
  await expect(safeguards).toContainText("re-sends 2 invoices");

  await page.clock.resume();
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
});

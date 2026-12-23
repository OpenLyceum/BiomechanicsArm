/**
 * Fuzzes the sim with the simulated sensors offered (`?demo`), so that
 * connecting, recording, the table and the graph are exercised. The
 * template-owned fuzz.spec.ts runs without them.
 *
 * Run by `npm run test:fuzz`; FUZZ_DURATION and FUZZ_SEED apply here too.
 */

import { expect, test } from "@playwright/test";

const DURATION_MS = Number.parseInt(process.env["FUZZ_DURATION"] || "30", 10) * 1000;
const SEED = process.env["FUZZ_SEED"] || "20261110";

for (const mode of ["fuzz", "fuzzBoard"]) {
  test(`demo sensors survive ?${mode}`, async ({ page }) => {
    test.setTimeout(DURATION_MS + 120_000);
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" || message.text().includes("Assertion failed")) {
        problems.push(message.text());
      }
    });
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(`/?demo&${mode}&ea&randomSeed=${SEED}`);
    await page.waitForSelector("#sim", { timeout: 30_000 });
    // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: the fuzzer runs for a fixed duration by design.
    await page.waitForTimeout(DURATION_MS);
    expect(problems, `seed ${SEED}`).toEqual([]);
  });
}

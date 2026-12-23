/**
 * The Lab screen through its accessible DOM, with the simulated sensors:
 * keyboard focus, announcements, and the recorded data as a screen reader
 * finds it.
 *
 * Usage: npx playwright test tests/browser/lab-screen.spec.ts
 */

import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";

const button = (page: Page, name: string | RegExp): Locator => page.getByRole("button", { name });

/** Opens the sim and starts collecting everything written to its live regions. */
async function open(page: Page, query = "demo"): Promise<() => Promise<string>> {
  await page.goto(`/?${query}&ea`);
  await expect(button(page, "Record point")).toBeAttached({ timeout: 30_000 });
  await page.evaluate(() => {
    const spoken: string[] = [];
    (window as unknown as { spoken: string[] }).spoken = spoken;
    for (const region of document.querySelectorAll("[aria-live]")) {
      new MutationObserver(() => {
        if (region.textContent) {
          spoken.push(region.textContent);
        }
      }).observe(region, { childList: true, characterData: true, subtree: true });
    }
  });
  return () => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.join("\n"));
}

async function press(target: Locator): Promise<void> {
  await target.focus();
  await target.press("Enter");
}

async function connectAndZero(page: Page): Promise<void> {
  await press(button(page, "Connect simulated force sensor"));
  await press(button(page, "Connect simulated rotary motion sensor"));
  await expect(page.getByText("Rotary motion sensor: Rotary Motion (demo) · Zero needed")).toBeAttached();
  await press(button(page, "Zero both sensors"));
  await expect(page.getByText("Rotary motion sensor: Rotary Motion (demo)", { exact: true })).toBeAttached();
}

test("focus follows the connection buttons, and the outcome is announced", async ({ page }) => {
  const spoken = await open(page);
  await press(button(page, "Connect simulated force sensor"));
  await expect(button(page, "Disconnect force sensor")).toBeFocused();
  await expect.poll(spoken).toContain("Force sensor: connected. Zero needed.");
  // Zero is enabled by the first reading, not by the connection.
  await expect(page.getByText("Force sensor: Force Accel (demo) · Zero needed")).toBeAttached();
  await press(button(page, "Zero force sensor"));
  await expect.poll(spoken).toContain("Force sensor: zeroed.");
  await press(button(page, "Disconnect force sensor"));
  await expect(button(page, "Connect simulated force sensor")).toBeFocused();
  await expect.poll(spoken).toContain("Force sensor: Not connected");
});

test("a failed connection is announced and stays readable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: { requestDevice: () => Promise.reject(new Error("Connection attempt failed.")) },
    });
  });
  const spoken = await open(page);
  await press(button(page, "Connect force sensor by Bluetooth"));
  await expect.poll(spoken).toContain("Force sensor: Connection attempt failed.");
  await expect(page.locator("p", { hasText: "Force sensor: Connection attempt failed." }).first()).toBeAttached();
  await expect(button(page, "Connect force sensor by Bluetooth")).toBeFocused();
});

test("the hardware note is in the accessible DOM where there is no hardware support", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "usb", { configurable: true, value: undefined });
  });
  await open(page);
  await expect(page.locator("p", { hasText: "Real sensors need Chrome or Edge" })).toBeAttached();
});

test("recorded points can be read back, and deleting them keeps the focus", async ({ page }) => {
  await open(page);
  await connectAndZero(page);
  const slider = page.getByRole("slider", { name: "Demo arm angle" });
  await slider.focus();
  for (let i = 0; i < 9; i++) {
    await slider.press("PageUp");
  }
  await expect(page.getByText("Rotary motion sensor: 135.0°")).toBeAttached();
  await press(button(page, "Record point"));
  await press(button(page, "Record point"));

  await expect(page.locator("p", { hasText: /^Point 2: 135\.0 degrees, 1\.\d\d newtons\.$/ })).toBeAttached();
  await expect(page.getByText(/Graph of tension against angle\. Points: 2\. Angles from 135\.0/)).toBeAttached();

  await press(button(page, /^Delete point 2: 135\.0 degrees/));
  await expect(button(page, /^Delete point 1:/)).toBeFocused();
  await press(button(page, /^Delete point 1:/));
  await expect(button(page, "Record point")).toBeFocused();
  await expect(page.getByText("No points recorded.")).toBeAttached();
});

test("a reconnected angle sensor must be zeroed before recording; the force zero is kept", async ({ page }) => {
  await open(page);
  await connectAndZero(page);
  await press(button(page, "Disconnect rotary motion sensor"));
  await press(button(page, "Connect simulated rotary motion sensor"));
  await expect(page.getByText("Rotary motion sensor: Rotary Motion (demo) · Zero needed")).toBeAttached();
  await expect(button(page, "Record point")).toHaveAttribute("aria-disabled", "true");
  await press(button(page, "Disconnect force sensor"));
  await press(button(page, "Connect simulated force sensor"));
  await expect(page.getByText("Force sensor: Force Accel (demo)", { exact: true })).toBeAttached();
  await press(button(page, "Zero angle"));
  await expect(button(page, "Record point")).not.toHaveAttribute("aria-disabled", "true");
});

test("the downloaded CSV starts with a UTF-8 byte-order mark and honours the decimal comma", async ({ page }) => {
  await open(page, "demo&decimalCommaCsv");
  await connectAndZero(page);
  await press(button(page, "Record point"));
  const downloading = page.waitForEvent("download");
  await press(button(page, "Download CSV"));
  const bytes = await readFile(await (await downloading).path());
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(bytes.toString("utf8")).toMatch(/"#";"Angle \(°\)";"Tension \(N\)"\r\n1;-?0,00;/);
});

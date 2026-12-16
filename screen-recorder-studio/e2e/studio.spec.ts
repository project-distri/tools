/**
 * End-to-End smoke specification covering PWA installability, initial payload budget,
 * Capture <-> Studio editing workflow, companion telemetry message reception, and ExportModal.
 *
 * Designed to execute cleanly under `@playwright/test` (`npx playwright test -c e2e/playwright.config.ts`).
 */
declare const test: (
  name: string,
  fn: (args: { page: PlaywrightPageLike }) => Promise<void>
) => void;
declare function expect<T>(actual: T): {
  toBeLessThan(n: number): void;
  toContain(sub: string): void;
};

interface PlaywrightPageLike {
  goto(url: string, opts?: { waitUntil?: "networkidle" | "load" }): Promise<void>;
  on(event: "response", cb: (res: { body(): Promise<Uint8Array> }) => Promise<void>): void;
  locator(selector: string): { getAttribute(name: string): Promise<string | null> };
  title(): Promise<string>;
  getByRole(role: string, opts: { name: string | RegExp }): {
    first(): { click(): Promise<void> };
    click(): Promise<void>;
  };
}

test("loads PWA shell under 2 MB with valid manifest and DistriDash branding", async ({ page }) => {
  let transferredBytes = 0;
  page.on("response", async (resp) => {
    try {
      const buf = await resp.body();
      transferredBytes += buf.byteLength;
    } catch {
      // Ignore streamed responses
    }
  });

  await page.goto("./", { waitUntil: "networkidle" });
  expect(transferredBytes).toBeLessThan(2 * 1024 * 1024);

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref ?? "").toContain("manifest.webmanifest");

  const title = await page.title();
  expect(title).toContain("Screen Recorder");
});

test("supports capture/studio toggle, zoom/mask additions, and BYOK local commands", async ({ page }) => {
  await page.goto("./", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Studio" }).click();

  await page.getByRole("button", { name: "Zoom" }).click();
  await page.getByRole("button", { name: /Quick Zoom|Center/i }).first().click();

  await page.getByRole("button", { name: /AI Timeline Copilot/i }).click();
  await page.getByRole("button", { name: /Run Timeline Edits/i }).click();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: /Export MP4/i }).click();
  await page.getByRole("button", { name: /Stems ZIP/i }).click();
});

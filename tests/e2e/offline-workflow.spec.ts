import { expect, test } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./global-setup";

/**
 * Offline-First End-to-End Flow (Phases 1-3):
 * Requires a production build (`next build && next start`) so ServiceWorkerRegister
 * registers `/sw.js`, and a target workspace with `enableOfflineMode = true`.
 */
test.describe("offline collections & PIN unlock flow", () => {
  test.skip(
    !process.env.PLAYWRIGHT_OFFLINE_E2E,
    "Set PLAYWRIGHT_OFFLINE_E2E=1 against a production build with enableOfflineMode enabled to execute SW offline routing.",
  );

  test("login online -> set PIN -> warm cache -> go offline -> reopen /collections behind PIN -> record payment -> go online -> auto-sync -> SYNCED", async ({
    context,
    page,
  }) => {
    // 1. Login online
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(E2E_EMAIL);
    await page.locator("#password").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: /^(sign in|login)$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });

    // 2. Dismiss or configure 4-digit PIN
    const pinInput = page.locator("#offline-pin-input");
    if (await pinInput.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await pinInput.fill("4829");
      await page.locator("#offline-pin-confirm").fill("4829");
      await page.getByRole("button", { name: /save offline pin/i }).click();
      await expect(pinInput).toBeHidden({ timeout: 10_000 });
    }

    // 3. Warm offline route caches from /settings/sync
    await page.goto("/settings/sync");
    const prepareBtn = page.getByRole("button", { name: /prepare for offline/i });
    if (await prepareBtn.isVisible().catch(() => false)) {
      await prepareBtn.click();
      await expect(page.getByText(/offline cache prepared/i)).toBeVisible({ timeout: 30_000 });
    }

    // 4. Go offline and reload /collections -> must render behind PIN unlock gate
    await context.setOffline(true);
    await page.goto("/collections");

    await expect(page.getByRole("dialog", { name: /unlock offline workspace/i })).toBeVisible({
      timeout: 15_000,
    });
    for (const digit of ["4", "8", "2", "9"]) {
      await page.getByRole("button", { name: digit, exact: true }).click();
    }
    await expect(page.getByRole("dialog", { name: /unlock offline workspace/i })).toBeHidden({
      timeout: 15_000,
    });

    // 5. Record provisional payment while offline
    const collectBtn = page.getByRole("button", { name: /^collect/i }).first();
    await collectBtn.click();
    await page.locator("#collect-amount").fill("500");
    await page.getByRole("button", { name: /confirm/i }).click();
    await expect(page.getByText(/saved offline/i)).toBeVisible({ timeout: 15_000 });

    // 6. Come back online -> verify automatic sync marks entry SYNCED on /settings/sync
    await context.setOffline(false);
    await page.goto("/settings/sync");
    await page.getByRole("tab", { name: /synced/i }).click();
    await expect(page.getByText(/500\.00/)).toBeVisible({ timeout: 20_000 });
  });
});

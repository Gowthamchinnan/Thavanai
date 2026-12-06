import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_EMAIL, E2E_PASSWORD } from "./global-setup";

const screenshotDir = process.env.E2E_SCREENSHOT_DIR || "";

async function snap(page: Page, name: string) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`), fullPage: false });
}

test.describe("single-admin loan workflow", () => {
  test("redirects anonymous visitors to the login page", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: /sign in|administrator/i })).toBeVisible();
    await snap(page, "01-login-landing");
  });

  test("signs in, creates customer and loan, tests Pay modal, partial/full/correction/reversal, Entry Management, and mobile layout", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(E2E_EMAIL);
    await page.locator("#password").fill(E2E_PASSWORD);
    await page.getByRole("button", { name: /^(sign in|login)$/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
    await expect(page.getByText("Motha Customers")).toBeVisible({ timeout: 30_000 });
    await snap(page, "02-dashboard-desktop");

    // Verify major pages load cleanly
    for (const route of ["/customers", "/loans", "/collections/today", "/collections/overdue", "/reports", "/settings"]) {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(route.replace(/\//g, "\\/")));
    }

    // Create customer
    await page.goto("/customers/new");
    await page.getByLabel("Full name").fill("Playwright Customer");
    await page.getByLabel("Mobile number").fill("9876543210");
    await page.getByRole("button", { name: "Create customer" }).click();
    await expect(page).toHaveURL(/\/customers\/[a-z0-9]{20,}$/);
    await expect(page.getByRole("heading", { name: "Playwright Customer" })).toBeVisible();
    const customerUrl = page.url();

    // Create Thavanai loan (3 x 1000 = 3000)
    await page.goto("/loans/new");
    await page.locator("#customerId").selectOption({ index: 1 });
    await page.locator("#nominalAmount").fill("3000.00");
    await page.locator("#deductionAmount").fill("400.00");
    await expect(page.locator("#totalRepayment")).toHaveValue("3000.00");
    await expect(page.locator("#totalRepayment")).toHaveAttribute("readonly", "");
    await page.locator("#installmentAmount").fill("1000.00");
    await page.getByRole("button", { name: "Create Thavanai loan" }).click();
    await expect(page).toHaveURL(/\/loans\/[a-z0-9]{20,}$/, { timeout: 30_000 });
    const loanUrl = page.url();

    // Verify simplified Loan Details (Customer Name primary, Loan No secondary)
    await expect(page.getByRole("heading", { name: "Playwright Customer" })).toBeVisible();
    await expect(page.getByText(/Loan No:/)).toBeVisible();
    await expect(page.getByText("Total repayment amount", { exact: true })).toBeVisible();
    await snap(page, "03-loan-details-simplified");

    // Click Pay -> direct modal with dynamic placeholder "1000" and empty value
    await page.getByRole("button", { name: "Pay" }).click();
    await expect(page.locator("#amount")).toHaveAttribute("placeholder", "1000");
    await expect(page.locator("#amount")).toHaveValue("");
    await snap(page, "04-payment-modal-placeholder");

    // Record partial payment of 500.00 -> dialog closes automatically
    await page.locator("#amount").fill("500.00");
    await page.getByRole("button", { name: /record payment/i }).click();
    await expect(page.getByText(/Payment recorded/i).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });

    // Navigate from Customer Detail -> Pay button (?pay=1) directly opens modal with remaining placeholder "500"
    await page.goto(customerUrl);
    await page.getByRole("link", { name: "Pay", exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`${loanUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\?pay=1`));
    await expect(page.locator("#amount")).toHaveAttribute("placeholder", "500");
    await page.getByRole("button", { name: /back to loan details/i }).click();

    // Test Entry Management -> Edit Payment (500 -> 1000)
    await page.goto("/settings/entries?tab=payments");
    await expect(page.getByText("Playwright Customer").filter({ visible: true }).first()).toBeVisible();
    await snap(page, "05-entry-management");
    await page.getByRole("button", { name: /(edit|correct) payment/i }).first().click();
    await page.locator("#correct-pay-amount").fill("1000.00");
    await page.locator("#correct-pay-reason").fill("Entered 500 instead of 1000");
    await page.getByRole("button", { name: /review correction/i }).click();
    await page.getByRole("button", { name: /confirm & issue corrected receipt/i }).click();
    await expect(page.getByText(/Payment corrected/i).first()).toBeVisible({ timeout: 30_000 });

    // Verify receipt page & void reversal
    await page.goto("/payments");
    await expect(page.getByText("Playwright Customer").filter({ visible: true }).first()).toBeVisible();
    await page.getByRole("link", { name: "Receipt", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Playwright Customer" })).toBeVisible();

    // Record remaining 2000.00 to complete loan, verify loan status Completed
    await page.goto(`${loanUrl}?pay=1`);
    await page.locator("#amount").fill("2000.00");
    await page.getByRole("button", { name: /record payment/i }).click();
    await expect(page.getByText(/fully repaid/i).first()).toBeVisible({ timeout: 30_000 });

    // Entry Management page verification
    await page.goto("/settings/entries");
    await expect(page.getByRole("heading", { name: /Entry Management/i })).toBeVisible();
    await snap(page, "06-settings-entries");

    // Receipt PDF endpoint + Void payment reversal + loan reopen check
    await page.goto("/payments");
    const firstReceiptLink = page.locator('a[href^="/payments/"]').first();
    const receiptHref = await firstReceiptLink.getAttribute("href");
    expect(receiptHref).toBeTruthy();
    await firstReceiptLink.click();
    await page.waitForURL(/\/payments\/.+/);

    const pdfRes = await page.request.get(`/api${receiptHref}/receipt`);
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()["content-type"]).toContain("application/pdf");

    await page.getByRole("button", { name: /^Void$/i }).click();
    await page.locator("#void-reason").fill("E2E reversal verification test");
    await page.getByRole("button", { name: /Void payment/i }).click();
    await expect(page.getByText(/This receipt was voided and is excluded from all totals/i)).toBeVisible({ timeout: 45_000 });
    await snap(page, "07-payment-voided");

    // Back to loan: verify loan reopened to Active after voiding final payment
    await page.getByRole("link", { name: /Back to loan/i }).click();
    await page.waitForURL(/\/loans\/.+/);
    await expect(page.getByText("Active", { exact: true }).first()).toBeVisible();

    // Mobile responsive check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await expect(page.getByText("Motha Customers")).toBeVisible({ timeout: 30_000 });
    const dashOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(dashOverflow).toBeLessThanOrEqual(2);
    await snap(page, "08-dashboard-mobile");

    await page.goto("/loans");
    const loansOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(loansOverflow).toBeLessThanOrEqual(2);
    await snap(page, "09-loans-mobile");

    // Try Demo & Production/E2E separation verification
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.context().clearCookies();
    await page.goto("/login");
    await snap(page, "10-login-page");
    await page.getByRole("button", { name: /Try Demo/i }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 60000 });
    await expect(page.getByText("DEMO MODE")).toBeVisible({ timeout: 30000 });
    await snap(page, "11-demo-mode");
    await page.getByRole("button", { name: /Exit Demo/i }).click();
    await page.waitForURL(/\/login/, { timeout: 30000 });
  });
});

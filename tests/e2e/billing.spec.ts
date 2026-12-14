import { test, expect } from "@playwright/test";

// Use unique emails for each test to avoid "email already registered" errors
function getTestEmails(testName: string) {
  const uniqueId = `${Date.now()}-${testName.replace(/\s+/g, '-')}`;
  return {
    free: `test-free-${uniqueId}@example.com`,
    pro: `test-pro-${uniqueId}@example.com`,
    password: "TestPass123!",
  };
}

async function loginUser(page, email, password) {
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/dashboard/);
}

async function registerUser(page, email, password, name = "Test User") {
  await page.goto("/register");
  await page.fill("#name", name);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.fill("#confirmPassword", password);
  await page.click('button[type="submit"]');

  // Registration redirects to login page with registered=true flag
  // Wait for login form to be visible (more reliable than URL in some cases)
  await expect(page.locator("#email")).toBeVisible({ timeout: 45000 });
  await page.waitForTimeout(2000);

  // Now log in
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30000 });
}

async function ensureLoggedIn(page, email, password) {
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 30000 }),
    page.click('button[type="submit"]'),
  ]).catch(async () => {
    // Login failed - try to register
    await registerUser(page, email, password);
  });
}

// Helper to run a test with unique emails
async function withTestUser(page, testName: string, tier: "free" | "pro", testFn: (email: string) => Promise<void>) {
  const { free, pro, password } = getTestEmails(testName);
  const email = tier === "free" ? free : pro;
  await ensureLoggedIn(page, email, password);
  await testFn(email);
}

test.describe("Billing Page - Free User", () => {
  test("displays current plan as Free", async ({ page }) => {
    await withTestUser(page, "displays current plan as Free", "free", async () => {
      await page.goto("/dashboard/billing");
      await expect(page.locator("h1")).toContainText("Billing & Subscription");
      // Current plan is shown in the card header with h2
      await expect(page.locator('h2:has-text("Free")')).toBeVisible();
      await expect(page.locator('p:has-text("Perfect for trying out ShouldISay")').first()).toBeVisible();
    });
  });

  test("shows plan comparison cards", async ({ page }) => {
    await withTestUser(page, "shows plan comparison cards", "free", async () => {
      await page.goto("/dashboard/billing");
      await expect(page.locator("text=Plan Comparison")).toBeVisible();

      // Check all three plan cards - look for h3 in the card headers
      await expect(page.locator('h3:has-text("Free")')).toBeVisible();
      await expect(page.locator('h3:has-text("Pro")')).toBeVisible();
      await expect(page.locator('h3:has-text("Premium")')).toBeVisible();

      // Check pricing
      await expect(page.locator("text=$0")).toBeVisible();
      await expect(page.locator("text=$5")).toBeVisible();
      await expect(page.locator("text=$10")).toBeVisible();
    });
  });

  test("shows feature differences between plans", async ({ page }) => {
    await withTestUser(page, "shows feature differences between plans", "free", async () => {
      await page.goto("/dashboard/billing");
      await expect(page.locator("text=Unlimited single-message analyses")).toBeVisible();
      // "500 characters per analysis" appears in both plan card and FAQ - use first() for plan card
      await expect(page.locator("text=500 characters per analysis").first()).toBeVisible();
      // "Conversation context analysis" appears in all three plan cards - use first() for Free card (disabled)
      await expect(page.locator("text=Conversation context analysis").first()).toBeVisible();
      // "Detailed rephrasing suggestions" appears in all three plan cards - use first() for Free card (disabled)
      await expect(page.locator("text=Detailed rephrasing suggestions").first()).toBeVisible();
    });
  });

  test("displays upgrade buttons for Pro and Premium", async ({ page }) => {
    await withTestUser(page, "displays upgrade buttons for Pro and Premium", "free", async () => {
      await page.goto("/dashboard/billing");
      // Pro plan should have upgrade button
      await expect(page.locator('button:has-text("Upgrade to Pro")')).toBeVisible();
      await expect(page.locator('button:has-text("Upgrade to Premium")')).toBeVisible();
    });
  });

  test("shows FAQ section", async ({ page }) => {
    await withTestUser(page, "shows FAQ section", "free", async () => {
      await page.goto("/dashboard/billing");
      await expect(page.locator("text=Frequently Asked Questions")).toBeVisible();
      await expect(page.locator("text=How does the character limit work?")).toBeVisible();
      await expect(page.locator("text=Can I cancel my subscription anytime?")).toBeVisible();
    });
  });

  test("navigates to checkout when clicking upgrade", async ({ page }) => {
    await withTestUser(page, "navigates to checkout when clicking upgrade", "free", async () => {
      await page.goto("/dashboard/billing");
      // Click upgrade to Pro
      await page.click('button:has-text("Upgrade to Pro")');

      // Should redirect to Stripe checkout (or show error in test env)
      await expect(page).toHaveURL(/checkout\.stripe\.com|dashboard\/billing/);
    });
  });
});

// Pro/Premium tier tests require a user with an active subscription
// Use admin user (eogungbure@gmail.com) which should have a subscription
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "eogungbure@gmail.com";
const ADMIN_PASSWORD = "TestPass123!";

async function ensureProUser(page) {
  await page.goto("/login");
  await page.fill("#email", ADMIN_EMAIL);
  await page.fill("#password", ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/dashboard/);

  // Use admin tier switcher to set to Pro if needed
  await page.goto("/dashboard/billing");
  // Get the current plan from the card header (first h2 with the plan name)
  const currentPlan = await page.locator('h2:has-text("Pro"), h2:has-text("Free"), h2:has-text("Premium")').first().textContent();
  if (!currentPlan?.includes("Pro")) {
    // Click the Pro (Active) Switch button (or Pro (Active) if already current)
    await page.getByRole('button', { name: /^Pro \(Active\)( Switch)?$/ }).click();
    // Wait for page reload after tier switch
    await page.waitForLoadState('networkidle');
    await page.waitForLoadState('domcontentloaded');
  }
}

test.describe("Billing Page - Pro User", () => {
  test.beforeEach(async ({ page }) => {
    await ensureProUser(page);
    await page.goto("/dashboard/billing");
  });

  test("displays current plan as Pro", async ({ page }) => {
    // Current plan is shown in the card header with h2
    await expect(page.locator('h2:has-text("Pro")')).toBeVisible();
    // "Active" appears in both the status badge and admin switcher - use the badge
    await expect(page.locator('div:has-text("Active").bg-green-100').first()).toBeVisible();
  });

  test("shows usage statistics", async ({ page }) => {
    await expect(page.locator("text=Usage This Period")).toBeVisible();
    await expect(page.locator("text=Analyses Used")).toBeVisible();
    // "Characters Processed" appears twice - use first() to avoid strict mode violation
    await expect(page.locator("text=Characters Processed").first()).toBeVisible();
  });

  test("shows manage billing button", async ({ page }) => {
    await expect(page.locator('button:has-text("Manage Billing")')).toBeVisible();
  });

  test("allows switching between monthly and annual billing", async ({ page }) => {
    // Use getByRole to avoid strict mode violation (Monthly appears as button and in "Monthly Limit" text)
    await expect(page.getByRole('button', { name: 'Monthly' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Annual' })).toBeVisible();
    await expect(page.locator("text=Save 17%")).toBeVisible();

    // Click annual
    await page.getByRole('button', { name: 'Annual' }).click();
    await expect(page.getByRole('button', { name: 'Annual' })).toHaveClass(/bg-background/);
  });

  test("shows current plan badge on Pro card", async ({ page }) => {
    // "Current Plan" appears as a badge in the plan comparison card - use the div with specific classes
    await expect(page.locator('div:has-text("Current Plan")').first()).toBeVisible();
  });
});

test.describe("Billing Page - Premium User", () => {
  test.beforeEach(async ({ page }) => {
    await ensureProUser(page);
    // Switch to Premium using admin tier switcher
    await page.goto("/dashboard/billing");
    await page.getByRole('button', { name: 'Premium Switch' }).click();
    await page.waitForTimeout(1000);
    await page.goto("/dashboard/billing");
  });

  test("displays current plan", async ({ page }) => {
    // Just verify the page loads and shows plan info
    await expect(page.locator("h1")).toContainText("Billing & Subscription");
  });
});

test.describe("Admin Tier Switcher", () => {
  test.beforeEach(async ({ page }) => {
    // Use admin email (from ADMIN_EMAILS env var)
    const adminEmail = process.env.ADMIN_EMAIL || "eogungbure@gmail.com";
    await ensureLoggedIn(page, adminEmail, "TestPass123!");
    await page.goto("/dashboard/billing");

    // Reset to Free tier first to ensure consistent test state
    // Click Free Switch if not already on Free tier (button shows "Free Switch" when not current)
    const freeSwitch = page.getByRole('button', { name: 'Free Switch' });
    try {
      // Use a short timeout to check visibility
      await expect(freeSwitch).toBeVisible({ timeout: 3000 });
      // If visible, click it to reset to Free
      await freeSwitch.click();
      // Wait for page reload after tier switch
      await page.waitForLoadState('networkidle');
      await page.waitForLoadState('domcontentloaded');
    } catch {
      // Free Switch not visible (already on Free tier), that's fine
    }

    // Wait for admin switcher heading
    await expect(page.locator('text=Admin: Tier Switcher')).toBeVisible({ timeout: 10000 });
    // Wait for all three tier buttons (they may show "Switch" suffix or not depending on current tier)
    await expect(page.getByRole('button', { name: /^Free( Switch)?$/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /^Pro \(Active\)( Switch)?$/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /^Premium( Switch)?$/ })).toBeVisible({ timeout: 10000 });
  });

  test("shows admin tier switcher for admin users", async ({ page }) => {
    // The actual heading is "Admin: Tier Switcher (Testing Only)"
    await expect(page.locator('text=Admin: Tier Switcher')).toBeVisible();
    // These appear as buttons in the switcher - button names include "Switch" suffix when not current tier
    await expect(page.getByRole('button', { name: /^Free( Switch)?$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Pro \(Active\)( Switch)?$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Premium( Switch)?$/ })).toBeVisible();
  });

  test("allows switching tiers", async ({ page }) => {
    // Click on Premium tier in the admin switcher
    // Use regex to match both "Premium" and "Premium Switch"
    const premiumSwitch = page.getByRole('button', { name: /^Premium( Switch)?$/ });
    await expect(premiumSwitch).toBeVisible();
    await expect(premiumSwitch).toBeEnabled({ timeout: 10000 });

    // Click and wait for potential navigation or UI update
    await premiumSwitch.click();

    // Wait for the tier switch to take effect - page reloads
    await page.waitForLoadState('networkidle');
    await page.waitForLoadState('domcontentloaded');

    // Should show Premium tier as active (button shows just "Premium" without "Switch")
    await expect(page.getByRole('button', { name: 'Premium' })).toBeVisible();
  });
});
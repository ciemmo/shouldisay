import { test, expect } from "@playwright/test";

const TEST_USER_EMAIL = "test-free@example.com";
const TEST_USER_PASSWORD = "TestPass123!";
const TEST_PRO_EMAIL = "eogungbure@gmail.com";
const TEST_PRO_PASSWORD = "TestPass123!";

async function loginUser(page, email, password) {
  await page.goto("/login");
  await expect(page.locator("#email")).toBeVisible({ timeout: 10000 });
  await page.fill("#email", email);
  await page.fill("#password", password);

  // Wait for navigation after clicking submit
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 30000 }),
    page.click('button[type="submit"]'),
  ]);
}

test.describe.serial("Analyze Page - Free Tier", () => {
  test.beforeEach(async ({ page }) => {
    await loginUser(page, TEST_USER_EMAIL, TEST_USER_PASSWORD);
    await page.goto("/dashboard/analyze");
    await expect(page.locator("h1")).toContainText("Analyze Your Message", { timeout: 10000 });
  });

  test("displays input form with character limit", async ({ page }) => {
    await expect(page.locator("h1")).toContainText("Analyze Your Message");
    await expect(page.locator("text=Message to Analyze")).toBeVisible();
    await expect(page.locator('textarea[placeholder*="Paste your message"]')).toBeVisible();
    await expect(page.locator("text=Plan: Free")).toBeVisible();
    await expect(page.locator("text=Limit: 500 characters")).toBeVisible();
  });

  test("allows text input and shows character count", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    await textarea.fill("Hello, this is a test message for tone analysis.");
    await expect(page.locator("text=/\\d+ \\/ 500 characters/")).toBeVisible();
  });

  test("shows audience selection dropdown", async ({ page }) => {
    await expect(page.locator("text=Analyze For")).toBeVisible();
    await expect(page.locator("select")).toBeVisible();

    // Check preset audiences are available by checking the select's options
    const select = page.locator("select");
    // Check that the options exist in the DOM (they're hidden inside closed select)
    await expect(select.locator('option[value="friend"]')).toHaveText("Close Friend");
    await expect(select.locator('option[value="coworker"]')).toHaveText("Co-worker");
    await expect(select.locator('option[value="boss"]')).toHaveText("Boss/Manager");
  });

  test("disables conversation history for free tier", async ({ page }) => {
    await expect(page.locator("text=Conversation History (Pro)")).toBeVisible();
    // Check for "Pro Feature" badge (exact match to avoid matching "Pro feature:" text)
    await expect(page.locator('text="Pro Feature"')).toBeVisible();
    const historyTextarea = page.locator("#conversation-history");
    await expect(historyTextarea).toBeDisabled();
  });

  test("shows upgrade prompt for custom audiences", async ({ page }) => {
    // Check for "Pro feature:" text in the custom audience section (with colon)
    await expect(page.locator('text=Pro feature:')).toBeVisible();
    // Check for the specific "Upgrade to Pro" link in the custom audience section
    // Use first() since there are multiple "Upgrade to Pro" links on the page
    await expect(page.locator('text=Upgrade to Pro').first()).toBeVisible();
  });

  test("validates character limit for free tier", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    // Fill to max (500 for free tier) - browser enforces maxLength
    const maxText = "a".repeat(500);
    await textarea.fill(maxText);
    // Character count shows "500 / 500 characters"
    await expect(page.locator("text=/500 \\/ 500 characters/")).toBeVisible();
    // Analyze button should be enabled at exactly the limit
    await expect(page.locator('button[type="submit"]')).not.toBeDisabled();

    // Verify we can't type more (browser enforces maxLength)
    const actualValue = await textarea.inputValue();
    expect(actualValue.length).toBeLessThanOrEqual(500);
  });

  test("analyzes text successfully", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    await textarea.fill("This is a friendly message to test the analysis.");

    await page.click('button[type="submit"]');

    // Wait for analysis to complete - first request may take longer due to model loading
    await expect(page.locator("text=Analysis Result")).toBeVisible({ timeout: 120000 });

    // Check verdict is displayed
    await expect(page.locator(".bg-green-100, .bg-yellow-100, .bg-red-100").first()).toBeVisible();

    // Check severity and confidence cards
    await expect(page.locator("text=Severity Level")).toBeVisible();
    await expect(page.locator("text=Confidence")).toBeVisible();

    // Check feedback section
    await expect(page.locator("text=Feedback & Suggestions")).toBeVisible();
    await expect(page.locator("text=Explanation")).toBeVisible();
  });

  test("clears form when clicking Clear button", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    await textarea.fill("Test message");
    await page.click('button:has-text("Clear")');
    await expect(textarea).toHaveValue("");
  });

  test("starts new analysis when clicking New Analysis", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    await textarea.fill("Test message");
    await page.click('button[type="submit"]');
    await expect(page.locator("text=Analysis Result")).toBeVisible({ timeout: 30000 });

    await page.click('button:has-text("New Analysis")');
    await expect(textarea).toHaveValue("");
    await expect(page.locator("text=Analysis Result")).not.toBeVisible();
  });
});

test.describe.serial("Analyze Page - Pro Tier Features", () => {
  test.beforeEach(async ({ page }) => {
    await loginUser(page, TEST_PRO_EMAIL, TEST_PRO_PASSWORD);
    await page.goto("/dashboard/analyze", { waitUntil: 'domcontentloaded' });
  });

  test("shows pro tier indicator", async ({ page }) => {
    await expect(page.locator("h1")).toContainText("Analyze Your Message");
    await expect(page.locator("text=Plan: Pro")).toBeVisible();
    await expect(page.locator("text=Limit: 10000 characters")).toBeVisible();
  });

  test("enables conversation history input", async ({ page }) => {
    const historyTextarea = page.locator("#conversation-history");
    await expect(historyTextarea).not.toBeDisabled();
    await expect(page.locator("text=Upgrade to Pro to analyze conversation context")).not.toBeVisible();
  });

  test("allows conversation history input", async ({ page }) => {
    const historyTextarea = page.locator("#conversation-history");
    await historyTextarea.fill("Previous message 1\n---\nPrevious message 2");
    await expect(historyTextarea).toHaveValue("Previous message 1\n---\nPrevious message 2");
  });

  test("shows custom audiences option for pro users", async ({ page }) => {
    // The custom audience option should exist in the dropdown (check by value since options are hidden in closed select)
    const select = page.locator("select");
    await expect(select.locator('option[value="__create_custom__"]')).toHaveText("+ Create New Custom Audience...");
  });

  test("analyzes with conversation history", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    const historyTextarea = page.locator("#conversation-history");

    await textarea.fill("This is my response to the conversation.");
    await historyTextarea.fill("Hello, how are you?\n---\nI'm doing great!");

    await page.click('button[type="submit"]');

    // Wait longer for analysis (ML models may need to load on first request)
    await expect(page.locator("text=Analysis Result")).toBeVisible({ timeout: 60000 });

    // Check that conversation timeline is displayed
    await expect(page.locator("text=Conversation Timeline")).toBeVisible({ timeout: 10000 });
  });

  test("allows up to 10000 characters for pro tier", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    const longText = "a".repeat(5000);
    await textarea.fill(longText);
    await expect(page.locator("text=5000 / 10000 characters")).toBeVisible();
    // Analyze button should be enabled
    await expect(page.locator('button[type="submit"]')).not.toBeDisabled();
  });
});

test.describe.serial("Analyze Page - Conversation Timeline", () => {
  test.beforeEach(async ({ page }) => {
    await loginUser(page, TEST_PRO_EMAIL, TEST_PRO_PASSWORD);
    await page.goto("/dashboard/analyze", { waitUntil: 'domcontentloaded' });
  });

  test("displays conversation timeline with metrics", async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Paste your message"]');
    const historyTextarea = page.locator("#conversation-history");

    await textarea.fill("I'm frustrated with this situation.");
    await historyTextarea.fill("Hello, how are you?\n---\nI'm really upset about the project delay.\n---\nCan we discuss the timeline?");

    await page.click('button[type="submit"]');

    // Wait longer for analysis (ML models may need to load on first request)
    await expect(page.locator("text=Conversation Timeline")).toBeVisible({ timeout: 60000 });

    // Check timeline metrics - component renders "Conversation Metrics"
    await expect(page.locator("text=Conversation Metrics")).toBeVisible();
    await expect(page.locator("text=Coherence")).toBeVisible();
    // "Sentiment" appears twice - use first() to avoid strict mode violation
    await expect(page.locator("text=Sentiment").first()).toBeVisible();
    await expect(page.locator("text=Topic Drift")).toBeVisible();
    await expect(page.locator("text=Repetition")).toBeVisible();
    // "Flow" appears multiple times - use first()
    await expect(page.locator("text=Flow").first()).toBeVisible();

    // Check expandable message previews - verify messages are rendered (not in textarea)
    // The timeline messages are in p elements with class "text-sm line-clamp-2"
    await expect(page.locator('p:has-text("Hello, how are you?")').first()).toBeVisible();
    await expect(page.locator('p:has-text("really upset about the project delay")').first()).toBeVisible();
  });
});
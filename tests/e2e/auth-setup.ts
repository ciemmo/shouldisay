import { test as base, expect } from "@playwright/test";
import { chromium } from "@playwright/test";

// Global setup for authentication
// This creates storage states for different user tiers

async function createStorageState(userType: string, storagePath: string) {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("http://localhost:3000/login");

  // Mock the session storage for testing
  // In a real test, you would log in with actual credentials
  await page.evaluate(() => {
    localStorage.setItem("next-auth.session-token", "mock-token");
  });

  await context.storageState({ path: storagePath });
  await browser.close();
}

async function globalSetup() {
  await createStorageState("free", "tests/e2e/auth/free-user.json");
  await createStorageState("pro", "tests/e2e/auth/pro-user.json");
  await createStorageState("premium", "tests/e2e/auth/premium-user.json");
  await createStorageState("admin", "tests/e2e/auth/admin-user.json");
}

export default globalSetup;
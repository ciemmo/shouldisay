import { chromium } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

const STORAGE_STATES = [
  { name: "free", path: "tests/e2e/auth/free-user.json" },
  { name: "pro", path: "tests/e2e/auth/pro-user.json" },
  { name: "premium", path: "tests/e2e/auth/premium-user.json" },
  { name: "admin", path: "tests/e2e/auth/admin-user.json" },
];

async function createStorageState(storagePath: string) {
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  // Navigate to a simple page to initialize storage
  await page.goto("http://localhost:3000");

  // Mock the session storage for testing
  // In a real test, you would log in with actual credentials
  await page.evaluate(() => {
    localStorage.setItem("next-auth.session-token", "mock-token");
  });

  // Create directory if it doesn't exist
  const dir = path.dirname(storagePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  await context.storageState({ path: storagePath });
  await browser.close();
}

async function globalSetup() {
  // Check if server is running
  try {
    const response = await fetch("http://localhost:3000");
    if (!response.ok) {
      throw new Error("Server not ready");
    }
  } catch (error) {
    console.log("Server not running, skipping storage state creation");
    console.log("Run 'npm run dev' in a separate terminal before running E2E tests");
    return;
  }

  for (const state of STORAGE_STATES) {
    try {
      await createStorageState(state.path);
      console.log(`Created storage state for ${state.name} user`);
    } catch (error) {
      console.error(`Failed to create storage state for ${state.name}:`, error);
    }
  }
}

export default globalSetup;
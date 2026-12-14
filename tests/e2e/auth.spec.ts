import { test, expect } from "@playwright/test";

test.describe("Landing Page Redirect", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("redirects to login when not authenticated", async ({ page }) => {
    // The landing page redirects to /dashboard which then redirects to /login
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("Dashboard Redirect (Not Authenticated)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
  });

  test("redirects to login when accessing dashboard without auth", async ({ page }) => {
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("Login Page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
  });

  test("displays login form", async ({ page }) => {
    await expect(page.locator("h1")).toContainText("Sign In");
    await expect(page.locator("#email")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test("shows error for invalid credentials", async ({ page }) => {
    await page.fill("#email", "invalid@example.com");
    await page.fill("#password", "wrongpassword");
    await page.click('button[type="submit"]');

    await expect(page.locator("text=Invalid email or password")).toBeVisible();
  });

  test("has link to forgot password", async ({ page }) => {
    await expect(page.locator('a[href="/login/forgot-password"]')).toBeVisible();
  });

  test("has link to register page", async ({ page }) => {
    await expect(page.locator('a[href="/register"]')).toBeVisible();
    await page.click('a[href="/register"]');
    await expect(page).toHaveURL(/\/register/);
  });

  test("has OAuth buttons", async ({ page }) => {
    await expect(page.locator('button:has-text("Continue with GitHub")')).toBeVisible();
    await expect(page.locator('button:has-text("Continue with Google")')).toBeVisible();
  });
});

test.describe("Register Page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/register");
  });

  test("displays registration form", async ({ page }) => {
    await expect(page.locator("h1")).toContainText("Create Account");
    await expect(page.locator("#name")).toBeVisible();
    await expect(page.locator("#email")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();
    await expect(page.locator("#confirmPassword")).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test("has link to login page", async ({ page }) => {
    await expect(page.locator('a[href="/login"]')).toBeVisible();
  });
});

test.describe("Protected Routes Redirect", () => {
  test("redirects to login when accessing billing without auth", async ({ page }) => {
    await page.goto("/dashboard/billing");
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects to login when accessing history without auth", async ({ page }) => {
    await page.goto("/dashboard/history");
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects to login when accessing analyze without auth", async ({ page }) => {
    await page.goto("/dashboard/analyze");
    await expect(page).toHaveURL(/\/login/);
  });
});
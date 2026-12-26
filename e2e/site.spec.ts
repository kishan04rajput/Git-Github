import { expect, test, type Page } from "@playwright/test";

const PAGES = ["/", "/learn/first-moment", "/learn/asking-to-join-main", "/sandbox"];

const getPrompt = (page: Page) => page.locator("#terminal-input");

async function run(page: Page, command: string) {
  await getPrompt(page).fill(command);
  await getPrompt(page).press("Enter");
}

for (const path of PAGES) {
  test(`${path} loads cleanly and never scrolls sideways`, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    expect(problems).toEqual([]);
  });
}

test("a chapter can be typed through, and the map remembers it", async ({ page }) => {
  await page.goto("/learn/same-change-new-moment");
  await run(page, "git rebase main");
  await expect(page.getByText("Successfully rebased")).toBeVisible();
  await run(page, "");
  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await run(page, "git switch main");
  await run(page, "git merge make-tea");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Finished")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Same change, new moment[\s\S]*Finished/ })).toBeVisible();
});

test("the site can type the answer", async ({ page }) => {
  await page.goto("/learn/first-moment");
  await page.getByRole("button", { name: "Type it for me" }).click();
  await expect(page.getByText("Initialized empty Git repository")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeInViewport();
});

test("the timeline still works with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/sandbox");
  await run(page, 'git commit -m "A calm moment"');
  // The button is a zero-size anchor point, so its caption is what can be seen.
  await expect(page.locator(".commit-message", { hasText: "A calm moment" })).toBeVisible();
  await expect(page.getByRole("button", { name: /A calm moment/ })).toHaveCSS("opacity", "1");
});

test("an unknown address gets a helpful 404", async ({ page }) => {
  const response = await page.goto("/learn/nowhere");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("link", { name: "See the chapters" })).toBeVisible();
});

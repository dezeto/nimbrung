// The ways a night goes wrong: the server forgets someone, the stream drops, two taps land at once.
// Files run in name order in one shared room, and guest.spec.ts needs the early faces free: keep this one after it.
import { type Locator, type Page, expect, test } from "@playwright/test";

import { NOW_TITLE, joinAs, joinAsHost } from "./helpers";

test.describe("getting in and staying in", () => {
  test("a guest the server forgot lands on the join form at their next tap", async ({ browser }) => {
    const page = await joinAs(browser, "Forgotten");
    await page.context().clearCookies(); // what a restarted server amounts to
    await page.getByRole("button", { name: /^Vote to skip/ }).first().click();
    await expect(page).toHaveURL(/\/join\//);
    await expect(page.getByLabel("Your name")).toBeVisible();
  });

  test("a form left open in a second tab moves on once the first has joined", async ({ browser }) => {
    const context = await browser.newContext();
    const [first, second] = [await context.newPage(), await context.newPage()];
    await second.goto("/join/TEST");
    await expect(second.getByLabel("Your name")).toBeVisible();
    await first.goto("/join/TEST");
    await first.getByLabel("Your name").fill("Two tabs");
    await first.getByRole("button", { name: "Join the jam" }).click();
    await expect(first).toHaveURL(/\/$/);
    await second.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(second).toHaveURL(/\/$/);
  });

  test("someone waiting can stop, and fix their name", async ({ browser }) => {
    const host = await joinAsHost(browser);
    const ask = host.getByRole("switch", { name: "Ask to join" });
    await ask.click();
    await expect(ask).toHaveAttribute("aria-checked", "true");
    const page = await (await browser.newContext()).newPage();
    await page.goto("/join/TEST");
    await page.getByLabel("Your name").fill("Typo");
    await page.getByRole("button", { name: "Join the jam" }).click();
    await expect(page.getByRole("heading", { name: "Waiting for the host" })).toBeVisible();
    await expect(host.getByRole("region", { name: "Waiting to join" })).toContainText("Typo");
    await page.getByRole("button", { name: "Stop waiting" }).click();
    await expect(page).toHaveURL(/\/join\/TEST$/);
    await expect(host.getByRole("region", { name: "Waiting to join" })).toHaveCount(0);
    await ask.click();
    await expect(ask).toHaveAttribute("aria-checked", "false");
  });

  test("a link shared before joining goes in after", async ({ browser }) => {
    const page = await (await browser.newContext()).newPage();
    const link = "https://youtu.be/dQw4w9WgXcQ";
    let shared = "";
    await page.route("**/api/queue", (route) => {
      shared = route.request().postDataJSON().url;
      return route.fulfill({ json: { ok: true, addsRemaining: 2 } });
    });
    await page.goto(`/add?url=${encodeURIComponent(link)}`);
    await page.getByLabel("Your name").fill("Sharer");
    if (await page.getByLabel("Room code").count()) await page.getByLabel("Room code").fill("TEST");
    await page.getByRole("button", { name: "Join the jam" }).click();
    await expect(page.getByText("Added to the queue")).toBeVisible();
    expect(shared).toBe(link);
    await expect(page.getByRole("heading", { name: NOW_TITLE })).toBeVisible();
  });
});

test("a playlist shared before joining opens after", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/add?url=${encodeURIComponent("https://music.youtube.com/playlist?list=PLsharedbefore01")}`);
  await page.getByLabel("Your name").fill("Lister");
  if (await page.getByLabel("Room code").count()) await page.getByLabel("Room code").fill("TEST");
  await page.getByRole("button", { name: "Join the jam" }).click();
  await expect(page).toHaveURL(/\/playlist\/PLsharedbefore01/);
  await page.waitForTimeout(500); // and stays: the join screen must not send them on a second time
  await expect(page).toHaveURL(/\/playlist\/PLsharedbefore01/);
});

test("a join whose first look at who we are fails still gets in", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/join/TEST");
  await page.getByLabel("Your name").fill("Flaky");
  let failed = false;
  await page.route("**/api/me", (route) => (failed ? route.continue() : ((failed = true), route.abort())));
  await page.getByRole("button", { name: "Join the jam" }).click();
  await expect(page.getByRole("heading", { name: NOW_TITLE })).toBeVisible();
});

test("the screen says when updates stop, and picks up again by itself", async ({ browser }) => {
  const page = await joinAs(browser, "Tunnel");
  // An error page, not a dropped line: EventSource gives up on those for good.
  await page.route("**/api/events", (route) => route.fulfill({ status: 502, body: "bad gateway" }));
  await page.reload();
  const notice = page.getByText("Can’t reach the jam. Trying again…");
  await expect(notice).toBeVisible();
  await page.unroute("**/api/events");
  await expect(page.getByRole("heading", { name: NOW_TITLE })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("two adds at once each keep their own state", async ({ browser }) => {
  const page = await joinAs(browser, "Double tap");
  let fail = () => {};
  const held = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/api/queue", async (route) => {
    if (route.request().postDataJSON().videoId !== "srch0000003") {
      return route.fulfill({ json: { ok: true, addsRemaining: 1 } });
    }
    await held;
    return route.fulfill({ status: 502, json: { error: "the player said no" } });
  });
  await page.goto("/search?q=duo");
  await page.getByRole("button", { name: "Add duo Result 3", exact: true }).click();
  await page.getByRole("button", { name: "Add duo Result 5", exact: true }).click();
  await expect(page.getByRole("button", { name: "Adding duo Result 3" })).toBeVisible();
  fail();
  await expect(page.getByRole("button", { name: "Retry adding duo Result 3" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("the player said no");
});

/** Swaps the event stream for one the test drives, starting from the server's own last snapshot. */
async function driveStream(page: Page) {
  await page.addInitScript(() => {
    class Fake extends EventTarget {
      static CLOSED = 2;
      readyState = 1;
      close() {}
      constructor() {
        super();
        (window as any).push = (state: unknown) =>
          this.dispatchEvent(new MessageEvent("state", { data: JSON.stringify(state) }));
      }
    }
    (window as any).EventSource = Fake;
  });
  await page.reload();
}

test("rows slide when the order changes; hearts and lists sit still otherwise", async ({ browser }) => {
  const page = await joinAs(browser, "Slider");
  await driveStream(page);
  const song = (id: string) => ({ videoId: id, title: `Song ${id}`, artist: "A", duration: 200, index: 0, addedBy: "Bo", addedById: "b" });
  const snapshot = (now: string, ids: string[]) => ({
    name: "Test jam", nowPlaying: { ...song(now), elapsed: 5, isPaused: false }, queue: ids.map(song), autoplay: [], guests: null,
    waiting: null, skipVotes: 0, rules: { maxAddsPerMinute: 3, skipVotesNeeded: 3, askToJoin: false }, volume: { level: 50, muted: false },
    nudges: null, blocked: null, player: { connected: true }, feed: [], updatedAt: "",
  });
  await page.route("**/api/me", (route) => route.fulfill({ json: { guest: { id: "me", name: "W" }, addsRemaining: 3, waiting: false } }));
  /** Pushes a snapshot and says which rows are moving right after it's drawn. */
  const push = (state: unknown) =>
    page.evaluate(async (s) => {
      (window as any).push(s);
      await new Promise((r) => requestAnimationFrame(() => r(0)));
      return [...document.querySelectorAll(".list.has-handle > li")]
        .filter((li) => li.getAnimations().some((a) => "transform" in ((a.effect as KeyframeEffect).getKeyframes()[0] ?? {})))
        .map((li) => li.querySelector(".row-title")!.textContent);
    }, state);

  expect(await push(snapshot("now", ["a", "b", "c"]))).toEqual([]); // opening the list isn't a move
  expect(await push(snapshot("now", ["c", "a", "b"]))).toEqual(["Song c", "Song a", "Song b"]);
  await page.waitForTimeout(300);
  expect(await push(snapshot("now", ["c", "a", "b"]))).toEqual([]);
  expect(await push(snapshot("now", ["c", "b"]))).toEqual([]); // a row left: the rest close up

  // A heart pops for a tap, not for being there.
  await page.getByRole("button", { name: "Save Song now" }).click();
  await expect(page.locator(".save-pop")).toHaveCount(1);
  await page.getByRole("button", { name: "Saved songs" }).click();
  await expect(page.getByRole("region", { name: "Saved" }).getByText("Song now")).toBeVisible();
  await expect(page.getByRole("region", { name: "Saved" }).locator(".save-pop")).toHaveCount(0);
});

for (const [kind, title, comment] of [
  ["wordy", "The Extremely Long Title of a Song That Goes On (Live at the Garden, 2019 Remaster) ".repeat(3), "so good ".repeat(10)],
  ["unbroken", "W".repeat(120), "M".repeat(80)],
]) {
  test(`the TV view holds ${kind} titles and comments`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/room");
    await driveStream(page);
    const song = (id: string, title: string) => ({ videoId: id, title, artist: "A", duration: 200, index: 0, addedBy: "Bo", addedById: "b" });
    await page.waitForFunction(() => "push" in window);
    await page.evaluate((s) => (window as any).push(s), {
      name: "Test jam", nowPlaying: { ...song("stubvideo01", title), elapsed: 5, isPaused: false }, queue: [song("a", "Next one")],
      autoplay: [], guests: null, waiting: null, skipVotes: 0, rules: { maxAddsPerMinute: 3, skipVotesNeeded: 3, askToJoin: false },
      volume: { level: 50, muted: false }, nudges: null, blocked: null, player: { connected: true }, updatedAt: "",
      feed: [{ id: 1, kind: "comment", name: "Bo", text: comment, at: "" }],
    });
    const heading = page.getByRole("heading", { level: 1 });
    /** Nothing under the QR card, nothing below the screen. */
    const fits = async (what: Locator) => {
      const [box, card] = [(await what.boundingBox())!, (await page.getByRole("complementary", { name: "Join the jam" }).boundingBox())!];
      expect.soft(box.x + box.width).toBeLessThanOrEqual(card.x);
      expect.soft(box.y + box.height).toBeLessThanOrEqual(900);
      expect.soft(await what.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0); // text past its own box
    };

    await expect(page.locator("li[aria-current]")).toBeVisible(); // the lyrics layout
    await fits(heading);
    await fits(page.getByText("3:20"));
    await page.screenshot({ path: test.info().outputPath("lyrics.png") });
    await page.getByRole("button", { name: "Up next" }).click();
    await fits(heading);
    await fits(page.getByText(comment.trim()));
    await fits(page.getByText("Next one"));
    await page.screenshot({ path: test.info().outputPath("up-next.png") });
  });
}

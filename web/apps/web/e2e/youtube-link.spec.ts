// Named to run last: it leaves a song in the one room every test shares.
import { type Page, expect, test } from "@playwright/test";

import { joinAs } from "./helpers";

// A song the player stub knows once a search has returned it (see ytm-stub.py).
const SONG_ID = "srch0000016";
const TOKEN = "e2e-token";

/**
 * Google, answered from here: its sign-in script hands over a token the
 * moment it's asked, and its YouTube API serves one playlist and one like.
 * `state.expired` makes the API refuse the token, as it does after an hour.
 */
async function stubGoogle(page: Page) {
  const state = { expired: false };
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.google = { accounts: { oauth2: { initTokenClient: (config) => ({
        requestAccessToken: () => config.callback({ access_token: "${TOKEN}", expires_in: 3599 }),
      }) } } };`,
    }),
  );
  const video = (id: string, title: string) => ({
    id,
    snippet: { title, channelTitle: "Their Band - Topic", thumbnails: {} },
    contentDetails: { duration: "PT3M5S" },
  });
  await page.route("https://www.googleapis.com/youtube/v3/**", (route) => {
    const url = new URL(route.request().url());
    const headers = { "access-control-allow-origin": "*" };
    if (state.expired || route.request().headers().authorization !== `Bearer ${TOKEN}`) {
      return route.fulfill({ status: 401, headers, json: { error: { message: "Invalid Credentials" } } });
    }
    const resource = url.pathname.split("/").pop();
    if (resource === "playlists") {
      return route.fulfill({ headers, json: { items: [{ id: "PLmine", snippet: { title: "Road trip", thumbnails: {} } }] } });
    }
    if (resource === "playlistItems") {
      // A song YouTube has since deleted is still listed here; videos.list leaves it out.
      return route.fulfill({ headers, json: { items: [{ contentDetails: { videoId: "gone0000001" } }, { contentDetails: { videoId: SONG_ID } }] } });
    }
    if (url.searchParams.get("myRating") === "like") {
      return route.fulfill({ headers, json: { items: [video("like0000001", "A Liked Song")] } });
    }
    return route.fulfill({ headers, json: { items: [video(SONG_ID, "Private Song")] } });
  });
  return state;
}

test.describe("link YouTube", () => {
  test("a guest links YouTube, opens their own playlist and adds from it", async ({ browser }) => {
    const page = await joinAs(browser, "Linker");
    await stubGoogle(page);
    await page.request.get("/api/search?q=mine"); // the stub only knows songs it has returned
    await page.getByRole("link", { name: "Add a song" }).click();

    const shelf = page.getByRole("region", { name: "Your playlists" });
    await shelf.getByRole("button", { name: "Link YouTube" }).click();
    await expect(shelf.getByRole("link", { name: "Liked" })).toBeVisible();
    await shelf.getByRole("link", { name: "Road trip" }).click();

    await expect(page.getByRole("heading", { name: "Road trip" })).toBeVisible();
    // "- Topic" is YouTube's name for an artist's own channel, not theirs.
    await expect(page.getByText("Their Band · 3:05")).toBeVisible();
    await page.getByRole("button", { name: "Add Private Song", exact: true }).click();
    await expect(page.getByRole("img", { name: "Queued" })).toBeVisible();

    await page.getByRole("link", { name: "Search" }).click();
    await page.getByRole("region", { name: "Your playlists" }).getByRole("link", { name: "Liked" }).click();
    await expect(page.getByRole("button", { name: "Add A Liked Song", exact: true })).toBeVisible();
    await page.context().close();
  });

  test("once Google ends the link, the guest is asked to link again", async ({ browser }) => {
    const page = await joinAs(browser, "Hourlong");
    const google = await stubGoogle(page);
    await page.getByRole("link", { name: "Add a song" }).click();
    const shelf = page.getByRole("region", { name: "Your playlists" });
    await shelf.getByRole("button", { name: "Link YouTube" }).click();
    await expect(shelf.getByRole("link", { name: "Road trip" })).toBeVisible();

    google.expired = true;
    await shelf.getByRole("link", { name: "Road trip" }).click();
    const again = page.getByRole("button", { name: "Link YouTube" });
    await expect(again).toBeVisible();

    google.expired = false;
    await again.click();
    // Not its Add button: the test above already queued it in this shared room.
    await expect(page.getByText("Private Song", { exact: true })).toBeVisible();
    await page.context().close();
  });
});

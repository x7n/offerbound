import { defineConfig } from "@playwright/test";

const port = Number(process.env.OFFERBOUND_TEST_PORT ?? 3920);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "tests",
  workers: process.env.CI ? 2 : undefined,
  use: { baseURL, browserName: process.env.OFFERBOUND_TEST_WEBKIT === "1" ? "webkit" : "chromium", screenshot: "only-on-failure" },
  webServer:
    process.env.OFFERBOUND_LIVE === "1"
      ? undefined
      : { command: `npm start -- -p ${port}`, url: baseURL },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 320, height: 780 },
        isMobile: true,
        hasTouch: true,
        colorScheme: "dark",
      },
    },
  ],
});

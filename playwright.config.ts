import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3920";
export default defineConfig({
  testDir: "tests",
  use: { baseURL, screenshot: "only-on-failure" },
  webServer:
    process.env.OFFERBOUND_LIVE === "1"
      ? undefined
      : { command: "npm start -- -p 3920", url: baseURL },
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

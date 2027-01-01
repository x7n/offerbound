import { expect, test } from "@playwright/test";
import type { ChatRequest } from "../floating/protocol";
import { lookup, searchQuery } from "../local/chat";

test("web research sends only public context labels and accepts safe source links", async () => {
  const chat: ChatRequest["chat"] = {
    context: {
      page: "Opening", resume: false, company: { id: crypto.randomUUID(), name: "Cedar Labs" },
      opening: { id: crypto.randomUUID(), title: "Platform Engineer" },
    },
    message: "Research current interview signals. My private note is 123.",
    previous: [],
  };
  const query = searchQuery(chat);
  expect(query).toBe("Cedar Labs Platform Engineer team and interview process");
  const fixture: typeof fetch = async (input, init) => {
    expect(new URL(String(input)).searchParams.get("q")).toBe(query);
    expect(init?.redirect).toBe("error");
    return Response.json({ web: { results: [
      { title: "Team overview", url: "https://example.test/team", description: "The team runs message delivery." },
      { title: "Bad link", url: "javascript:alert(1)", description: "Untrusted result." },
    ] } });
  };
  const signal = new AbortController().signal;
  expect(await lookup(query, signal, "fixture-key", fixture)).toMatchObject({
    unavailable: false, sources: [{ url: "https://example.test/team" }],
  });
  expect(searchQuery({ ...chat, context: { page: "Resume Studio", resume: true }, excerpt: "Private" })).toBeUndefined();
  expect(await lookup(undefined, signal, "fixture-key", () => { throw Error("Unexpected search"); }))
    .toEqual({ sources: [], unavailable: false });
});

for (const appearance of ["light", "dark"]) {
  test(`contextual chat and résumé consent in Classic ${appearance}`, async ({ page, context, isMobile }, info) => {
    const provider = "codex";
    const engine = "gpt-6.2-sol";
    const id = () => crypto.randomUUID();
    const role = { id: id(), title: "Platform Engineer", level: "Senior", location: "Remote" };
    const opening = { id: id(), role: role.id, title: "Delivery infrastructure", date: "2026-12-31", source: "https://example.test/job" };
    const behavioral = { id: id(), type: "Behavioral", roles: [], detail: "", text: "When did you change course?" };
    const design = { id: id(), type: "System design", roles: [], detail: "", text: "Design a delivery queue" };
    const company = { id: id(), name: "Cedar Labs", roles: [role], openings: [opening], questions: [behavioral, design] };
    const companyUrl = "/targets?company=" + company.id;
    const openingUrl = companyUrl + "&role=" + role.id + "&view=Openings&fromOpening=" + opening.id + "#opening-" + opening.id;
    const calls: ChatRequest[] = [];
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.route("**/local-chat", async route => {
      const request = route.request().postDataJSON() as ChatRequest;
      calls.push(request);
      const search = searchQuery(request.chat);
      await route.fulfill({ json: { feedback: {
        text: request.chat.excerpt === "Synthetic" ? "Add a concrete outcome." :
          request.chat.excerpt ? "Built a queue that prioritizes delivery retries." : "Prepare a reliability example.",
        rewrite: request.chat.excerpt === "Built a queue.",
        sources: search ? [{ title: "Cedar team overview", url: "https://example.test/team" }] : [],
        searchUnavailable: false,
      }, usage: {} } });
    });
    await page.goto("/");
    await page.evaluate(({ appearance, company, provider, engine, testId }) => {
      localStorage.setItem("offerbound.preferences.v1", JSON.stringify({ appearance }));
      localStorage.setItem("offerbound.plan.v2", JSON.stringify({
        companies: [company], selected: company.id, attempts: [], connections: [provider],
        profiles: [{ id: provider, provider, engine, name: "Codex" }], defaultProfile: provider,
        tests: [{ id: testId, date: "2026-12-31T00:00:00.000Z", provider, engine, outcome: "Completed", usage: {} }],
      }));
    }, { appearance, company, provider, engine, testId: id() });
    await page.goto(companyUrl);
    const launcher = page.getByRole("button", { name: "Floating Bot", exact: true });
    const panel = page.getByRole("dialog", { name: "Floating Bot" });
    const message = panel.getByRole("textbox", { name: "Message" });
    const button = (name: string) => panel.getByRole("button", { name, exact: true });
    const currentPage = page.locator("#floating-chat [class*='context']");
    await expect(page.locator("html")).toHaveAttribute("data-appearance", appearance);
    await expect(launcher.locator("span")).toHaveCSS("background-image", new RegExp("prism-chat-" + appearance));
    const box = (await launcher.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(viewport.width - box.x - box.width).toBeCloseTo(16, 0);
    expect(viewport.height - box.y - box.height).toBeCloseTo(16, 0);
    await launcher.focus();
    await page.keyboard.press("Enter");
    await expect(message).toBeFocused();
    await expect(currentPage).toContainText("Company · Cedar Labs");
    await expect(button("Research interview signals")).toBeVisible();
    await message.fill("A draft to keep");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(launcher).toBeFocused();
    await launcher.click();
    await expect(message).toHaveValue("A draft to keep");
    const openings = page.getByRole("link", { name: "All openings", exact: true });
    if (isMobile) await openings.tap();
    else await openings.click();
    await expect(page).toHaveURL(/\/openings$/);
    await expect(panel).toBeHidden();

    await page.goto(openingUrl);
    await launcher.click();
    await expect(currentPage).toContainText("Opening · Cedar Labs · Delivery infrastructure");
    await button("Research the team for this opening").click();
    await button("Send").click();
    await expect(panel.getByText("Prepare a reliability example.")).toBeVisible();
    await panel.getByText("Sources (1)").click();
    await expect(panel.getByRole("link", { name: "Cedar team overview" })).toHaveAttribute("href", "https://example.test/team");
    expect(calls[0].chat.context).toMatchObject({ company: { id: company.id }, opening: { id: opening.id }, role: role.title });
    await page.screenshot({ path: info.outputPath("opening-chat.png") });
    await button("Close chat").click();
    await expect(launcher).toBeFocused();

    for (const [prompt, suggestion] of [[behavioral, "How can I explain the tradeoff clearly?"], [design, "Challenge my design assumptions"]] as const) {
      await page.goto(companyUrl + "&view=Questions&answer=" + prompt.id);
      await launcher.click();
      await expect(currentPage).toContainText(prompt.type + " · Cedar Labs · " + prompt.text);
      await button(suggestion).click();
      await button("Send").click();
      await expect(panel.getByText("Prepare a reliability example.")).toBeVisible();
      expect(calls.at(-1)?.chat.context.question).toEqual({ id: prompt.id, type: prompt.type, text: prompt.text });
    }

    await page.goto("/experience");
    await page.getByText("Start a blank resume", { exact: true }).click();
    await page.getByText("Edit profile", { exact: true }).click();
    const name = page.getByLabel("Full name");
    await name.fill("Private Synthetic Candidate");
    await page.getByText("Done editing", { exact: true }).click();
    const profile = page.getByText("Private Synthetic Candidate", { exact: true });
    await profile.evaluate(node => {
      const range = document.createRange();
      range.setStart(node.firstChild!, 8);
      range.setEnd(node.firstChild!, 17);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    });
    await launcher.click();
    await expect(currentPage).toContainText("Resume Studio");
    await button("Attach selection").click();
    await expect(panel.getByText("Attached excerpt · Synthetic")).toBeVisible();
    await button("Suggest stronger evidence for the attached excerpt").click();
    await button("Send").click();
    await expect(panel.getByText("Add a concrete outcome.")).toBeVisible();
    expect(calls.at(-1)?.chat.excerpt).toBe("Synthetic");
    await panel.getByText("Attach excerpt", { exact: true }).click();
    await panel.getByRole("textbox", { name: "Résumé excerpt" }).fill("Built a queue.");
    await button("Rewrite the attached excerpt").click();
    await button("Send").click();
    const rewrite = "Built a queue that prioritizes delivery retries.";
    await expect(panel.getByText(rewrite, { exact: true })).toBeVisible();
    expect(calls.at(-1)?.chat).toMatchObject({ excerpt: "Built a queue.", context: { resume: true } });
    expect(JSON.stringify(calls.at(-1))).not.toContain("Synthetic");
    expect(searchQuery(calls.at(-1)!.chat)).toBeUndefined();
    await button("Copy").click();
    await expect(panel.getByText("Copied", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(rewrite);
    await expect(profile).toBeVisible();
    await expect(page.locator("#main")).not.toContainText(rewrite);
    await page.screenshot({ path: info.outputPath("resume-chat.png") });
  });
}

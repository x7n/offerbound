import { expect, test } from "@playwright/test";

test("private debrief follows one actual interview through completion and rescheduling", async ({
  page,
}, info) => {
  const id = () => crypto.randomUUID();
  const rounds = ["Systems", "Behavioral"].map((name) => ({
    id: id(),
    name,
    type: "Other",
  }));
  const role = {
    id: id(),
    title: "Platform",
    level: "",
    location: "",
    stages: [
      { id: id(), name: "Onsite", order: "Parallel", interviews: rounds },
    ],
  };
  const schedule = rounds.map((round, index) => ({
    id: id(),
    expected: round.id,
    date: "2035-01-02",
    time: index ? "11:00" : "10:00",
  }));
  const app = {
    id: id(),
    role: role.id,
    title: "Payments",
    status: "Interviewing",
    next: "Prepare",
    notes: "Ask the recruiter",
    schedule,
    submitted: {
      resumeId: id(),
      versionId: id(),
      number: 2,
      label: "Platform",
    },
  };
  const practice = [
    {
      id: id(),
      round: rounds[0].id,
      role: role.id,
      name: "Systems",
      paused: true,
      prompt: "Design a queue",
      kind: "New practice",
      source: "Self",
      date: "2026-01-03",
      assistance: "",
      notes: "Keep draft",
    },
  ];
  practice.push({
    ...practice[0],
    id: id(),
    paused: false,
    notes: "Saved evidence",
  });
  const company = {
    id: id(),
    name: "Harbor",
    roles: [role],
    practice,
    applications: [app],
  };
  const plan = {
    companies: [company],
    attempts: [],
    selected: company.id,
    selectedRole: role.id,
  };
  const note = "Queue retries\nPractice backoff";
  const requests: string[] = [];
  page.on("request", (request) =>
    requests.push(request.url() + request.postData()),
  );
  await page.goto("/applications");
  await expect(page.getByText("No applications recorded yet")).toBeVisible();
  await page.evaluate(
    (data) => localStorage.setItem("offerbound.plan.v2", JSON.stringify(data)),
    plan,
  );
  await page.goto("/");
  const open = page.getByRole("link", { name: "Open interview" });
  await expect(open).toHaveAttribute("href", new RegExp(schedule[0].id));
  await open.click();
  const selected = page.locator("article [aria-current]");
  const dialog = page.getByRole("dialog");
  const field = dialog.getByLabel(/What came up/);
  const complete = dialog.getByLabel("Mark interview complete");
  async function save() {
    await dialog.getByText("Save debrief").click();
    await expect(dialog).toBeHidden();
  }
  await selected.getByText("Add debrief").click();
  await field.fill(note);
  await page.screenshot({ path: info.outputPath("editor.png") });
  await save();
  await page.reload();
  await selected.getByText("Edit debrief").click();
  await expect(field).toHaveValue(note);
  await expect(complete).not.toBeChecked();
  await field.fill("Discard this");
  await dialog.getByText("Cancel").click();
  await selected.getByText("Edit debrief").click();
  await expect(field).toHaveValue(note);
  await complete.check();
  await save();
  await selected.getByText(/next on Today/).click();
  await expect(open).toHaveAttribute("href", new RegExp(schedule[1].id));
  await open.click();
  await selected.getByText("Add debrief").click();
  await expect(field).toHaveValue("");
  await field.fill("Practice conflict examples");
  await save();
  await selected.getByText("Reschedule", { exact: true }).click();
  await dialog.getByLabel("Expected interview").selectOption(rounds[0].id);
  await dialog.getByText("Save interview").click();
  await expect(dialog).toBeHidden();
  const first = page
    .locator("div.actions.spread")
    .filter({ hasText: "10:00" })
    .last();
  await first.getByText("Edit debrief").click();
  await expect(complete).toBeChecked();
  await complete.uncheck();
  await save();
  await page.goto("/");
  await expect(open).toHaveAttribute("href", new RegExp(schedule[0].id));
  await page.goBack();
  await expect(first.locator(".response")).toHaveText(note);
  await first.getByText("Reschedule", { exact: true }).click();
  await dialog.getByLabel("Local time").fill("09:00");
  await dialog.getByText("Save interview").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await first.getByText("Private debrief").click();
  await expect(first.locator(".response")).toHaveText(note);
  await page.screenshot({
    path: info.outputPath("detail.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(info.project.use.viewport!.width);
  await first.getByText(/Practice and history/).click();
  const history = page.locator("#round-" + rounds[0].id);
  await history.getByText("Private debrief").click();
  await expect(history).toContainText(note);
  await expect(history).not.toContainText("Practice conflict examples");
  await history.getByText(/Practice history/).click();
  await expect(history).toContainText("Saved evidence");
  await page.goBack();
  await selected.getByText("Reschedule", { exact: true }).click();
  await dialog.getByLabel("Interview cancelled").check();
  await dialog.getByText("Save interview").click();
  await expect(dialog).toBeHidden();
  await expect(selected).toContainText("Cancelled");
  await expect(
    selected.getByRole("button", { name: /Add debrief|Edit debrief/ }),
  ).toHaveCount(0);
  await selected.getByText("Private debrief").click();
  await expect(selected.locator(".response")).toHaveText(
    "Practice conflict examples",
  );
  await selected.getByText(/Practice and history/).click();
  await history.getByText("Private debrief").click();
  await expect(history).toContainText("Practice conflict examples");
  await expect(history).not.toContainText(note);
  const stored = await page.evaluate(
    () => JSON.parse(localStorage.getItem("offerbound.plan.v2")!).companies[0],
  );
  expect(stored).toMatchObject({
    ...company,
    applications: [
      {
        ...app,
        schedule: [
          { ...schedule[0], time: "09:00", completed: false, debrief: note },
          {
            ...schedule[1],
            expected: rounds[0].id,
            cancelled: true,
            debrief: "Practice conflict examples",
          },
        ],
      },
    ],
  });
  expect(requests.join(" ")).not.toMatch(
    /backoff|local-assessment|conflict examples/,
  );
});

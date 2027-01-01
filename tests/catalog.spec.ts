import { expect, test } from "@playwright/test";
import { catalog, resolve } from "../catalog/contract";
import { bundledCatalog, mapResponses } from "../catalog/practice";
import { inspect, project } from "../backup/format";
import type { Plan } from "../plan";
import { connectSyntheticAgents } from "./profiles";

const [question] = bundledCatalog.questions;
const title = question.title;

test("catalog validates stable versions, dependencies, provenance and optional content", () => {
  expect(catalog.safeParse(bundledCatalog).success).toBe(true);
  for (const change of [
    { ...question, id: "Bad ID" },
    { ...question, source: { ...question.source, category: "" } },
    { ...question, source: { ...question.source, url: "invalid URL" } },
    { ...question, source: { ...question.source, url: "file:///question" } },
    { ...question, source: { ...question.source, url: "https://127.0.0.1/question" } },
    { ...question, source: { ...question.source, url: "https://localhost/question" } },
    ...["home.arpa", "lan.home.arpa", "foo.example", "foo.example.com", "foo.onion", "foo.localhost."].map(host =>
      ({ ...question, source: { ...question.source, url: "https://" + host + "/question" } })),
    { ...question, format: { ...question.format, version: 99 } },
  ]) {
    expect(catalog.safeParse({ ...bundledCatalog, questions: [change] }).success).toBe(false);
  }
  expect(catalog.safeParse({ ...bundledCatalog, questions: [{ ...question, answer: "Example answer" }] }).success).toBe(true);
  const [company] = bundledCatalog.companies;
  expect(company.logo).toBeUndefined();
  const revised = { ...question, version: 2, practiceId: crypto.randomUUID() };
  expect(catalog.safeParse({ ...bundledCatalog, questions: [question, revised] }).success).toBe(false);
  expect(catalog.safeParse({ ...bundledCatalog, companies: [{ ...company, logo: "google" }] }).success).toBe(false);
  expect(catalog.safeParse({ ...bundledCatalog, companies: [{ ...company, logo: "https://example.com/logo.svg" }] }).success).toBe(false);
  const [process] = bundledCatalog.processes;
  const duplicate = { ...process, id: "duplicate-process", role: process.role.toUpperCase() };
  const ambiguous = { ...process, levelMappings: { Senior: "senior", senior: "staff" } };
  for (const processes of [[process, duplicate], [duplicate, process], [ambiguous]]) {
    expect(catalog.safeParse({ ...bundledCatalog, processes }).success).toBe(false);
  }
  const [format] = bundledCatalog.formats;
  expect(catalog.safeParse({ ...bundledCatalog, formats: [{ ...format, type: { ...format.type, version: 2 } }] }).success).toBe(false);
});

test("rubrics use attempt context and retained versions keep their original criteria", () => {
  const older = resolve(bundledCatalog, question)!;
  expect(older.general).toBe(true);
  const context = { company: "Tidepool", role: "Machine Learning Engineer", level: "Senior" };
  expect(resolve(bundledCatalog, question, context)?.rubric.id).toBe("tidepool-senior-forecast");
  const [process] = bundledCatalog.processes;
  const custom = catalog.parse({ ...bundledCatalog, processes: [{ ...process, levelMappings: { "Level Five": "senior" } }] });
  expect(resolve(custom, question, { ...context, level: "level five" })?.rubric.id).toBe("tidepool-senior-forecast");
  expect(resolve(bundledCatalog, question, { ...context, company: "Other" })?.general).toBe(true);
  expect(resolve(bundledCatalog, { ...question, companies: bundledCatalog.companies })).toBeUndefined();
  const newer = catalog.parse({
    ...bundledCatalog, version: 2,
    questions: [question, { ...question, version: 2, title: "Revised prompt" }],
    formats: [...bundledCatalog.formats, { ...older.format, version: 2 }],
    rubrics: [...bundledCatalog.rubrics, { ...older.rubric, version: 2, criteria: [{ name: "New", expectation: "New evidence" }] }],
  });
  expect(resolve(newer, newer.questions[1])?.rubric.version).toBe(2);
  expect(older.rubric.version).toBe(1);
  expect(older.question.version).toBe(1);
  expect(mapResponses(older, { metric: "mae", checks: ["delay", "drift"] }).answer)
    .toMatch(/Mean absolute error[\s\S]+Feature drift, Label delay/);
});

test("company practice gets the most-specific rubric and Classic Dark diagram", async ({ page }) => {
  const company = { id: crypto.randomUUID(), name: "Tidepool", roles: [{
    id: crypto.randomUUID(), title: "Machine Learning Engineer", level: "Senior", location: "",
  }] };
  await page.addInitScript(company => {
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({ companies: [company], selected: company.id, attempts: [] }));
    localStorage.setItem("offerbound.preferences.v1", JSON.stringify({ appearance: "dark" }));
  }, company);
  await page.goto("/practice?company=" + company.id + "&role=" + company.roles[0].id);
  await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible();
  const filters = page.getByRole("button", { name: /^Filters/ });
  if (await filters.isVisible()) await filters.click();
  await page.getByLabel("Filter by type").selectOption("Machine Learning Design");
  await page.getByRole("button", { name: title, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Catalog criteria" })).toBeVisible();
  await expect(page.getByText("Forecast reliability", { exact: true })).toBeVisible();
  await expect(page.getByText("Forecast validity", { exact: true })).toHaveCount(0);
  await expect(page.getByText("TT", { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator(".drawing canvas.excalidraw__canvas.static")).toHaveCSS("filter", /invert/);
});

test("Machine Learning Design saves, reopens and evaluates the ordered format", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "Pointer drawing is exercised on desktop.");
  await page.goto("/practice");
  await connectSyntheticAgents(page);
  await page.reload();
  const requestAnswers: string[] = [];
  await page.route("**/local-assessment", route => {
    const { coach } = route.request().postDataJSON();
    requestAnswers.push(coach.answer);
    return route.fulfill({ json: { usage: {}, feedback: {
      verdict: "Insufficient evidence", relationship: "inconclusive", reason: "One route was discussed.",
      evidence: "", followUp: "What about the least-used routes?",
    } } });
  });
  const launch = page.getByRole("button", { name: title, exact: true });
  await launch.click();
  await expect(page.getByText("Machine Learning Design · Question v1")).toBeVisible();
  await expect(page.getByRole("heading", { name: "General criteria" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Submit answer", exact: true });
  await expect(submit).toBeDisabled();
  await page.getByLabel("Prediction target (required)").fill("Hourly passengers");
  await page.getByLabel("Primary metric (required)").selectOption("mae");
  await page.getByLabel("Training and serving plan (required)").fill("Use time windows and cache route forecasts.");
  await page.getByLabel("Label delay").check();
  await expect(submit).toBeDisabled();
  const canvas = page.locator(".drawing canvas.excalidraw__canvas.interactive");
  await canvas.scrollIntoViewIfNeeded();
  await canvas.click();
  await page.waitForTimeout(200);
  await page.keyboard.press("r");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * .35, box.y + 180);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .60, box.y + 245, { steps: 5 });
  await page.mouse.up();
  await expect(submit).toBeEnabled();

  const state = () => page.evaluate((): Plan => JSON.parse(localStorage.getItem("offerbound.plan.v2")!));
  const draft = (await state()).sessions![0];
  expect(draft.catalogResponses?.diagram).toContain('"type":"rectangle"');
  const [rectangle] = JSON.parse(String(draft.catalogResponses?.diagram)).elements;
  const busyDiagram = JSON.stringify({ elements: Array.from({ length: 40 }, (_, index) => ({
    ...rectangle, id: "rectangle-" + index, x: rectangle.x + index * 50,
  })) });
  const mapped = mapResponses(draft.question.catalog!, { ...draft.catalogResponses, diagram: busyDiagram });
  expect(mapped.answer).toContain("rectangle-39");
  expect(mapped.answer.length).toBeLessThan(8000);
  await page.getByRole("button", { name: "Back to questions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume " + title, exact: true })).toHaveCount(1);
  await expect(page.getByText("Other drafts (1)", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Resume " + title, exact: true }).click();
  await page.reload();
  await expect(canvas).toBeVisible();
  await expect(page.getByLabel("Prediction target (required)")).toHaveValue("Hourly passengers");
  await expect(page.getByLabel("Label delay")).toBeChecked();
  await expect(submit).toBeEnabled();
  expect((await state()).sessions![0].catalogResponses?.diagram).toEqual(draft.catalogResponses?.diagram);

  await canvas.click();
  await page.evaluate(rectangle => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", JSON.stringify({
      type: "excalidraw/clipboard",
      elements: [{ ...rectangle, id: "unsupported-frame", type: "magicframe", name: null }],
    }));
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, rectangle);
  const evaluate = page.getByRole("button", { name: "Evaluate answer", exact: true });
  await expect(page.getByRole("alert").filter({ hasText: "This diagram change could not be saved." })).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(evaluate).toBeDisabled();
  expect(requestAnswers).toHaveLength(0);
  expect((await state()).sessions![0].catalogResponses?.diagram).toEqual(draft.catalogResponses?.diagram);

  await page.getByRole("button", { name: "Restore saved diagram" }).click();
  await expect(submit).toBeEnabled();
  await expect(evaluate).toBeEnabled();
  await evaluate.click();
  await expect.poll(async () => (await state()).sessions![0].evaluations[0]?.complete).toBe(true);
  expect(requestAnswers).toHaveLength(2);
  for (const answer of requestAnswers) {
    expect(answer).toContain("Mean absolute error");
    expect(answer).toContain("Label delay");
    expect(answer).toContain('"type":"rectangle"');
    expect(answer).not.toContain("versionNonce");
  }
  await submit.click();
  await expect(page.getByText("Practice history (1)")).toBeVisible();
  const saved = await state();
  const restored = inspect(project(saved, { drafts: [], versions: [] }).data).data.sessions![0];
  expect(restored.question.catalog).toEqual(draft.question.catalog);
  expect(restored.catalogResponses).toEqual(draft.catalogResponses);
  expect(restored.evaluations?.[0].rubric).toBe(1);
  const editedBackup = project(saved, { drafts: [], versions: [] }).data;
  const diagram = JSON.parse(String(editedBackup.sessions![0].catalogResponses?.diagram));
  editedBackup.sessions![0].catalogResponses!.diagram = JSON.stringify({ ...diagram, appState: {} });
  expect(() => inspect(editedBackup)).toThrow(/Choose a complete export with its original versions/);
  const wrongFormat = project(saved, { drafts: [], versions: [] }).data;
  wrongFormat.sessions![0].question.catalog!.format.version++;
  expect(() => inspect(wrongFormat)).toThrow(/Invalid or unknown records/);
  const wrongRubric = project(saved, { drafts: [], versions: [] }).data;
  wrongRubric.sessions![0].question.catalog!.rubric = bundledCatalog.rubrics[1];
  expect(() => inspect(wrongRubric)).toThrow(/Invalid or unknown records/);
});

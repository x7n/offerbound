import { expectControlEdge } from "./controlEdge";
import { connectSyntheticAgents, manageConnections, setDefault, switchToClaude } from "./profiles";
import { emptyTemplate, experienceBlocks, profileMatcher, readTemplate } from "../resume/template";
import { test, expect, type Page } from "@playwright/test";
import { appendSection, sourceChecks, approvedText, localCompanies, type Resume } from "../resume/store";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { readResult } from "../resume/events";
import { clearRole, containsFact, roleBlocks, validateOutput, type Output, type ResumeRequest, type Task } from "../resume/protocol";

const first = "NORTHWIND | Engineer | 2020 - 2024\nBuilt tests.";
const second = "Moss Systems\nDesigned billing.";
const source = [
  "Sam Rivera",
  "sam@example.test",
  "SUMMARY",
  "Private summary",
  "EXPERIENCE",
  first,
  "",
  second,
  "",
  "CUSTOM",
  "Volunteer mentor",
].join("\n");
const story = {
  employer: "NORTHWIND",
  title: "Engineer",
  team: "",
  dates: "2020 - 2024",
  context: "",
  contribution: "Built tests.",
  outcome: "",
  excerpt: "Built tests.",
  wording: "Built tests.",
};
const selected = { kind: "import", text: first } as const;
test("a section rejects unrelated facts, unsupported metrics and extra fields", () => {
  const input: Task = {
    ...selected,
    text: first + "\n\nContoso\nCut costs by 40%.",
  };
  for (const patch of [
    { outcome: "Cut costs by 40%." },
    { employer: "Contoso" },
    { outcome: "Cut costs by 40%.", excerpt: input.text },
    { wording: "Saved 90%." },
    { wording: "Saved ９０%." },
    { excerpt: "Other" },
    { reasoning: "private" },
  ]) {
    expect(
      validateOutput(input, { stories: [{ ...story, ...patch }] }),
    ).toBeUndefined();
  }
  expect(validateOutput(input, { stories: [story] })).toBeTruthy();
  const claim = "Built 5 tests.";
  for (const wording of [
    "Built 5K tests.",
    "Built 5 million tests.",
    "Reduced costs by 5 percent.",
    "A 5-percent reduction.",
  ]) {
    expect(
      validateOutput(
        { ...selected, text: first.replace("Built tests.", claim) },
        {
          stories: [{ ...story, wording, excerpt: claim, contribution: claim }],
        },
      ),
    ).toBeUndefined();
  }
});

test("unseparated employers require a narrower role excerpt", () => {
  const pair = "Contoso\nDesigned billing.";
  const item = {
    ...story, employer: "Contoso", title: "", dates: "",
    contribution: "Designed billing.", excerpt: "Designed billing.",
    wording: "Designed billing.",
  };
  for (const text of [
    "Northwind\nBuilt tests.\n" + pair,
    "Northwind: Built tests. Contoso: Designed billing.",
    "Northwind - Built tests. Contoso - Designed billing.",
    "Northwind built tests. Contoso Designed billing.",
    "Northwind: Built tests.\nContoso: Designed billing.",
    "• Northwind: Built tests.\n• Contoso: Designed billing.",
    "Northwind\n- Built tests.\n- Contoso: Designed billing.",
  ]) {
    expect(clearRole(text)).toBe(false);
    for (const excerpt of [item.excerpt, text]) {
      expect(validateOutput({ ...selected, text }, {
        stories: [{ ...item, employer: "Northwind", excerpt }],
      })).toBeUndefined();
    }
  }
  expect(validateOutput({ ...selected, text: pair }, { stories: [item] })).toBeTruthy();
  for (const text of ["Contoso: Designed billing.", "Contoso：Designed billing."]) {
    expect(validateOutput({ ...selected, text }, { stories: [item] })).toBeUndefined();
    const manual = { ...item, proposal: "", approved: false };
    expect(sourceChecks({ text }).supports(manual, item)).toBe(true);
  }
});

test("imports without location only reuse roles without location", () => {
  const selection = first.replace("Engineer", "Engineer | London");
  const paris = { title: story.title, team: "", dates: story.dates, location: "Paris", stories: [] };
  const draft: Resume["draft"] = {
    template: emptyTemplate(), revision: 0, receipts: [], findings: [],
    companies: [{ employer: story.employer, roles: [paris] }],
  };
  appendSection(draft, { stories: [story, story] }, selection, sourceChecks({ text: selection }));
  expect(draft.companies).toHaveLength(1);
  const roles = draft.companies[0].roles;
  expect(roles).toHaveLength(2);
  expect(roles[0].stories).toHaveLength(0);
  expect(roles[1].location).toBeFalsy();
  expect(roles[1].stories).toHaveLength(2);
});

test("imported roles stay separate by source heading across requests", () => {
  const draft: Resume["draft"] = {
    template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [],
  };
  const paris = first.replace("Engineer", "Engineer | Paris");
  const london = first.replace("Engineer", "Engineer | London");
  const billing = "Designed billing.";
  const item = { ...story, contribution: billing, excerpt: billing, wording: billing };
  const blocks = [paris, london.replace(story.excerpt, billing), london];
  const original = blocks.join("\n\n");
  appendSection(draft, { stories: [story, item] }, blocks.slice(0, 2).join("\n\n"), sourceChecks({ text: original }));
  appendSection(draft, { stories: [story] }, london, sourceChecks({ text: original }));
  const roles = draft.companies[0].roles;
  expect(roles).toHaveLength(2);
  roles[0].location = "Paris";
  expect(roles[0].stories.map((s) => s.contribution)).toEqual(["Built tests."]);
  expect(roles[1].location).toBeFalsy();
  expect(roles[1].stories.map((s) => s.contribution)).toEqual([billing, "Built tests."]);
});

test("identical contributions need a citation that identifies one heading", () => {
  const paris = first.replace("Engineer", "Engineer | Paris");
  const london = first.replace("Engineer", "Engineer | London");
  const text = paris + "\n\n" + london;
  const input = { ...selected, text };
  const ambiguous = { stories: [story, story] };
  expect(validateOutput(input, ambiguous)).toBeUndefined();
  expect(validateOutput({ ...selected, text: paris + "\n\n" + paris }, ambiguous)).toBeTruthy();

  const record: Resume = {
    id: "test", source: { name: "Synthetic", text },
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [] },
  };
  expect(() => appendSection(record.draft, ambiguous, text, sourceChecks(record.source))).toThrow();
  expect(record.draft.companies).toHaveLength(0);
  const stories = [london, paris].map((excerpt) => ({ ...story, excerpt }));
  expect(validateOutput(input, { stories })).toBeTruthy();
  appendSection(record.draft, { stories }, text, sourceChecks(record.source));
  const roles = record.draft.companies[0].roles;
  expect(roles.map((role) => role.stories[0].origin?.block)).toEqual([london, paris]);
  roles[0].stories[0].approved = true;
  expect(approvedText(record)).toBe("Built tests.");
});

test("a numeric bullet after a role date remains independently citable", () => {
  const contribution = "10% improvement";
  const text = "NORTHWIND | Engineer | 2024\n- " + contribution;
  const item = { ...story, dates: "2024", contribution, excerpt: contribution, wording: contribution };
  const output = validateOutput({ ...selected, text }, { stories: [item] });
  if (!output || !("stories" in output)) throw Error("Valid numeric bullet rejected");
  const record: Resume = {
    id: "test", source: { name: "Synthetic", text },
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [] },
  };
  appendSection(record.draft, output, text, sourceChecks(record.source));
  record.draft.companies[0].roles[0].stories[0].approved = true;
  expect(approvedText(record)).toBe(contribution);
});

test("imported headings leave signed and numeric contributions independently citable", () => {
  for (const [heading, dates, newline, contribution] of [
    ["NORTHWIND | Engineer | ", "2024", "\n", "-10% churn"],
    ["NORTHWIND Engineer ", "2024", "\n", "-10% churn"],
    ["NORTHWIND | Engineer | ", "2024", "\r\n", "−10% churn"],
    ["NORTHWIND | Engineer | ", "2024", "\n", "－１０％ churn"],
    ["NORTHWIND | Engineer | ", "Q3", "\r\n", "500 users"],
  ]) {
    const text = heading + dates + newline + contribution;
    const source = { name: "Synthetic", text };
    for (const excerpt of [contribution, dates + newline + contribution, text]) {
      const item = { ...story, dates, contribution, excerpt, wording: contribution };
      const output = validateOutput({ ...selected, text }, { stories: [item] });
      if (!output || !("stories" in output)) throw Error("Valid contribution rejected");
      const record: Resume = {
        id: "test", source,
        draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [] },
      };
      appendSection(record.draft, output, text, sourceChecks(record.source));
      const saved = record.draft.companies[0].roles[0].stories[0];
      saved.approved = true;
      expect(approvedText(record)).toBe(contribution);
      const manual = { ...item, approved: true, proposal: "" };
      expect(sourceChecks(source).supports(manual, item)).toBe(false);
      const truncated = contribution.slice(1);
      const claim = { ...item, contribution: truncated, wording: truncated };
      expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
      expect(sourceChecks(source).supports({ ...manual, ...claim }, item)).toBe(false);
    }
  }
});

test("imported bullet evidence stays bound to the original role", () => {
  const excerpt = "- Built tests.\n- Saved 40%.";
  const block = "Northwind | Engineer | Platform | 2020 - 2024\n" + excerpt;
  const selection = block + "\n\nContoso\nSaved 60%.";
  const record: Resume = {
    id: "test", source: { name: "Synthetic", text: selection },
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [] },
  };
  const item = {
    ...story, employer: "Northwind", team: "Platform", excerpt,
    outcome: "Saved 40%.", wording: "Built tests. Saved 40%.",
  };
  const output = validateOutput({ ...selected, text: selection }, { stories: [item] });
  if (!output || !("stories" in output)) throw Error("Valid bullet excerpt rejected");
  appendSection(record.draft, output, selection, sourceChecks(record.source));
  const company = record.draft.companies[0];
  const role = company.roles[0];
  const proposal = role.stories[0];
  proposal.approved = true;
  expect(approvedText(record)).toBe(item.wording);
  for (const key of ["title", "team", "dates"] as const) {
    role[key] = "";
    expect(approvedText(record)).toBe("");
    role[key] = item[key];
  }
  company.employer = "Contoso";
  expect(approvedText(record)).toBe("");
  company.employer = item.employer;
  expect(sourceChecks(record.source).supports({ ...proposal, origin: undefined }, item)).toBe(false);
  Object.assign(proposal, {
    excerpt: "Saved 60%.", contribution: "Saved 60%.", wording: "Saved 60%.", outcome: "",
  });
  expect(sourceChecks(record.source).supports(proposal, item)).toBe(false);
  expect(approvedText(record)).toBe("");
});

test("separate facts cannot manufacture a magnitude or grouped quantity", () => {
  for (const [excerpt, outcome, wording] of [
    ["Built 5 services for a million users.", "million users", "Built 5 million users."],
    ["Built 5 services for a million users.", "million users", "Built a 5-million-user service."],
    ["Built 5 services for 500 users.", "500 users", "Built 5 500 users."],
  ]) {
    const item = { ...story, excerpt, contribution: "Built 5", outcome, wording };
    const text = first.replace("Built tests.", excerpt);
    expect(validateOutput({ ...selected, text }, { stories: [item] })).toBeUndefined();
    const manual = { ...item, excerpt: "", proposal: "", approved: true };
    const original = { name: "Synthetic", text };
    expect(sourceChecks(original).supports(manual, story)).toBe(false);
    expect(sourceChecks(original).supports({ ...manual, wording: "Built 5 services." }, story)).toBe(true);
  }
});

test("a percentage supports equivalent wording but a project count does not", () => {
  for (const contribution of ["Managed 5 projects.", "Saved 5%.", "Saved 5 percent."]) {
    const item = { ...story, contribution, wording: "A 5-percent saving.", excerpt: "", proposal: "", approved: true };
    expect(sourceChecks({ text: "" }).supports(item, story)).toBe(contribution !== "Managed 5 projects.");
  }
});

test("percentage points require evidence in the same unit", () => {
  const source = { name: "Synthetic", text: "" };
  for (const [contribution, points] of [
    ["Managed 5 projects.", false],
    ["Saved 5%.", false],
    ["Saved 5 percent.", false],
    ["Gained 5 percentage points.", true],
    ["A 5-percentage-point gain.", true],
    ["A 5-percentage-\npoint gain.", true],
  ] as const) {
    const item = { ...story, contribution, excerpt: "", proposal: "", approved: true };
    for (const wording of [
      "Raised conversion by 5 percentage points.",
      "A 5-percentage-point gain.",
      "A 5-percentage-\npoint gain.",
    ]) {
      expect(sourceChecks(source).supports({ ...item, wording }, story)).toBe(points);
    }
    if (points) {
      expect(sourceChecks(source).supports({ ...item, wording: "Saved 5%." }, story)).toBe(false);
    }
  }
});

test("hyphenated wording requires the full magnitude", () => {
  const wording = "Built a 5-million-user service.";
  for (const quantity of ["5", "5 million", "5-million"]) {
    const excerpt = "Built a service for " + quantity + " users.";
    const input = { ...selected, text: first.replace(story.excerpt, excerpt) };
    const item = { ...story, contribution: excerpt, excerpt, wording };
    const manual = { ...item, approved: true, proposal: "" };
    const original = { name: "Synthetic", text: input.text };
    expect(!!validateOutput(input, { stories: [item] })).toBe(quantity !== "5");
    expect(sourceChecks(original).supports(manual, story)).toBe(quantity !== "5");
  }
});

test("paragraph breaks keep role quantities and citations independent", () => {
  const left = "Northwind\nLed a team of 5";
  const right = "500 Global\nBuilt tests.";
  for (const gap of ["\n\n", "\r\n \t\r\n", "\n\u00a0\n", "\u2029"]) {
    const text = left + gap + right;
    expect(containsFact(text, left)).toBe(true);
    expect(containsFact(text, right)).toBe(true);
    expect(containsFact(left + gap + "million users", left)).toBe(true);
    const manual = {
      ...story, contribution: text, excerpt: text, proposal: "", approved: true,
      wording: "Led a team of 5500",
    };
    expect(sourceChecks({ text }).supports(manual, story)).toBe(false);
  }

  const selection = left + "\n\n" + right;
  const stories = [
    { ...story, employer: "Northwind", title: "", dates: "",
      contribution: "Led a team of 5", excerpt: "Led a team of 5", wording: "Led a team of 5" },
    { ...story, employer: "500 Global", title: "", dates: "" },
  ];
  const output = validateOutput({ ...selected, text: selection }, { stories });
  if (!output || !("stories" in output)) throw Error("Valid roles rejected");
  const record: Resume = {
    id: "test", source: { name: "Synthetic", text: selection },
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [] },
  };
  appendSection(record.draft, output, selection, sourceChecks(record.source));
  for (const company of record.draft.companies)
    company.roles[0].stories[0].approved = true;
  expect(approvedText(record)).toBe("Led a team of 5\n\nBuilt tests.");
});

test("a date range cannot separate an inline role from its contribution", () => {
  for (const dates of ["2020 - 2024", "2020 – 2024", "Dates: 2020 - 2024", "Dates：2020 - 2024"]) {
    const text = "Northwind | Engineer | " + dates + " Built tests.";
    const role = { employer: "Northwind", title: "Engineer", team: "", dates: "" };
    const claim = {
      ...story, ...role, excerpt: text, outcome: "2024", wording: "Built 2024 tests.",
    };
    expect(clearRole(text)).toBe(false);
    expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
    const saved = {
      ...claim, origin: { ...role, block: text }, proposal: claim.wording, approved: true,
    };
    const original = { name: "Synthetic", text };
    expect(sourceChecks(original).supports(saved, role)).toBe(false);
    expect(approvedText({
      id: "test", source: original,
      draft: {
        template: emptyTemplate(), revision: 0, receipts: [], findings: [],
        companies: [{ employer: role.employer, roles: [{ ...role, stories: [saved] }] }],
      },
    })).toBe("");
  }
  for (const dates of ["2020 - 2024", "2020 – 2024", "2020-2024", "2020-01–2024-06"]) {
    const text = "Northwind | Engineer | " + dates + "\nBuilt tests.";
    const valid = { ...story, employer: "Northwind", dates };
    expect(validateOutput({ ...selected, text }, { stories: [valid] })).toBeTruthy();
  }
});

test("a role date cannot supply a contribution, context or outcome metric", () => {
  for (const year of ["2024", "２０２４"]) {
    const dates = "2020 - " + year;
    const text = first.replace(story.dates, dates);
    const item = { ...story, dates, excerpt: text };
    const record: Resume = {
      id: "test", source: { name: "Synthetic", text },
      draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies: [] },
    };
    appendSection(record.draft, { stories: [item] }, text, sourceChecks(record.source));
    const proposal = record.draft.companies[0].roles[0].stories[0];
    proposal.approved = true;
    expect(approvedText(record)).toBe("Built tests.");
    for (const field of ["context", "contribution", "outcome"]) {
      const claim = { ...item, [field]: year, wording: "Built " + year + " tests." };
      expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
      Object.assign(proposal, claim);
      expect(sourceChecks(record.source).supports(proposal, item)).toBe(false);
      expect(approvedText(record)).toBe("");
    }
  }
});

test("a structural bullet cannot supply a signed imported fact", () => {
  for (const marker of ["-", "+"]) {
    for (const amount of ["$2 million", "4%", "20K€+"]) {
      const line = marker + " " + amount + " saved.";
      const text = first.replace("Built tests.", "- Built tests.") + "\n" + line;
      const checks = sourceChecks({ text });
      const item = { ...story, excerpt: text };
      for (const field of ["context", "contribution", "outcome"]) {
        const claim = { ...item, [field]: line, wording: marker + amount + " saved." };
        expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
        const role = { ...story, sourceBlock: text };
        const manual = { ...claim, approved: true, proposal: "" };
        expect(checks.supports(manual, role)).toBe(false);
        const saved = { ...manual, proposal: claim.wording, origin: { ...story, block: text } };
        expect(checks.supports(saved, role)).toBe(false);
      }
    }
  }
});

test("numbered list markers cannot support imported quantities", () => {
  for (const line of ["2. Built dashboards.", "  2)\tBuilt dashboards."]) {
    const text = first + "\n" + line;
    const checks = sourceChecks({ text });
    for (const field of ["context", "contribution", "outcome"]) {
      const claim = { ...story, [field]: line.trim(), excerpt: text, wording: "Built 2 dashboards." };
      expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
      const role = { ...story, sourceBlock: text };
      const saved = { ...claim, approved: true, proposal: claim.wording, origin: { ...story, block: text } };
      expect(checks.supports(saved, role)).toBe(false);
    }
  }
  for (const contribution of ["2.5 million users.", "2 dashboards built."]) {
    const text = first.replace(story.excerpt, contribution);
    const result = { stories: [{ ...story, contribution, excerpt: contribution, wording: contribution }] };
    expect(validateOutput({ ...selected, text }, result)).toEqual(result);
  }
});

test("arithmetic signs must match the cited occurrence in imported facts", () => {
  for (const signed of ["+ $5K", "＋ 5K€", "+\n$5K", "+ 4%"]) {
    const sum = "Managed $20K " + signed + ".";
    const text = first + "\n- " + sum;
    const checks = sourceChecks({ text });
    expect(containsFact(text, signed)).toBe(false);
    expect(checks.contains(signed)).toBe(false);
    expect(containsFact(text, sum)).toBe(true);
    for (const field of ["context", "contribution", "outcome"]) {
      const claim = { ...story, [field]: signed, excerpt: text, wording: signed };
      expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
      const role = { ...story, sourceBlock: text };
      const manual = { ...claim, approved: true, proposal: "" };
      expect(checks.supports(manual, role)).toBe(false);
      expect(checks.supports({ ...manual, proposal: signed, origin: { ...story, block: text } }, role)).toBe(false);
    }
    const repeated = text + "\n- Net change was " + signed + ".";
    expect(containsFact(repeated, signed)).toBe(true);
    const claim = { ...story, contribution: signed, excerpt: signed, wording: signed };
    expect(validateOutput({ ...selected, text: repeated }, { stories: [claim] })).toEqual({ stories: [claim] });
  }
});

test("manual citations accept only a genuine signed occurrence within the excerpt", () => {
  const contribution = "- $2 million net.";
  const text = first.replace(story.excerpt, contribution + "\n- " + contribution);
  for (const excerpt of [contribution, text]) {
    const result = { stories: [{ ...story, contribution, wording: contribution, excerpt }] };
    expect(validateOutput({ ...selected, text }, result)).toEqual(result);
  }
  const excerpt = text.split("\n").slice(0, 2).join("\n");
  const claim = { ...story, contribution, wording: contribution, excerpt };
  expect(validateOutput({ ...selected, text }, { stories: [claim] })).toBeUndefined();
});

test("independent numeric bullets cannot supply a range", () => {
  for (const [separator, value] of [["\n- ", "10%"], ["\r\n  -\t", "-10%"], ["\n-\u00a0", "+10%"]]) {
    const contribution = "- Managed 5" + separator + value + " savings";
    const text = first.replace(story.excerpt, contribution);
    const wording = "5-" + value + " savings";
    const item = { ...story, contribution, excerpt: contribution, wording };
    expect(containsFact(text, "Managed 5")).toBe(true);
    expect(containsFact(text, value + " savings")).toBe(true);
    expect(validateOutput({ ...selected, text }, { stories: [item] })).toBeUndefined();
    const manual = { ...item, approved: true, proposal: "" };
    const source = { name: "Synthetic", text };
    expect(sourceChecks(source).supports(manual, story)).toBe(false);
    expect(sourceChecks(source).supports({ ...manual, wording: value + " savings" }, story)).toBe(true);
  }
});

test("a single wrap on either side of a range separator preserves both endpoints", () => {
  for (const range of ["5-\n10%", "5\n-10%", "5 –\r\n 10%", "5\u2028  – 10%"]) {
    const contribution = "Improved throughput by " + range + ".";
    const source = { name: "Synthetic", text: contribution };
    const item = { ...story, contribution, excerpt: contribution, approved: true, proposal: "" };
    for (const wording of ["5", "10%", "-10%"]) {
      expect(containsFact(contribution, wording)).toBe(false);
      expect(sourceChecks(source).supports({ ...item, wording }, story)).toBe(false);
    }
    const wording = range.includes("–") ? "5–10%" : "5-10%";
    expect(sourceChecks(source).supports({ ...item, wording }, story)).toBe(true);
  }
  expect(containsFact("5-\n\n10%", "10%")).toBe(true);
  expect(containsFact("5\r\n \r\n-10%", "-10%")).toBe(true);
  expect(containsFact("5\n-\n10%", "10%")).toBe(true);
});

test("line wraps preserve quantities within a single fact", () => {
  for (const [wrapped, whole] of [
    ["5\nmillion", "5 million"],
    ["5-\nmillion", "5 million"],
    ["5-\n10%", "5-10%"], ["5\n-10%", "5-10%"],
    ["5-percentage-\npoint", "5 percentage points"],
    ["5‑\npercentage‑\r\n  points", "5-percentage-point"],
    ["5\r\n  %", "5%"],
    ["5\n  500", "5500"],
  ]) {
    const excerpt = "Built 5 services.";
    const input = { ...selected, text: first.replace(story.excerpt, excerpt) };
    const claim = { ...story, excerpt, contribution: excerpt, wording: "Built " + wrapped + " services." };
    expect(validateOutput(input, { stories: [claim] })).toBeUndefined();
    const manual = { ...claim, approved: true, proposal: "" };
    expect(sourceChecks({ text: input.text }).supports(manual, story)).toBe(false);

    const original = { name: "Synthetic", text: "Built " + wrapped + " services." };
    const citation = { ...manual, excerpt: "Built 5", contribution: "Built 5", wording: "Built 5" };
    expect(sourceChecks(original).supports(citation, story)).toBe(false);
    expect(sourceChecks(original).supports({
      ...manual, excerpt: original.text, contribution: original.text,
      wording: "Built " + whole + " services.",
    }, story)).toBe(true);
  }
});

test("a pipe in manual prose cannot split a wrapped quantity", () => {
  const source = { name: "Synthetic", text: "Results | Served 1\n500 users." };
  const manual = {
    ...story, approved: true, proposal: "", contribution: "Served 1\n500 users.",
    excerpt: source.text, wording: "Served 1500 users.",
  };
  expect(sourceChecks(source).supports(manual, story)).toBe(true);
  for (const excerpt of ["500 users.", source.text]) {
    const claim = { ...manual, excerpt, contribution: "500 users.", wording: "Served 500 users." };
    expect(sourceChecks(source).supports(claim, story)).toBe(false);
    expect(approvedText({
      id: "test", source,
      draft: {
        template: emptyTemplate(), revision: 0, receipts: [], findings: [],
        companies: [{ employer: story.employer, roles: [{ ...story, stories: [claim] }] }],
      },
    })).toBe("");
  }
});

test("manual citations preserve complete quantities despite surrounding sections", () => {
  const original = {
    name: "Synthetic",
    text: "EXPERIENCE\nNorthwind\nServed 1 500 users.\nEDUCATION",
  };
  const manual = {
    ...story, proposal: "", approved: true,
    contribution: "Served 1 500 users.", excerpt: "Served 1 500 users.",
    wording: "Served 1 500 users.",
  };
  expect(sourceChecks(original).supports(manual, story)).toBe(true);
  for (const excerpt of ["500 users.", manual.excerpt]) {
    expect(sourceChecks(original).supports({
      ...manual, excerpt, contribution: "500 users.", wording: "Served 500 users.",
    }, story)).toBe(false);
  }
});

test("editing a proposal cannot combine evidence from separate roles", () => {
  for (const text of [
    first + "\n\nContoso\nSaved 40%.",
    first + "\nContoso | Engineer\nSaved 40%.",
    "NORTHWIND: Built tests. Contoso: Saved 40%.",
  ]) {
    const original = { name: "Synthetic", text };
    const edited = {
      ...story, proposal: story.wording, approved: true,
      origin: { ...story, block: first },
      excerpt: text, outcome: "Saved 40%.", wording: "Built tests. Saved 40%.",
    };
    expect(sourceChecks(original).supports(edited, story)).toBe(false);
    expect(approvedText({
      id: "test", source: original,
      draft: {
        template: emptyTemplate(), revision: 0, receipts: [], findings: [],
        companies: [{ employer: story.employer, roles: [{ ...story, stories: [edited] }] }],
      },
    })).toBe("");
  }
});

test("grouping marks and range spacing preserve the complete value", () => {
  for (const [quantity, wording] of [
    ["1'500", "1500"], ["1’500", "1 500"], ["5-10%", "5 - 10%"],
    ["-10%", "-10%"], ["5-percent-10-percent", "5%-10%"],
  ]) {
    const contribution = "Reached " + quantity + ".";
    const item = { ...story, contribution, excerpt: contribution, wording: "Reached " + wording + "." };
    const text = first.replace(story.excerpt, contribution);
    expect(validateOutput({ ...selected, text }, { stories: [item] })).toBeTruthy();
  }
});

test("a clipped word cannot create a new magnitude in a citation", () => {
  const contribution = "Managed 5 k";
  const wording = "Managed 5K accounts.";
  const excerpt = "Managed 5 key accounts.";
  const item = { ...story, contribution, wording, excerpt };
  const text = first.replace(story.excerpt, excerpt);
  const task = { ...selected, text };
  for (const quote of [excerpt, contribution]) {
    const claim = { ...item, excerpt: quote };
    expect(validateOutput(task, { stories: [claim] })).toBeUndefined();
    expect(sourceChecks({ text }).supports({
      ...claim, approved: true, proposal: "",
    }, story)).toBe(false);
  }
  const genuine = "Managed 5 k accounts.";
  expect(containsFact(excerpt + " " + genuine, contribution)).toBe(true);
  expect(validateOutput({ ...task, text: first.replace(story.excerpt, genuine) }, {
    stories: [{ ...item, excerpt: genuine }],
  })).toBeTruthy();
});

test("approved text checks each story and scopes repeated blocks to its original", () => {
  const block = first.replace("Built tests.", "- Built tests.\n- Saved 3");
  const approved = { ...story, approved: true, proposal: "" };
  const saved = { ...approved, contribution: "Saved 3", excerpt: "Saved 3", wording: "Saved 3" };
  const missing = { ...approved, contribution: "Built apps.", excerpt: "Built apps.", wording: "Built apps." };
  const draft = {
    template: emptyTemplate(), revision: 0, receipts: [], findings: [],
    companies: [{ employer: story.employer, roles: [{ ...story, sourceBlock: block, stories: [approved, missing, saved] }] }],
  };
  const read = (text: string) => approvedText({ id: "test", source: { name: "Synthetic", text }, draft });
  expect(read(block)).toBe("Built tests.\n\nSaved 3");
  expect(read(block + "\n  million dollars.")).toBe("");
  expect(read(block)).toBe("Built tests.\n\nSaved 3");
});

test("only complete source metrics support imports, approvals and exports", () => {
  for (const [metric, truncated] of [
    ["≤ − 4%", "4%"], ["20K€+", "20K€"], ["20K€＋", "20K€"],
    ["− 2 million €", "2 million €"], ["≤ − 2 million €", "− 2 million €"],
    ["≥$2 million", "$2 million"], ["≥$2 million", "2 million"],
    ["<= € 5K", "€ 5K"], ["−£3M", "£3M"], ["$-2", "-2"],
    ["$2-$5", "$5"], ["2€-5€", "2€"], ["≈ 2 million €", "≈ 2 million"],
    ["≥99.9%", "99.9%"], ["<= 5K", "5K"], ["≈ 5-10%", "5-10%"],
    ["＞＝－１５％", "－１５％"], ["~20+", "20+"],
    ["20+", "20"], ["２０＋", "２０"], ["5K＋", "5K"], ["20%+", "20%"],
    ["5 million+", "5 million"], ["5+ million", "5+"], ["10-20+", "10-20"],
    ["5-10%", "-10%"], ["5-10%", "5"], ["5-10%", "510%"],
    ["5%-10%", "-10%"], ["5–10%", "10%"], ["-5--1%", "-1%"],
    ["-10%", "10%"], ["−10%", "10%"],
    ["1'500", "500"], ["1’500", "500"], ["1’500", "1"],
    ["1'500'000", "1'500"], ["1’500.25%", "500.25%"],
    ["1 percentage point", "1"], ["5 percentage points", "5 percent"],
    ["5-percentage-point", "5"], ["5‑percentage‑points", "5"],
    ["5 percentage-point", "5"], ["5-percentage points", "5"],
    ["5 percent", "5"], ["5-percent", "5"], ["5‑percent", "5"],
    ["5 per cent", "5"], ["5 PERCENT", "5"],
    ["5-million", "5"], ["5‐thousand", "5"], ["5‑billion", "5"],
    ["1 500", "500"], ["1\u00a0500", "500"], ["1\u202f500", "500"],
    ["1 500 000", "1 500"], ["1 500.25%", "500.25%"],
    ["１５%", "５%"], ["١ ٥٠٠", "٥٠٠"], ["९.५%", "५%"],
    ["١٢٫٥٪", "٥٪"], ["１２．５％", "５％"],
    ["١٬٥٠٠", "٥٠٠"], ["１，５００", "５００"],
    ["٫٥٪", "٥٪"], ["．５％", "５％"],
    ["－１５％", "１５％"], ["＋１５％", "１５％"],
    ["15%", "5%"], [".5%", "5%"], ["-15%", "15%"],
    ["5\u00a0million", "5"], ["15\u202f%", "15"], ["15\u00a0%", "15"],
    ["+15%", "15%"], ["−.5%", ".5%"], ["-.5%", "5%"],
  ]) {
    expect(containsFact(metric, truncated)).toBe(false);
    const excerpt = "Built tests. Saved " + metric + ".";
    const original = { name: "Synthetic", text: first.replace("Built tests.", excerpt) };
    const input = { ...selected, text: original.text };
    const item = { ...story, excerpt, outcome: metric, wording: "Saved " + metric + "." };
    expect(validateOutput(input, { stories: [item] })).toBeTruthy();
    for (const patch of [
      {},
      { outcome: truncated },
      { context: truncated },
      { contribution: truncated },
      { excerpt: truncated, contribution: truncated, outcome: "" },
      { outcome: metric.slice(0, -1), wording: "Saved " + metric.slice(0, -1) + "." },
    ]) {
      const claim = { ...item, wording: "Saved " + truncated + ".", ...patch };
      expect(validateOutput(input, { stories: [claim] })).toBeUndefined();
      const draftStory = {
        ...claim, approved: true, proposal: claim.wording,
        origin: { ...story, block: original.text },
      };
      expect(sourceChecks(original).supports(draftStory, story)).toBe(false);
      expect(approvedText({
        id: "test", source: original,
        draft: {
          template: emptyTemplate(), revision: 0, receipts: [], findings: [],
          companies: [{ employer: story.employer, roles: [{ ...story, stories: [draftStory] }] }],
        },
      })).toBe("");
    }
  }
});

async function start(page: Page, connected = false, original = source) {
  if (connected) {
    await page.goto("/experience");
    await connectSyntheticAgents(page);
  }
  await page.goto("/experience");
  if (connected) await page.getByText("Scan options and limits").click();
  if (connected) await page.getByLabel("Keep everything local").check();
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await page.getByLabel("Paste resume").fill(original);
  await page.getByText("Scan text").press("Enter");
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
}
test("keyboard entry focuses each Experience view once", async ({ page }) => {
  await page.goto("/");
  const today = page.getByRole("heading", { name: "Today" });
  const enter = page.getByRole("link", { name: "Resume", exact: true });
  const importer = page.getByRole("heading", { name: "Import a resume" });
  const studio = page.getByRole("heading", { level: 1 });
  await expect(today).toBeVisible();
  await enter.press("Enter");
  await expect(importer).toBeFocused();
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await page.getByLabel("Paste resume").fill(source);
  await page.getByText("Scan text").press("Enter");
  await expect(studio).toBeFocused();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Import another resume").press("Enter");
  await expect(importer).toBeFocused();
  await page.getByText("Back to library").press("Enter");
  await expect(studio).toBeFocused();
  await page.getByRole("link", { name: "Today" }).press("Enter");
  await expect(today).toBeVisible();
  await enter.press("Enter");
  await expect(studio).toBeFocused();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Edit profile").press("Enter");
  const contact = page.getByLabel("Email", { exact: true });
  await contact.fill("Local note");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await expect(contact).toBeFocused();
});

test("both settings links keep Experience open", async ({ page }) => {
  await page.goto("/experience");
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  const paste = page.getByLabel("Paste resume");
  await paste.fill(source);
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goBack();
  await expect(paste).toHaveValue(source);
  await page.getByText("Scan text").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.locator(".requests").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goBack();
  expect(page.context().pages()).toHaveLength(1);
  await expect(page.getByText(/Show original resume/)).toBeVisible();
});

test("unsupported and scanned imports fall back to paste, TXT survives reload byte for byte", async ({
  page,
}) => {
  await page.goto("/agents");
  await page.getByLabel("Appearance").selectOption(test.info().project.name === "mobile" ? "dark" : "light");
  await page.goto("/experience");
  await page.getByText("Paste text", { exact: true }).click();
  const paste = page.getByLabel("Paste resume");
  await expect(paste).toHaveAttribute("placeholder", "Paste resume text here");
  await expect(paste).toHaveCSS("text-align", "left");
  await expectControlEdge(paste);
  await page.getByText("Upload file", { exact: true }).click();
  await expect(page.getByText("PDF, Word (.docx), Markdown or TXT")).toBeVisible();
  const upload = page.locator("input[type=file]");
  await upload.setInputFiles({
    name: "old.doc",
    mimeType: "application/msword",
    buffer: Buffer.from("x"),
  });
  await expect(page.locator("main [role=alert]")).toContainText("paste text");
  await upload.setInputFiles({
    name: "empty.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\n%%EOF"),
  });
  await expect(page.locator("main [role=alert]")).toContainText("Scans");
  await page.getByText("Remove attachment").click();
  const original = Buffer.from(source.replaceAll("\n", "\r\n"));
  await upload.setInputFiles({
    name: "source.txt",
    mimeType: "text/plain",
    buffer: original,
  });
  await expect(
    page.getByRole("tab", { name: "Original" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Original" }).click();
  await expect(page.locator(".source").first()).toHaveText(source);
  const file = page.waitForEvent("download");
  await page.getByText("Download original").click();
  expect(await readFile(await (await file).path())).toEqual(original);
});

test("paste fallback retains the scanned file and excludes reference contact", async ({ page }) => {
  await page.goto("/experience");
  const buffer = Buffer.from("%PDF-1.7\n%%EOF");
  await page.locator("input[type=file]").setInputFiles({
    name: "scan.pdf", mimeType: "application/pdf", buffer,
  });
  await expect(page.getByText(/scan\.pdf/)).toBeVisible();
  const paste = "Sam Rivera\nReferences\nref@example.test";
  await page.getByLabel("Paste resume").fill(paste);
  await page.getByText("Scan text", { exact: true }).click();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Original" }).click();
  await expect(page.locator(".source").first()).toHaveText(paste);
  await page.getByRole("tab", { name: "Structured" }).click();
  await page.getByRole("button", { name: "Edit Email", exact: true }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("");
  await page.getByRole("tab", { name: "Original" }).click();
  const file = page.waitForEvent("download");
  await page.getByText("Download original").click();
  expect(await readFile(await (await file).path())).toEqual(buffer);
});

async function checkHinges(page: Page) {
  const gaps = await page.locator(".folder-body").evaluate(async (body) => {
    const cards = Array.from(body.querySelectorAll<HTMLElement>(".fold-sheet > .card"));
    const corners = cards.map((card) => {
      const style = getComputedStyle(card);
      return ["top", "bottom"].flatMap((y) =>
        ["left", "right"].map((x) => {
          const point = document.createElement("span");
          point.style.cssText = "position:absolute;width:0;height:0";
          point.style.setProperty(x, "-" + style.getPropertyValue("border-" + x + "-width"));
          point.style.setProperty(y, "-" + style.getPropertyValue("border-" + y + "-width"));
          card.append(point);
          return point;
        }),
      );
    });
    const samples: number[] = [];
    while (body.hasAttribute("data-folding")) {
      const slopes = cards.map((c) => new DOMMatrix(getComputedStyle(c).transform).m23);
      if (slopes[0] < -0.01 && slopes[1] > 0.01 && cards[0].offsetHeight !== cards[1].offsetHeight) {
        for (let i = 1; i < cards.length; i++) {
          for (const side of [0, 1]) {
            const a = corners[i - 1][side + 2].getBoundingClientRect();
            const b = corners[i][side].getBoundingClientRect();
            samples.push(Math.hypot(a.x - b.x, a.y - b.y));
          }
        }
      }
      await new Promise(requestAnimationFrame);
    }
    corners.flat().forEach((point) => point.remove());
    return samples;
  });
  expect(gaps.length).toBeGreaterThan(0);
  expect(Math.max(...gaps)).toBeLessThan(1);
}

test("manual approval, reapproval, keyboard folds, history and reduced motion", async ({
  page,
}, info) => {
  await start(page, false, "EXPERIENCE\nNorthwind\nBuilt tests.");
  const text = (s: string) => page.getByText(s, { exact: true });
  await text("Add company").press("Enter");
  await text("Edit role").click();
  await page.getByLabel("Company", { exact: true }).fill("NORTHWIND");
  await page.getByLabel("Role title").fill("Engineer");
  await text("Done editing").click();
  await text("Add story").click();
  await text("Write it yourself").click();
  await page.getByLabel("Story",{exact:true}).fill("Built tests.");
  await text("Save story").click();
  await text("Edit story").click();
  await page.getByLabel("Contribution").fill("Built tests.");
  const wording = page.getByLabel("Resume wording");
  const approval = page.getByLabel(/verified the facts/);
  await wording.fill("Saved ９０%.");
  await expect(approval).toBeDisabled();
  await wording.fill("Built tests.");
  await expect(approval).toBeEnabled();
  const citation = page.getByLabel("Source excerpt");
  await citation.fill("Built tests elsewhere.");
  await expect(approval).toBeDisabled();
  await citation.fill("Built tests.");
  await expect(approval).toBeEnabled();
  await text("Done editing").click();
  await page.getByLabel(/verified the facts/).check();
  const file = page.waitForEvent("download");
  await text("Export TXT").click();
  expect(await readFile(await (await file).path(), "utf8")).toBe(
    "Built tests.",
  );
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  const head = page.locator(".company-head");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await head.press("Enter");
  await checkHinges(page);
  await head.press("Space");
  await checkHinges(page);
  await head.press("Enter");
  await expect(page.locator("[data-folding=true]")).toHaveCount(0);
  await expect(head).toBeFocused();
  await text("Edit role").click();
  await page.getByLabel("Team", { exact: true }).fill("Platform");
  await expect(text("Export TXT")).toBeDisabled();
  await text("Done editing").click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await head.press("Space");
  await expect(page.locator(".folder-body")).toBeHidden();
  await head.press("Space");
  await expect(page.locator("[data-folding=true]")).toHaveCount(0);
  await page.getByText("Approved text history (1)").click();
  await expect(page.locator("details .source").last()).toHaveText(
    "Built tests.",
  );
  await page.screenshot({
    path: info.outputPath("resume.png"),
    fullPage: true,
  });
  await page.addStyleTag({ content: "html {font-size:200%}" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

function completed(feedback: Output) {
  const data = { feedback, usage: { input: 0 } };
  return {
    contentType: "application/x-ndjson",
    body: JSON.stringify({ type: "started" }) + "\n" +
      JSON.stringify({ type: "complete", data }) + "\n",
  };
}

test("the browser rejects a plain JSON success instead of a resume stream", async () => {
  const response = Response.json({ feedback: { stories: [story] }, usage: {} });
  await expect(readResult(response, () => {})).rejects.toThrow();
});

test("piped contributions and dated titles keep their original role boundaries", () => {
  for (const newline of ["\n", "\r\n"]) {
    for (const marker of ["- ", "• ", "1. "]) {
      const contribution = "Built tests | Saved 20%";
      const engineering = "Acme | Engineer" + newline + marker + contribution;
      const sales = ["Contoso", "Manager | 2022 - Present", "Led sales."].join(newline);
      const text = engineering + newline + sales;
      const original = "EXPERIENCE" + newline + text;
      expect(experienceBlocks(original)).toEqual([engineering, sales]);
      expect(roleBlocks(text)).toEqual([engineering, sales]);
      const record: Resume = {
        id: "test", source: { name: "Synthetic", text: original },
        draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [],
          companies: localCompanies(original) },
      };
      expect(record.draft.companies).toMatchObject([
        { employer: "Acme", roles: [{ title: "Engineer", stories: [{ contribution }] }] },
        { employer: "Contoso", roles: [{ title: "Manager", dates: "2022 - Present" }] },
      ]);
      const stories = [
        { ...story, employer: "Acme", dates: "", contribution, wording: contribution, excerpt: contribution },
        { ...story, employer: "Contoso", title: "Manager", dates: "2022 - Present",
          contribution: "Led sales.", wording: "Led sales.", excerpt: "Led sales." },
      ];
      expect(validateOutput({ ...selected, text }, { stories })).toEqual({ stories });
      appendSection(record.draft, { stories }, text, sourceChecks({ text: original }));
      for (const company of record.draft.companies) {
        const proposal = company.roles[0].stories[0];
        expect(proposal.origin?.employer).toBe(company.employer);
        proposal.approved = true;
      }
      expect(approvedText(record)).toBe(contribution + "\n\nLed sales.");
    }
  }
  const separate = "Contoso | Manager | 2022 - Present\nLed sales.";
  expect(roleBlocks(first + "\n" + separate)).toEqual([first, separate]);
});

async function expectLiveBeam(page: Page) {
  await expect(page.locator(".live article").last()).toHaveCSS("animation-name", "beam");
  const beams = await page.locator(".studio .running").evaluateAll((nodes) =>
    nodes.filter((node) => getComputedStyle(node).animationName === "beam").length,
  );
  expect(beams).toBe(1);
}

for (const provider of ["claude", "codex"]) {
  test(provider + " shows temporary resume progress until NDJSON completion", async ({ page }) => {
    const contribution = "Built tests | Saved 20%";
    const block = "Acme | Engineer\n- " + contribution;
    await start(page, true, "EXPERIENCE\n" + block);
    const stream = await page.evaluateHandle(() => {
      const fetch = window.fetch;
      let controller: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
      window.fetch = async (input, init) => {
        if (input !== "/local-resume") return fetch(input, init);
        if (new Headers(init?.headers).get("Accept") !== "application/x-ndjson") throw Error();
        return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
      };
      return controller!;
    });
    if (provider === "claude") await switchToClaude(page);
    await page.getByText("Choose experience excerpts").click();
    await page.locator(".requests").getByRole("checkbox").check();
    await page.getByText("Preview requests").click();
    await page.getByText("Approve and send").click();
    const live = page.getByLabel("Draft in progress");
    await stream.evaluate((controller, provider) => {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode('{"type":"started"}\n'));
      if (provider === "claude") {
        controller.enqueue(encoder.encode('{"type":"story","index":0,'));
        controller.enqueue(encoder.encode('"fields":{"wording":"Temporary suggestion"}}\n'));
      }
    }, provider);
    await expect(live).toContainText(provider === "claude" ? "Temporary suggestion" : "Codex is working");
    await expectLiveBeam(page);
    if (provider === "claude") {
      await stream.evaluate((controller) => {
        const next = { type: "story", index: 1, fields: { wording: "Second draft" } };
        controller.enqueue(new TextEncoder().encode(JSON.stringify(next) + "\n"));
      });
      await expect(live.locator("article")).toHaveCount(2);
      await expectLiveBeam(page);
    }
    await expect(page.getByText(/Story 1 · Proposal/i)).toHaveCount(0);
    const item = { ...story, employer: "Acme", dates: "", contribution, excerpt: contribution, wording: "Final suggestion" };
    await stream.evaluate((controller, item) => {
      const data = { usage: {}, feedback: { stories: [item] } };
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ type: "complete", data }) + "\n"));
      controller.close();
    }, item);
    await expect(page.getByText(/Import complete/)).toBeVisible();
    await expect(live).toHaveCount(0);
    await page.locator(".company-head").click();
    await expect(page.getByText("Final suggestion")).toBeVisible();
    await expect(page.getByText("Temporary suggestion")).toHaveCount(0);
  });
}

test("manual previews expire only for tests of the chosen provider and engine", async ({
  page,
  context,
}) => {
  await start(page, true, "EXPERIENCE\n" + first);
  await switchToClaude(page);
  const destination = page.locator(".requests");
  await page.getByText("Choose experience excerpts").click();
  const excerpt = page.locator(".requests").getByRole("checkbox");
  await excerpt.check();
  const preview = page.getByText("Preview requests");
  const approve = page.getByText("Approve and send");
  await preview.click();
  await expect(approve).toBeVisible();

  const other = await context.newPage();
  await other.route("**/local-assessment", (route) =>
    route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    }),
  );
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Add another Claude Code").click();
  await other.getByLabel("Claude Code name").fill("Alternate");
  await other.getByLabel("Claude Code test model").selectOption("claude-haiku-5-5");
  await other.getByText("Connect Claude Code", { exact: true }).click();
  await expect(other.getByText("Test Alternate")).toBeVisible();
  await expect(approve).toBeVisible();

  await other.getByText("Test Claude Code", { exact: true }).click();
  await expect(preview).toBeEnabled();
  await expect(approve).toHaveCount(0);
  await expect(destination).toContainText("Claude Code · claude-sonnet-5-6");
  await expect(excerpt).toBeChecked();
  await preview.click();
  await expect(approve).toBeVisible();

  await other.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    const [latest] = plan.tests;
    plan.tests.unshift({ ...latest, id: crypto.randomUUID(), date: new Date(Date.now() + 1000).toISOString() });
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(preview).toBeEnabled();
  await expect(approve).toHaveCount(0);
  await expect(destination).toContainText("Claude Code · claude-sonnet-5-6");
  await expect(excerpt).toBeChecked();
});

test("replacing the last previewed connection requires fresh approval", async ({
  page,
  context,
}) => {
  await start(page, true, "EXPERIENCE\n" + first);
  await switchToClaude(page);
  const destination = page.locator(".requests");
  await page.getByText("Choose experience excerpts").click();
  await page.locator(".requests").getByRole("checkbox").check();
  const preview = page.getByText("Preview requests");
  const approve = page.getByText("Approve and send");
  await preview.click();
  await expect(approve).toBeVisible();

  const other = await context.newPage();
  await other.route("**/local-assessment", (route) =>
    route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    }),
  );
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Remove Claude Code").click();
  await expect(destination).toContainText("Choose a tested default");
  await expect(approve).toHaveCount(0);
  await other.getByLabel("Claude Code name").fill("Replacement");
  await other.getByText("Test and connect Claude Code", { exact: true }).click();
  await expect(other.getByText("Test Replacement")).toBeVisible();
  await setDefault(other, "Replacement", "claude-sonnet-5-6", "Claude Code");
  await expect(preview).toBeEnabled();
  await preview.click();
  await expect(approve).toBeVisible();

  await other.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    const replacement = plan.profiles.find((p: { provider: string }) => p.provider === "claude");
    replacement.id = crypto.randomUUID();
    replacement.name = "Another connection";
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(preview).toBeDisabled();
  await expect(destination).toContainText("Choose a tested default");
  await expect(approve).toHaveCount(0);
});

test("partial sections survive edits, cancellation and rejected output, then review incrementally", async ({
  page,
}) => {
  await start(page, true);
  const text = (s: string) => page.getByText(s, { exact: true });
  const calls: ResumeRequest[] = [];
  const claude = { provider: "claude", engine: "claude-sonnet-5-6" };
  const imports = [selected, { kind: "import", text: second }] as const;
  const reviews = (level: string): Task[] =>
    (["Scope", "Impact", "Overall"] as const).map((criterion) => ({
      kind: "review",
      role: "Engineer",
      level,
      criterion,
      version: "Resume review v1",
      text: [{
        role: "NORTHWIND · Engineer · 2020 - 2024", context: "", contribution: "Built tests.",
        outcome: "", wording: "Built tests for releases.",
      }],
    }));
  async function preview(model: string, tasks: readonly Task[]) {
    await text("Preview requests").click();
    await expect(text(model + " · " + tasks.length + " calls")).toBeVisible();
    const prompts = page.locator("pre.source");
    await expect(prompts).toHaveCount(tasks.length);
    for (const [index, task] of tasks.entries()) {
      const prompt = prompts.nth(index);
      await expect(prompt).toBeVisible();
      const payload = (await prompt.innerText()).split("\n").at(-1)!;
      expect(JSON.parse(payload)).toEqual(task);
    }
  }
  const model = "Claude Code · claude-sonnet-5-6";
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let finish!: () => void;
  const review = new Promise<void>((r) => (finish = r));
  await page.route("**/local-resume", async (route) => {
    const request: ResumeRequest = route.request().postDataJSON();
    calls.push(request);
    const { task } = request;
    if (calls.length === 2) await held;
    if (task.kind === "review" && task.criterion === "Impact") await review;
    await route.fulfill(completed(
      task.kind === "review"
        ? { finding: task.criterion + " finding", excerpt: "Built tests." }
        : { stories: [calls.length === 3 ? { ...story, wording: "Saved 90%." } : story] },
    ));
  });
  const dest = page.locator(".requests");
  await text("Choose experience excerpts").click();
  const checks = page.locator(".requests").getByRole("checkbox");
  await expect(checks).toHaveCount(2);
  await expect(checks.first()).not.toBeChecked();
  await checks.first().check();
  await preview("Codex · gpt-6.2-sol", [selected]);
  await switchToClaude(page);
  await expect(text("Approve and send")).toHaveCount(0);
  await checks.first().check();
  await checks.last().check();
  await preview(model, imports);
  expect(calls).toEqual([]);
  await text("Approve and send").click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls).toEqual(imports.map((task) => ({ ...claude, task })));
  const head = page.locator(".company-head");
  await head.click();
  await text("Edit story").click();
  const wording = page.getByLabel("Resume wording");
  await wording.fill("Built tests for releases.");
  await page.getByLabel(/verified the facts/).check();
  await page.getByLabel("Source excerpt").fill("Designed billing.");
  await expect(page.getByLabel(/verified the facts/)).toBeDisabled();
  const contribution = page.getByRole("textbox", { name: "Contribution", exact: true });
  await contribution.fill("Designed billing.");
  await wording.fill("Designed billing.");
  await expect(page.getByLabel(/verified the facts/)).toBeDisabled();
  await contribution.fill("Built tests.");
  await wording.fill("Built tests for releases.");
  await page.getByLabel("Source excerpt").fill(first + "\n\n" + second);
  const outcome = page.getByRole("textbox", { name: "Outcome", exact: true });
  await outcome.fill("Designed billing.");
  await expect(page.getByLabel(/verified the facts/)).toBeDisabled();
  await outcome.clear();
  await page.getByLabel("Source excerpt").fill("Built tests.");
  await expect(page.getByLabel(/verified the facts/)).toBeEnabled();
  await text("Cancel request").click();
  release();
  await expect(page.getByText(/Canceled. Sent text/)).toBeVisible();
  await expect(page.getByLabel("Draft in progress")).toHaveCount(0);
  await expect(wording).toHaveValue("Built tests for releases.");
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await expect(dest).toContainText("Default model · Claude Code");
  await text("Choose experience excerpts").click();
  await checks.first().check();
  await preview(model, [selected]);
  await text("Approve and send").click();
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(page.getByLabel("Draft in progress")).toHaveCount(0);
  expect(calls[2]).toEqual({ ...claude, task: selected });
  await expect(head).toContainText("1 story");
  await wording.fill("Built tests for releases.  \n");
  await expect(dest).toContainText("Default model · Claude Code");
  await text("Evaluate with runbook").click();
  await expect(dest).toContainText("Default model · Claude Code");
  await text("Extract stories").click();
  await expect(dest).toContainText("Default model · Claude Code");
  await text("Evaluate with runbook").click();
  await checks.first().check();
  await expect(text("Preview requests")).toBeDisabled();
  await page.getByLabel("Target role").fill("Engineer");
  await expect(text("Preview requests")).toBeDisabled();
  await page.getByLabel("Level", { exact: true }).fill("Staff");
  await preview(model, reviews("Staff"));
  await page.getByLabel("Level", { exact: true }).fill(" Principal ");
  await expect(text("Approve and send")).toHaveCount(0);
  await preview(model, reviews("Principal"));
  await text("Approve and send").click();
  await expect(text("Scope finding")).toBeVisible();
  await expectLiveBeam(page);
  await expect(text("Overall finding")).toHaveCount(0);
  await expect.poll(() => calls[4]?.task).toEqual(reviews("Principal")[1]);
  await wording.fill("Built automated tests.");
  finish();
  await expect(page.getByText(/Canceled. Sent text/)).toBeVisible();
  await expect(text("Scope finding")).toBeVisible();
  await expect(text("Impact finding")).toHaveCount(0);
  await expect(text("Overall finding")).toHaveCount(0);
  expect(calls.slice(3)).toEqual(
    reviews("Principal").slice(0, 2).map((task) => ({ ...claude, task })),
  );
  await expect(wording).toBeFocused();
  expect(JSON.stringify(calls)).not.toMatch(
    /sam@|SUMMARY|Volunteer|Private summary|automated/,
  );
  await expect(text("Saved in this browser")).toBeVisible();
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(text("Scope finding")).toBeVisible();
  await expect(text("Impact finding")).toHaveCount(0);
  await expect(text("Overall finding")).toHaveCount(0);
  const snapshots = page.locator("article details q + p.response");
  expect(await snapshots.allTextContents()).toEqual(
    ["NORTHWIND · Engineer · 2020 - 2024\nContribution: Built tests.\nDraft wording: Built tests for releases."],
  );
  await head.click();
  await expect(text("Built automated tests.")).toBeVisible();
  await expect(page.getByLabel(/verified the facts/)).toBeEnabled();
});

test("concurrent tabs preserve the unsaved draft through navigation", async ({
  page,
  context,
}) => {
  await start(page);
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Resume tools", { exact: true }).click();
  await other.getByText("Edit profile").click();
  await page.getByText("Add company").click();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await other.getByLabel("Email", { exact: true }).fill("Private local note");
  await expect(other.locator("main [role=alert]")).toContainText("Save failed");
  await other.getByRole("link", { name: "Today" }).click();
  await other.getByRole("link", { name: "Resume", exact: true }).click();
  await expect(other.getByText("Private local note")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("sam@example.test", { exact: true }),
  ).toBeVisible();
});

test("read text PDF and Word paragraphs locally without replacing the original", async ({
  page,
}) => {
  const doc = new JSZip();
  doc.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      ["Ada Moreno | ada@example.test | https://ada.test", "EXPERIENCE", "NORTHWIND", "Staff Engineer", "Jan 2023 - Present | Seattle, WA", "◆ Built tests.", "- Collaborated with", "the product manager", "Led the delivery.", "Engineer", "2020 - 2023", "▪ Improved testing."]
        .map((s) => "<w:p><w:r><w:t>" + s + "</w:t></w:r></w:p>")
        .join("") +
      "</w:body></w:document>",
  );
  function samplePdf(sidebar: boolean) {
    const content = "BT /F1 9 Tf 20 280 Td (Ada Moreno | ada@example.test | https://ada.test) Tj ET\n" +
      [
        "EXPERIENCE", "Harbor Labs", "Senior Engineer", "2020 - 2024", "- Built tests.",
        "- Led onboarding for", "the operations group", "- Migrated services to", "AWS across three regions",
        "- Built dashboards serving", "the analytics group", "Lead Engineer", "2024 - Present", "- Managed hiring.",
      ].map((line, i) => {
        const y = 260 - 15 * i;
        const side = ["SKILLS", "Java", "EDUCATION", "Coast College"][i] ?? "";
        const x = line.startsWith("AWS") || line === "the analytics group" ? 32 : 20;
        const row = "BT /F1 10 Tf " + x + " " + y + " Td (" + line + ") Tj ET";
        return sidebar ? row + " BT /F1 10 Tf 210 " + y + " Td (" + side + ") Tj ET" : row;
      }).join("\n");
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets = objects.map((obj, i) => {
      const position = pdf.length;
      pdf += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
      return String(position).padStart(10, "0") + " 00000 n \n";
    });
    const startXref = pdf.length;
    pdf +=
      "xref\n0 6\n0000000000 65535 f \n" +
      offsets.join("") +
      "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" +
      startXref +
      "\n%%EOF";
    return Buffer.from(pdf);
  }
  await page.goto("/experience");
  for (const [name, buffer] of [
    ["sample.pdf", samplePdf(true)],
    ["single.pdf", samplePdf(false)],
    ["sample.docx", await doc.generateAsync({ type: "nodebuffer" })],
  ] as const) {
    await page
      .locator("input[type=file]")
      .setInputFiles({ name, buffer, mimeType: "application/octet-stream" });
    await page.getByRole("tab", { name: "Original" }).click();
    await expect(page.locator(".source")).toContainText("Built tests.");
    if (name.endsWith(".docx"))
      expect(await page.locator(".source").textContent()).toContain(
        "NORTHWIND\nStaff Engineer",
      );
    await page.getByRole("tab", { name: "Structured" }).click();
    await expect(page.locator(".review-company")).toHaveCount(1);
    await expect(page.getByText("ada@example.test", { exact: true })).toBeVisible();
    await expect(page.getByText("https://ada.test", { exact: true })).toBeVisible();

    if(name.endsWith(".docx")) {
      await expect(page.locator(".review-role")).toHaveCount(2);
      await expect(page.locator(".review-role li")).toHaveCount(4);
      await expect(page.locator(".review-company")).toContainText("Collaborated with the product manager");
      await expect(page.getByText(/Seattle/).first()).toBeVisible();
    } else {
      await expect(page.locator(".review-company")).toContainText("Harbor Labs");
      await expect(page.locator(".review-role")).toHaveCount(2);
      await expect(page.locator(".review-role li")).toHaveCount(5);
      await expect(page.locator(".review-company")).toContainText("Built dashboards serving the analytics group");
      await expect(page.locator(".review-company")).toContainText("Led onboarding for the operations group");
      await expect(page.locator(".review-company")).toContainText("Migrated services to AWS across three regions");
      if (name === "sample.pdf") {
        await page.getByText("Skills",{exact:true}).first().click();
        await expect(page.getByText("Java",{exact:true})).toBeVisible();
      }
    }
    await page.getByRole("tab", { name: "Original" }).click();
    const file = page.waitForEvent("download");
    await page.getByText("Download original").click();
    expect(await readFile(await (await file).path())).toEqual(buffer);
    await page.getByText("Saved resumes", { exact: true }).click();
    await page.getByText("Import resume", { exact: true }).click();
  }
});

test("dropped Markdown fills the local template, blank uses the same fields", async ({
  page,
}, info) => {
  await page.goto("/experience");
  const text = (s: string) => page.getByText(s, { exact: true });
  const markdown = [
    "# Sam Rivera",
    "Email: sam@example.test",
    "Phone: +1 555 555 0101",
    "Location: Lake City",
    "Work authorization: Candidate wording only.",
    "Portfolio: https://example.test",
    "Pronouns: they/them",
    "## Summary",
    "Service operations",
    "## Skills",
    "Languages: Java",
    "## Education",
    "North University",
    "## Projects",
    "Built a library.",
    "## Experience",
    "Northwind",
    "Built tests.",
    "## Volunteering",
    "Local mentoring.",
  ].join("\n");
  await expect(text("Choose file and scan")).toBeVisible();
  await expect(text("Start a blank resume")).toHaveCount(1);
  await page.screenshot({
    path: info.outputPath("intake.png"),
    fullPage: true,
  });
  const dataTransfer = await page.evaluateHandle((value) => {
    const data = new DataTransfer();
    data.items.add(new File([value], "resume.md", { type: "text/markdown" }));
    return data;
  }, markdown);
  await page.getByRole("region", { name: "Resume input" }).dispatchEvent("drop", { dataTransfer });
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(text("Sam Rivera")).toBeVisible();
  await expect(text("Candidate wording only.")).toBeVisible();
  await expect(text("they/them")).toBeVisible();
  await expect(text("https://example.test")).toBeVisible();
  for (const [name, value] of [
    ["Summary", "Service operations"],
    ["Skills", "Java"],
    ["Education", "North University"],
    ["Other sections", "Built a library."],
  ]) {
    await text(name).first().click();
    await expect(text(value)).toBeVisible();
  }
  await expect(text("Built a library.")).toBeVisible();
  await page.getByText(/Show original resume/).click();
  expect(await page.locator(".intro .source").textContent()).toBe(markdown);
  await text("Import another resume").click();
  await text("Start a blank resume").press("Enter");
  await expect(page.getByText(/Show original resume/)).toHaveCount(0);
  await text("Edit profile").press("Enter");
  await expect(page.getByLabel("Full name")).toBeFocused();
  await page.getByLabel("Full name").fill("River Quinn");
  await page.getByLabel("Location", { exact: true }).fill("Lake City");
  await expect(page.getByLabel(/Work authorization/)).toHaveValue("");
  for (const url of ["https://one.example.test", "https://two.example.test"]) {
    await text("Add link").click();
    await page.getByLabel("Link label").last().fill("Site");
    await page.getByLabel("URL").last().fill(url);
  }
  await text("Done editing").click();
  await text("Add company").click();
  await text("Edit role").click();
  await page.getByLabel("Company", { exact: true }).fill("Harbor Labs");
  await page.getByLabel("Role title").fill("Engineer");
  await page.getByLabel("Role location").fill("Remote");
  await page.getByLabel("Start date").fill("2023");
  await page.getByLabel("Present", { exact: true }).check();
  await expect(page.getByLabel("End date")).toBeDisabled();
  await text("Done editing").click();
  for (const story of ["Built tests.", "Led reviews.", "Wrote docs."]) {
    await text("Add story").click();
    await text("Write it yourself").click();
    await page.getByLabel("Story",{exact:true}).fill(story);
    await text("Save story").click();
  }
  await text("Add role or team").click();
  await expect(text("Edit story")).toHaveCount(3);
  await expect(text("Edit role")).toHaveCount(2);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(text("Saved in this browser")).toBeVisible();
  await page.reload();
  await expect(text("River Quinn")).toBeVisible();
  await expect(text("https://two.example.test")).toBeVisible();
  await expect(page.locator(".company-head")).toContainText("2023 - Present");
  await page.screenshot({
    path: info.outputPath("template.png"),
    fullPage: true,
  });
  await page.getByLabel("Resume library").selectOption("1");
  await expect(text("Sam Rivera")).toBeVisible();
});

test("old free-form contact and companies survive a template edit", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(async () => {
    const req = indexedDB.open("offerbound-resumes");
    await new Promise<void>((resolve, reject) => {
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("drafts", "readwrite");
        const store = tx.objectStore("drafts");
        const keys = store.getAllKeys();
        keys.onsuccess = () =>
          store.put(
            {
              revision: 0,
              contact: "Line one\nLine two",
              findings: [],
              receipts: [],
              companies: [
                {
                  employer: "Older Company",
                  roles: [
                    {
                      title: "Engineer",
                      team: "Platform",
                      dates: "Jan 2020–Present",
                      stories: [],
                    },
                    {
                      title: "Designer",
                      team: "",
                      dates: "Feb. 2018-December 2019",
                      stories: [],
                    },
                    {
                      title: "Engineer",
                      team: "Platform",
                      dates: "2020-01 - 2022-06",
                      stories: [
                        {
                          context: "",
                          contribution: "Built tests.",
                          outcome: "",
                          excerpt: "",
                          proposal: "",
                          wording: "Built tests.",
                          approved: true,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            keys.result[0],
          );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });
  });
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".resume-field").filter({ hasText: "Line one" }).click();
  const note = page.getByRole("textbox", { name: "Contact details", exact: true });
  await expect(note).toHaveValue("Line one\nLine two");
  await note.selectText();
  await note.press("ArrowRight");
  await note.press("!");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Updated Name");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByText("Updated Name")).toBeVisible();
  await expect(page.getByText("Line one Line two!")).toHaveJSProperty("textContent", "Line one\nLine two!");
  await expect(page.locator(".company-head")).toContainText("Older Company");
  await page.locator(".company-head").click();
  const editRole = page.getByText("Edit role", { exact: true });
  await editRole.first().click();
  await expect(page.getByLabel("Start date")).toHaveValue("Jan 2020");
  await expect(page.getByLabel("Present", { exact: true })).toBeChecked();
  await expect(page.getByLabel("End date")).toBeDisabled();
  await page.getByText("Done editing").click();
  await expect(page.getByRole("heading", { name: "Engineer · Jan 2020–Present" })).toBeVisible();
  await editRole.nth(1).click();
  await expect(page.getByLabel("Start date")).toHaveValue("Feb. 2018");
  await expect(page.getByLabel("End date")).toHaveValue("December 2019");
  await page.getByText("Done editing").click();
  await editRole.last().click();
  await expect(page.getByLabel("Start date")).toHaveValue("2020-01");
  await expect(page.getByLabel("End date")).toHaveValue("2022-06");
  await expect(page.getByText("Export TXT")).toBeEnabled();
});

test("separate references and contact information from candidate fields and experience", async ({page})=>{
  await start(page,true,"Sam Rivera\nVisa: Tourist\nProfessional References\nEmail: ref@example.test\nEXPERIENCE\nHarbor Labs\nBuilt tests.\n\nContact Information\n123 Main Street");
  await page.getByText("Edit profile").click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Work authorization" })).toHaveValue("");
  await expect(page.getByRole("textbox",{name:"Value",exact:true})).toHaveValue("Tourist");
  await page.getByText("Choose experience excerpts").click();
  await expect(page.locator(".requests .choice")).toHaveText(["Harbor Labs Built tests."]);
});

test("delete affects one resume across tabs and preserves settings after reload", async ({ page, context }) => {
  await start(page, true, "Sam Rivera\nEXPERIENCE\nHarbor Labs\nBuilt tests.");
  const legacy = await page.evaluate(() => localStorage.getItem("offerbound.plan.v1"));
  await page.getByRole("link", { name: "Targets", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Where would you like to work?" })).toBeVisible();
  await page.getByRole("button", { name: "Add target" }).click();
  await page.getByLabel("Company name").fill("Cedar Beacon");
  await page.getByRole("button", { name: "Save target" }).click();
  await expect(page.getByRole("heading", { name: "Cedar Beacon" })).toBeVisible();
  const current = await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"));
  expect(JSON.parse(current!)).toMatchObject({
    connections: ["codex", "claude"],
    companies: [{ name: "Cedar Beacon" }],
  });
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Import another resume").click();
  await page.getByText("Start a blank resume").click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Delete resume")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/experience");
  await expect(other.getByText("Blank draft", {exact:true})).toBeVisible();
  const remove = page.getByText("Delete resume");
  await remove.click();
  await page.getByRole("button", {name:"Cancel",exact:true}).click();
  await expect(page.getByText("Blank draft", {exact:true})).toBeVisible();
  await remove.click();
  await page.getByText("Delete permanently").click();
  await expect(other.getByText("A resume was deleted in another tab.")).toBeVisible();
  await expect(page.getByText("Resume deleted from this browser.")).toBeVisible();
  for (const tab of [page, other]) {
    await expect(tab.getByText("Sam Rivera", {exact:true})).toBeVisible();
    await tab.reload();
    await tab.getByText("Resume tools", { exact: true }).click();
    await expect(tab.getByLabel("Resume library")).toHaveCount(0);
    await expect(tab.locator(".requests")).toBeVisible();
    expect(await tab.evaluate(() => localStorage.getItem("offerbound.plan.v1"))).toBe(legacy);
    expect(await tab.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBe(current);
    await expect(tab.getByText("Sam Rivera", {exact:true})).toBeVisible();
  }
});

test("headed and unheaded roles stay full width with long stories and original source", async ({page},info)=>{
  const long="Moved 12 services to a shared deployment platform. Worked with service owners to plan migration batches, validate rollbacks and document how each team could revert independently. Held weekly office hours for questions and wrote a field guide for each migration.";
  await page.goto("/experience");
  for(const [index,header] of ["# Sam Rivera\nsam@example.test | +1 555 555 0101\n## Career History\n### Staff Engineer at Harbor Labs\nRemote | Jan 2023 - Present","Harbor Labs | Staff Engineer | 2023 - Present"].entries()){
    const markdown=[header,"+ "+long,"Led testing.","## Education","Coast College","## Skills","SQL"].join("\n");
    await page.locator("input[type=file]").setInputFiles({name:"synthetic.md",mimeType:"text/markdown",buffer:Buffer.from(markdown)});
    await page.getByText("Resume tools", { exact: true }).click();
    const panels=page.locator(".component > summary strong");
    await expect(panels).toHaveText(["Profile","Skills","Experience","Education","Summary","Other sections"]);
    await page.locator(".company-head").click();
    await expect(page.getByText("Edit story")).toHaveCount(2);
    await expect(page.locator(".folder-body")).toContainText(long);
    if(!index) {
      await expect(page.getByText("sam@example.test",{exact:true})).toBeVisible();
      await expect(page.getByText("+1 555 555 0101",{exact:true})).toBeVisible();
    }
    await expect(page.locator("[data-folding]")).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await page.screenshot({path:info.outputPath("long-"+index+".png"),fullPage:true});
    await page.getByText(/Show original resume/).click();
    await expect(page.locator(".intro .source")).toHaveText(markdown);
    if(!index) await page.getByText("Import another resume").click();
  }
});

for (const mode of ["locally", "in another tab", "after navigating away"]) {
  test(`delete cancels a running request ${mode} and clears saved copies`,async({page, context})=>{
    const remote = mode !== "locally";
    await start(page,true);
    await page.locator(".company-head").click();
    await page.getByLabel(/verified the facts/).check();
    const download=page.waitForEvent("download");
    await page.getByText("Export TXT").click();
    await download;
    await expect(page.getByText("Saved in this browser")).toBeVisible();
    const deleting = remote ? await context.newPage() : page;
    if (remote) await deleting.goto("/experience");
    if (remote) await deleting.getByText("Resume tools", { exact: true }).click();
    await expect(deleting.getByText("Delete resume")).toBeVisible();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => release = resolve);
    await page.route("**/local-resume", async route => {
      calls++;
      await gate;
      await route.fulfill(completed({ stories: [story] }));
    });
    await page.evaluate(() => {
      const fetch = window.fetch;
      window.fetch = async (input, init) => {
        try {
          return await fetch(input, init);
        } catch (error) {
          if (input === "/local-resume" && error instanceof DOMException)
            document.body.dataset.fetchFailure = error.name;
          throw error;
        }
      };
    });
    await page.getByText("Choose experience excerpts").click();
    const choices = page.locator(".requests").getByRole("checkbox");
    await expect(choices).toHaveCount(2);
    await choices.first().check();
    await choices.last().check();
    await page.getByText("Preview requests").click();
    const pending=page.waitForRequest("**/local-resume");
    await page.getByText("Approve and send").click();
    await pending;
    const lock = mode === "after navigating away" && await page.evaluateHandle(() =>
      new Promise<IDBTransaction>((resolve, reject) => {
        const request = indexedDB.open("offerbound-resumes");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("drafts", "readwrite");
          const drafts = tx.objectStore("drafts");
          tx.onabort = () => db.close();
          function hold() {
            drafts.count().onsuccess = hold;
          }
          drafts.count().onsuccess = () => {
            hold();
            resolve(tx);
          };
        };
      }),
    );
    await deleting.getByText("Delete resume").click();
    await deleting.getByText("Delete permanently").click();
    if (lock) {
      await expect(deleting.getByText("Deleting resume…")).toBeVisible();
      await deleting.getByRole("link", { name: "Today" }).click();
      await expect(deleting.getByRole("heading", { name: "Today" })).toBeVisible();
      await lock.evaluate(tx => tx.abort());
    }
    await expect(page.locator("body")).toHaveAttribute("data-fetch-failure", "AbortError");
    await expect(page.getByText("Start a blank resume")).toBeVisible();
    if (!lock) await expect(deleting.getByText("Resume deleted from this browser.")).toBeVisible();
    if (remote) await expect(page.getByText("A resume was deleted in another tab.")).toBeVisible();
    release();
    await page.reload();
    expect(calls).toBe(1);
    await expect(page.getByText("Start a blank resume")).toBeVisible();
    expect(await page.evaluate(async()=>{
      const req=indexedDB.open("offerbound-resumes");
      return new Promise<number[]>(resolve=>{req.onsuccess=()=>{
        const db=req.result, names=["originals","drafts","copies"];
        const tx=db.transaction(names);
        const rows=names.map(n=>tx.objectStore(n).count());
        tx.oncomplete=()=>{db.close();resolve(rows.map(r=>r.result));};
      }});
    })).toEqual([0,0,0]);
  });
}

test("source review attributes exact bullet and Markdown rows to saved skills", async ({ page }) => {
  const rows = "- Python\n**Tools:** CAD\n1. **Languages:** SQL";
  await start(page, false, "## Skills\n" + rows);
  await page.getByText("Review source matches and unassigned text").click();
  const skills = page.locator("article").filter({ hasText: "Skills · Line 2" });
  await expect(skills.locator(".response")).toHaveJSProperty("textContent", rows);
});

test("source review retains unassigned lines without a story action", async ({ page }) => {
  await start(page, false, "Sam Rivera\nSenior Engineer\nSeattle, WA\nsam@example.test");
  await page.getByText("Review source matches and unassigned text").click();
  const row = page.locator("article").filter({ hasText: "Unassigned" });
  await expect(row.locator(".response")).toHaveText("Senior Engineer");
  await expect(page.locator(".resume-field span")).toContainText(["Seattle, WA"]);
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".company-head")).toHaveCount(0);
  await expect(page.getByText("sam@example.test", { exact: true }).first()).toBeVisible();
});

test("a headline cannot turn profile data into experience or hide contact fields",async({page})=>{
  await start(page,true,"CONTACT INFORMATION\nSam Rivera\nSenior Engineer\n123 Main Street");
  await page.getByText("Choose experience excerpts").click();
  await expect(page.locator(".requests .choice,.company-head")).toHaveCount(0);
  await page.getByText("Import another resume").click();
  await page.getByText("Scan options and limits").click();
  await page.getByLabel("Keep everything local").check();
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await page.getByLabel("Paste resume").fill("Sam Rivera\nSenior Engineer\nEmail: sam@example.test\nPhone: 555 555 0101");
  await page.getByText("Scan text").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(page.getByText("sam@example.test",{exact:true})).toBeVisible();
  await expect(page.getByText("555 555 0101",{exact:true})).toBeVisible();
  await expect(page.locator(".company-head")).toHaveCount(0);
});

test("saved narrative proposals ending in a job title remain exportable", () => {
  for (const contribution of ["Mentored a junior engineer", "Oversaw hiring for a staff engineer"]) {
    const block = "Acme | Engineer\n" + contribution;
    const role = { employer: "Acme", title: "Engineer", team: "", dates: "" };
    const saved = {
      ...story, contribution, excerpt: contribution, wording: contribution,
      approved: true, proposal: contribution, origin: { ...role, block },
    };
    const record: Resume = {
      id: "test", source: { name: "Synthetic", text: block },
      draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [],
        companies: [{ employer: "Acme", roles: [{ ...role, stories: [saved] }] }] },
    };
    expect(approvedText(record)).toBe(contribution);
    saved.contribution = "Oversaw hiring elsewhere";
    expect(approvedText(record)).toBe("");
  }
});

test("recognized sections end experience even when a title follows", () => {
  const work = "Acme | Engineer\nBuilt tests.";
  const profile = "Senior Engineer\nI build reliable systems.";
  for (const heading of [
    "### Summary", "### **Summary**:", "**Career Summary**", "### Profile",
    "### Professional References", "### Contact Information", "### Skills",
    "### Education", "### Projects", "### Additional Information",
  ]) {
    const text = ["## Experience", work, heading, profile].join("\n");
    expect(experienceBlocks(text)).toEqual([work]);
    expect(localCompanies(text)).toMatchObject([{ employer: "Acme" }]);
    if (heading.includes("Summary")) expect(readTemplate(text).summary).toBe(profile);
  }
  const company = "### Harbor Labs\nSenior Engineer\nBuilt tests.";
  const text = "## Experience\n" + company;
  expect(experienceBlocks(text)).toEqual([company]);
  expect(localCompanies(text)).toMatchObject([{ employer: "Harbor Labs" }]);
  expect(readTemplate(text).sections).toEqual([]);
});

test("punctuated locations stay metadata while action sentences remain stories", () => {
  for (const location of ["Washington, D.C.", "Washington, D. C.", "Boston, Mass."]) {
    const profile = "Sam Rivera\nSenior Engineer\n" + location + "\nsam@example.test";
    expect(experienceBlocks(profile)).toEqual([]);
    expect(localCompanies(profile)).toEqual([]);
    const role = "Acme | Engineer\n" + location;
    expect(clearRole(role)).toBe(false);
    const action = "Built tests, improved reliability.";
    const text = role + "\n" + action;
    expect(experienceBlocks(text)).toEqual([text]);
    expect(localCompanies(text)).toMatchObject([{
      employer: "Acme", roles: [{ location, stories: [{ contribution: action }] }],
    }]);
  }
});

test("a word ending in ed cannot turn a profile or employer into work", () => {
  for (const marker of ["", "• ", "- ", "1. "]) {
    const profile = "Sam Rivera\nSenior Engineer\n" + marker + "United States\nsam@example.test";
    expect(experienceBlocks(profile)).toEqual([]);
    expect(localCompanies(profile)).toEqual([]);
    expect(readTemplate(profile).email).toBe("sam@example.test");
  }

  const acme = "Acme | Engineer\nBuilt tests.";
  const united = "United Airlines\nManager\nLed sales.";
  const text = ["EXPERIENCE", acme, united].join("\n");
  expect(experienceBlocks(text)).toEqual([acme, united]);
  expect(localCompanies(text)).toMatchObject([
    { employer: "Acme", roles: [{ stories: [{ contribution: "Built tests." }] }] },
    { employer: "United Airlines", roles: [{ title: "Manager", stories: [{ contribution: "Led sales." }] }] },
  ]);
});

test("leading whitespace keeps the candidate name out of experience", () => {
  for (const prefix of ["\n", " \t\r\n\r\n  ", "\n\u00a0\n"]) {
    const text = prefix + "Sam Rivera\nSenior Engineer\n• Built tests.";
    expect(readTemplate(text).name).toBe("Sam Rivera");
    expect(experienceBlocks(text)).toEqual([]);
    expect(localCompanies(text)).toEqual([]);
  }
});

test("unheaded work keeps role fields out of the preceding profile", () => {
  for (const newline of ["\n", "\r\n"]) {
    const work = ["Acme | Engineer", "Team: Platform", "Location: London", "Built tests."].join(newline);
    for (const profile of [
      ["Sam Rivera"], ["# Sam Rivera"],
      ["", "Sam Rivera", "Email: sam@example.test", "Location: Seattle"],
      ["", "# Sam Rivera", "Email: sam@example.test", "Location: Seattle"],
    ]) {
      const text = [...profile, work, "## Education", "Coast College", "## Projects", "Built tools."].join(newline);
      expect(readTemplate(text)).toMatchObject({
        name: "Sam Rivera",
        email: profile.length === 1 ? "" : "sam@example.test",
        location: profile.length === 1 ? "" : "Seattle",
        custom: [],
        education: "Coast College",
        sections: [{ label: "Projects", value: "Built tools." }],
      });
      expect(experienceBlocks(text)).toEqual([work]);
      expect(localCompanies(text)).toMatchObject([{
        employer: "Acme",
        roles: [{ title: "Engineer", team: "Platform", location: "London" }],
      }]);
    }
  }
});

test("only adjacent occurrences of repeated roles share an employer", () => {
  for (const newline of ["\n", "\r\n"]) {
    const engineer = ["Acme | Engineer", "Built tests."].join(newline);
    const manager = ["Manager", "Led hiring."].join(newline);
    for (const gap of ["", "  ", "EXPERIENCE", "sam@example.test"]) {
      const text = ["EXPERIENCE", engineer, gap, manager, engineer, manager].join(newline);
      expect(experienceBlocks(text)).toEqual([engineer, manager, engineer, manager]);
      expect(localCompanies(text)).toMatchObject([
        { employer: "Acme", roles: [{ title: "Engineer" }] },
        { employer: "", roles: [{ title: "Manager", sourceEmployer: "" }] },
        { employer: "Acme", roles: [{ title: "Engineer" }, { title: "Manager", sourceEmployer: "Acme" }] },
      ]);
    }
  }
});

test("unheaded work needs both a role association and a contribution", () => {
  for (const text of [
    "Sam Rivera\nSenior Engineer\n• Built tests.",
    "Acme | Engineer\n• United States",
    "Senior Engineer | 2020–2024\n- United States",
    "Acme | Engineer\n• Washington, D.C.",
  ]) {
    expect(experienceBlocks(text)).toEqual([]);
    expect(localCompanies(text)).toEqual([]);
  }
  for (const role of ["Acme | Engineer", "Senior Engineer | 2020–2024"]) {
    const text = role + "\n• Automated deployments";
    expect(experienceBlocks(text)).toEqual([text]);
    expect(localCompanies(text)).toMatchObject([{
      roles: [{ stories: [{ contribution: "Automated deployments" }] }],
    }]);
  }
});

test("leading percentages stay with the role before a promotion", () => {
  for (const metric of ["10% retention", "-.5% churn", ".5% growth", "−0.5% churn"]) {
    const engineering = "Acme | Engineer\n" + metric;
    const management = "Manager\nLed hiring.";
    const roles = engineering + "\n" + management;
    expect(roleBlocks(roles)).toEqual([engineering, management]);
    for (const text of [roles, "EXPERIENCE\n" + roles]) {
      expect(experienceBlocks(text)).toEqual([engineering, management]);
      expect(localCompanies(text)).toMatchObject([{
        employer: "Acme",
        roles: [
          { title: "Engineer", stories: [{ contribution: metric }] },
          { title: "Manager", stories: [{ contribution: "Led hiring." }] },
        ],
      }]);
    }
  }
});

test("unpunctuated work stays with the role before a promotion", () => {
  for (const action of [
    "Automated deployments", "Optimized queries", "Managed AWS infrastructure", "Designed API contracts",
    "-10% churn", "−10% churn", "+10.5% retention", "－１０％ churn",
  ]) {
    const engineering = "Acme | Engineer\nBuilt tests.\n" + action;
    const management = "Manager\nLed hiring.";
    const text = ["EXPERIENCE", engineering, management].join("\n");
    expect(experienceBlocks(text)).toEqual([engineering, management]);
    expect(roleBlocks(engineering + "\n" + management)).toEqual([engineering, management]);
    expect(localCompanies(text)).toMatchObject([{
      employer: "Acme",
      roles: [
        { title: "Engineer", stories: [{ contribution: "Built tests." }, { contribution: action }] },
        { title: "Manager", stories: [{ contribution: "Led hiring." }] },
      ],
    }]);
  }
});

const promotionBlock = "Manager\nLed hiring.\nRan reviews.";
const promotionText = "EXPERIENCE\nAcme | Engineer\nBuilt tests.\n" + promotionBlock;
const promotionStories = ["Led hiring.", "Ran reviews."].map((contribution) => ({
  ...story, employer: "", title: "Manager", dates: "",
  contribution, excerpt: contribution, wording: contribution,
}));

test("manual imports separate an adjacent employer from a trailing quantity", async ({ page }) => {
  const blocks = ["Acme | Engineer\n- Led a team of 3", "X | Manager\n- Built tools."];
  await start(page, true, ["Experience", ...blocks].join("\n"));
  await page.getByText("Choose experience excerpts").click();
  const requests = page.locator(".requests");
  for (const choice of await requests.getByRole("checkbox").all()) await choice.check();
  await page.getByText("Preview requests").click();
  await expect(requests.locator("pre")).toHaveCount(2);
  for (const [index, block] of blocks.entries()) {
    const prompt = await requests.locator("pre").nth(index).innerText();
    expect(JSON.parse(prompt.split("\n").at(-1)!)).toEqual({ kind: "import", text: block });
  }
});

test("a titleless pipe cannot separate a wrapped quantity for approval or manual import", async ({ page }) => {
  const excerpt = "Acme | Engineer\n- Led a team of 3\nmillion | projected savings\n- Built tools.";
  await start(page, true, "Experience\n" + excerpt);
  await page.locator(".company-head").click();
  await expect(page.getByLabel(/verified the facts/)).toBeDisabled();
  await page.getByText("Choose experience excerpts").click();
  await page.locator(".requests").getByRole("checkbox").first().check();
  await expect(page.getByText("Preview requests")).toBeDisabled();
  await page.getByLabel("Additional exact excerpt from original").fill(excerpt);
  await page.locator(".requests").getByRole("checkbox").first().uncheck();
  await expect(page.getByText("Preview requests")).toBeDisabled();
  await page.getByText("Evaluate with runbook").click();
  await expect(page.locator(".requests .choice")).toHaveCount(0);
  await page.goto("/agents");
  await page.getByRole("button", { name: "Download backup" }).click();
  await expect(page.getByText(/Cannot verify local records/)).toBeVisible();
});

test("only recognized role headings interrupt quantities regardless of body eligibility", () => {
  for (const newline of ["\n", "\r\n"]) {
    const nextRole = "3M | Engineer" + newline + "- Built tools.";
    const prefix = ["Experience", "Acme | Engineer", "- Maintained ≥"].join(newline);
    expect(sourceChecks({ text: prefix + newline + nextRole }).contains(nextRole)).toBe(true);
    expect(sourceChecks({ text: prefix + newline + "  99.9% uptime." }).contains("99.9% uptime.")).toBe(false);
    const first = "Acme | Engineer" + newline + "- Led a team of 3";
    for (const body of ["", newline + "- Built tools: dashboards."]) {
      const second = "X | Manager" + body;
      const source = { name: "Synthetic", text: ["Experience", first, second].join(newline) };
      const checks = sourceChecks(source);
      expect(checks.contains(first)).toBe(true);
      expect(checks.contains(second)).toBe(true);
      const continuation = "million | projected savings" + body;
      const wrapped = { ...source, text: ["Experience", first, continuation].join(newline) };
      const wrappedChecks = sourceChecks(wrapped);
      expect(wrappedChecks.contains(first)).toBe(false);
      expect(wrappedChecks.contains(continuation)).toBe(false);
    }
  }
});

test("role boundaries protect citations and inherited employers without splitting wrapped metrics", () => {
  for (const newline of ["\n", "\r\n"]) {
    const first = "Acme | Engineer" + newline + "- Led a team of 3";
    const second = "X | Engineer" + newline + "- Built tools.";
    const promotion = "Manager" + newline + "Led hiring.";
    const text = ["Experience", first, second, promotion].join(newline);
    const companies = localCompanies(text);
    const draft = { companies, template: emptyTemplate(), revision: 0, receipts: [], findings: [] };
    const record = { id: "test", source: { name: "Synthetic", text }, draft };
    for (const [block, employer, contribution] of [
      [first, "Acme", "Led a team of 3"], [second, "X", "Built tools."],
    ]) {
      const item = { ...story, employer, dates: "", contribution, excerpt: contribution, wording: contribution };
      appendSection(draft, { stories: [item] }, block, sourceChecks({ text }));
    }
    appendSection(draft, { stories: [promotionStories[0]] }, promotion, sourceChecks({ text }));
    for (const company of companies)
      for (const role of company.roles) role.stories[0].approved = true;
    expect(approvedText(record)).toBe("Led a team of 3\n\nBuilt tools.\n\nLed hiring.");
    const proposal = companies[0].roles[0].stories[0];
    const wrapped = text.replace(first, first + newline + "  million users.");
    expect(sourceChecks({ ...record.source, text: wrapped }).supports(proposal, {
      ...companies[0].roles[0], employer: "Acme",
    })).toBe(false);
  }
});

test("extraction keeps a promotion under its source employer through reload", async ({ page }) => {
  await start(page, true, promotionText);
  await page.route("**/local-resume", async (route) => {
    expect(route.request().postDataJSON().task.text).toBe(promotionBlock);
    await route.fulfill(completed({ stories: promotionStories }));
  });
  await page.getByText("Choose experience excerpts").click();
  await page.locator(".requests").getByRole("checkbox").last().check();
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  await expect(page.getByText(/Import complete/)).toBeVisible();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.locator(".company-head")).toHaveCount(1);
  await expect(page.locator(".company-head")).toContainText("Acme");
  await page.locator(".company-head").click();
  await expect(page.getByText(/Story \d+ · Proposal/i)).toHaveCount(2);
  const approvals = page.getByLabel(/verified the facts/);
  await expect(approvals).toHaveCount(3);
  await approvals.nth(1).check();
  await approvals.nth(2).check();
});

test("promotion approval stays bound to the source employer and preserves edits", () => {
  const record: Resume = {
    id: "test", source: { name: "Synthetic", text: promotionText },
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [],
      companies: localCompanies(promotionText) },
  };
  const company = record.draft.companies[0];
  const manager = company.roles[1];
  expect(localCompanies(promotionText.replaceAll("\n", "\r\n"))).toMatchObject([
    { employer: "Acme", roles: [{ title: "Engineer" }, { title: "Manager" }] },
  ]);
  Object.assign(manager.stories[0], { detected: false, wording: "My edit." });
  appendSection(record.draft, { stories: promotionStories }, promotionBlock, sourceChecks(record.source));
  expect(manager.stories.map(s => s.wording)).toEqual(["My edit.", "Ran reviews.", "Led hiring."]);
  for (const item of manager.stories) item.approved = !!item.proposal;
  expect(approvedText(record)).toBe("Ran reviews.\n\nLed hiring.");
  company.employer = "Renamed";
  expect(approvedText(record)).toBe("");
  appendSection(record.draft, { stories: promotionStories }, promotionBlock, sourceChecks(record.source));
  expect(manager.stories).toHaveLength(3);
  expect(record.draft.companies.map(c => c.employer)).toEqual(["Renamed", ""]);
});

test("unknown or ambiguous promotions group only by exact source block", () => {
  const repeated = promotionText + "\nContoso | Engineer\nBuilt tools.\n" + promotionBlock;
  const removed = localCompanies(repeated);
  removed[1].roles.pop();
  for (const companies of [[], localCompanies(repeated), removed]) {
    const draft: Resume["draft"] = {
      template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies,
    };
    const initial = companies.length;
    for (const item of promotionStories)
      appendSection(draft, { stories: [item] }, promotionBlock, sourceChecks({ text: repeated }));
    expect(companies).toHaveLength(initial + 1);
    expect(companies.at(-1)).toMatchObject({
      employer: "", roles: [{ stories: [{ contribution: "Led hiring." }, { contribution: "Ran reviews." }] }],
    });
    appendSection(draft, { stories: [promotionStories[0]] }, "Manager\nLed hiring.", sourceChecks({ text: repeated }));
    expect(companies).toHaveLength(initial + 2);
  }
});

test("a shorter promotion shared with a longer block cannot inherit an employer", () => {
  const short = "Manager\nLed hiring.";
  const text = ["EXPERIENCE", "Acme | Engineer", "Built tests.", short,
    "Contoso | Engineer", "Built tools.", promotionBlock].join("\n");
  const record: Resume = {
    id: "test", source: { name: "Synthetic", text },
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [],
      companies: localCompanies(text) },
  };
  const companies = record.draft.companies;
  const acme = companies[0].roles[1];
  appendSection(record.draft, { stories: [promotionStories[0]] }, short, sourceChecks({ text }));
  expect(companies.map(c => c.employer)).toEqual(["Acme", "Contoso", ""]);
  expect(acme.stories[0].detected).toBe(true);
  const proposal = companies[2].roles[0].stories[0];
  acme.stories = [{ ...proposal, approved: true }];
  expect(sourceChecks(record.source).supports(acme.stories[0], { ...acme, employer: "Acme" })).toBe(false);
  expect(approvedText(record)).toBe("");

  appendSection(record.draft, { stories: promotionStories }, promotionBlock, sourceChecks({ text }));
  const manager = companies[1].roles[1];
  manager.stories[0].approved = true;
  expect(approvedText(record)).toBe("Led hiring.");
});

test("removing a duplicate cannot establish employer evidence for a saved proposal", () => {
  const text = promotionText + "\nContoso | Engineer\nBuilt tools.\n" + promotionBlock;
  const companies = localCompanies(text);
  companies[1].roles.pop();
  const role = companies[0].roles[1];
  const item = {
    ...promotionStories[0], approved: true, proposal: "Led hiring.",
    origin: { block: promotionBlock, employer: "", title: "Manager", team: "", dates: "" },
  };
  role.stories = [item];
  const source = { name: "Synthetic", text };
  expect(sourceChecks(source).supports(item, { ...role, employer: "Acme" })).toBe(false);
  expect(approvedText({
    id: "test", source,
    draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [], companies },
  })).toBe("");
});

test("corporate suffixes separate companies without splitting real promotions", () => {
  for (const employer of ["Contoso Inc.", "Contoso Corp.", "Contoso Ltd.", "Contoso, Inc."]) {
    const first = "Acme | Engineer\nBuilt tests.";
    const second = employer + "\nManager\nLed sales.\nWorked with Acme Inc.";
    const promotion = "Director\nGrew sales.";
    const text = ["EXPERIENCE", first, second, promotion].join("\n");
    expect(experienceBlocks(text)).toEqual([first, second, promotion]);
    expect(localCompanies(text)).toMatchObject([
      { employer: "Acme", roles: [{ stories: [{ contribution: "Built tests." }] }] },
      { employer, roles: [
        { title: "Manager", stories: [{ contribution: "Led sales." }, { contribution: "Worked with Acme Inc." }] },
        { title: "Director", stories: [{ contribution: "Grew sales." }] },
      ] },
    ]);
  }
});

test("metadata alone cannot supply work or an agent selection", () => {
  for (const text of [
    "Sam Rivera\nSenior Engineer\nSeattle, WA\nsam@example.test",
    "Acme | Engineer\n2020–2024",
    "EXPERIENCE\nAcme | Engineer\nRemote\n2020–2024",
    "EXPERIENCE\nAcme | Engineer\n- Seattle, WA",
  ]) {
    expect(experienceBlocks(text)).toEqual([]);
    expect(localCompanies(text)).toEqual([]);
  }
  expect(clearRole("Acme | Engineer\n2020–2024")).toBe(false);
  expect(clearRole("Acme | Engineer\nSeattle, WA")).toBe(false);
  expect(localCompanies("Acme | Engineer\n2020–2024\nBuilt tests.")[0].roles[0].stories)
    .toMatchObject([{ contribution: "Built tests." }]);
});

test("multiline headings preserve signed detected and imported contributions", () => {
  for (const [newline, contribution] of [["\n", "-10% churn"], ["\r\n", "−10% churn"]]) {
    const text = ["NORTHWIND | Engineer", story.dates, contribution].join(newline);
    const promotion = ["Manager", "Led hiring."].join(newline);
    const sourceText = text + newline + promotion;
    expect(roleBlocks(sourceText)).toEqual([text, promotion]);
    const record: Resume = {
      id: "test", source: { name: "Synthetic", text: sourceText },
      draft: { template: emptyTemplate(), revision: 0, receipts: [], findings: [],
        companies: localCompanies(sourceText) },
    };
    const detected = record.draft.companies[0].roles[0].stories[0];
    detected.approved = true;
    expect(approvedText(record)).toBe(contribution);
    for (const excerpt of [contribution, text]) {
      const item = { ...story, contribution, excerpt, wording: contribution };
      const output = validateOutput({ ...selected, text }, { stories: [item] });
      if (!output || !("stories" in output)) throw Error("Signed contribution rejected");
      record.draft.companies = [];
      appendSection(record.draft, output, text, sourceChecks(record.source));
      const saved = record.draft.companies[0].roles[0].stories[0];
      saved.approved = true;
      expect(approvedText(record)).toBe(contribution);
      saved.contribution = saved.wording = "10% churn";
      expect(approvedText(record)).toBe("");
    }
  }
});

test("role headers accept metadata labels only at field boundaries", () => {
  for (const row of ["Dates: Jan 2024 | Team: Platform", "Team: Platform | Dates: Jan 2024"]) {
    expect(clearRole("Manager\n" + row + "\nLed hiring.")).toBe(true);
  }
  expect(clearRole("Acme | Engineer | Claim: Built tests.\nLed hiring.")).toBe(false);
  expect(clearRole("Acme | Engineer | Location: Remote Claim: Built tests.\nLed hiring.")).toBe(false);
});

test("single dates stay on promotions without supplying an employer or end date", async ({ page }) => {
  const roles = [
    "Acme | Engineer\nBuilt tests.",
    "Manager\nJan 2024\nLed hiring.",
    "Director\n2025\nLed reviews.",
    "VP | Feb 2026\nManaged planning.",
    "Manager\nRemote | Jan 2024\nLed hiring.",
    "Manager\nJan 2024 | Remote\nLed hiring.",
    "Manager\nJan 2024 | Location: Remote\nLed hiring.",
    "Manager\nLocation: Remote | Jan 2024\nLed hiring.",
    "Manager\nLocation : Remote | Dates : Jan 2024 | Team : Platform\nLed hiring.",
  ];
  const text = roles.join("\n");
  expect(roleBlocks(text)).toEqual(roles);
  expect(experienceBlocks("EXPERIENCE\n" + text)).toEqual(roles);
  await start(page, false, "EXPERIENCE\n" + text);
  await expect(page.locator(".company-head")).toHaveCount(1);
  await expect(page.locator(".company-head")).toContainText("Acme");
  await page.locator(".company-head").click();
  const expected = [
    ["Manager", "Jan 2024", ""],
    ["Director", "2025", ""],
    ["VP", "Feb 2026", ""],
    ["Manager", "Jan 2024", "Remote"],
    ["Manager", "Jan 2024", "Remote"],
    ["Manager", "Jan 2024", "Remote"],
    ["Manager", "Jan 2024", "Remote"],
    ["Manager", "Jan 2024", "Remote", "Platform"],
  ];
  for (const [i, [title, date, location, team = ""]] of expected.entries()) {
    expect(clearRole(roles[i + 1])).toBe(true);
    await page.getByText("Edit role").nth(i + 1).click();
    await expect(page.getByLabel("Role title")).toHaveValue(title);
    await expect(page.getByLabel("Role location")).toHaveValue(location);
    await expect(page.getByLabel("Team", { exact: true })).toHaveValue(team);
    await expect(page.getByLabel("Start date")).toHaveValue(date);
    await expect(page.getByLabel("End date")).toHaveValue("");
    await expect(page.getByLabel("Present", { exact: true })).not.toBeChecked();
    await page.getByText("Done editing").click();
  }
});

test("recognized compact dates stay editable as separate endpoints", async ({ page }) => {
  await start(page, false, "EXPERIENCE\nAcme | Engineer | 01/2020–03/2024\nBuilt tests.\nAcme | Manager | 2024-Now\nLed hiring.\nAcme | Director | 2025–Current\nLed reviews.");
  await page.locator(".company-head").click();
  const edits = page.getByText("Edit role");
  await edits.first().click();
  await expect(page.getByLabel("Start date")).toHaveValue("01/2020");
  await expect(page.getByLabel("End date")).toHaveValue("03/2024");
  await page.getByLabel("End date").fill("04/2024");
  await page.getByText("Done editing").click();
  await expect(page.locator(".company-head")).toContainText("01/2020 - 04/2024");
  for (const [i, start] of ["2024", "2025"].entries()) {
    await edits.nth(i + 1).click();
    await expect(page.getByLabel("Start date")).toHaveValue(start);
    await expect(page.getByLabel("Present", { exact: true })).toBeChecked();
    await page.getByText("Done editing").click();
  }
});

test("employment periods stay out of phone fields and real phones stay private", () => {
  const role = "Acme | Engineer | 2020-01 - 2022-06\nBuilt tests.";
  for (const prefix of ["Sam Rivera\n", "Sam Rivera\nEXPERIENCE\n"]) {
    expect(readTemplate(prefix + role).phone).toBe("");
    expect(experienceBlocks(prefix + role)).toEqual([role]);
    expect(localCompanies(prefix + role)).toMatchObject([
      { employer: "Acme", roles: [{ title: "Engineer", dates: "2020-01 - 2022-06" }] },
    ]);
  }
  for (const phone of ["+1 555 555 0101", "+55 11 2020-2021", "2020-2021 555 0101"]) {
    expect(readTemplate("Sam Rivera\n" + phone + "\n" + role).phone).toBe(phone);
    const contact = "EXPERIENCE\nAcme | Engineer | " + phone + "\nBuilt tests.";
    expect(experienceBlocks(contact)).toEqual([]);
    expect(localCompanies(contact)).toEqual([]);
    expect(experienceBlocks("EXPERIENCE\n" + role.replace("\n", " | " + phone + "\n"))).toEqual([]);
  }
});

test("recover roles from a saved source without resetting profile or original",async({page})=>{
  const original = "Sam Rivera\nNORTHWIND | Engineer | 2020-01 - 2022-06\nBuilt tests.";
  await start(page,false,original);
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("River Chen");
  await page.getByText("Done editing").click();
  await page.locator(".company-head").click();
  await page.getByText("Edit role").click();
  page.once("dialog",d=>d.accept());
  await page.getByText("Remove company").click();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Find roles in saved text").click();
  await expect(page.locator(".company-head")).toContainText("NORTHWIND");
  await expect(page.getByText("River Chen",{exact:true})).toBeVisible();
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".intro .source")).toHaveText(original);
});

test("file recognition keeps contact, wrapped evidence and consent separate", async ({ page }, info) => {
  const text = [
    "# Ada Moreno | Oakland, CA • ada@example.test • (415) 555-0123 • [Portfolio](https://ada.test)",
    "## Professional Experience", "Cedar Labs", "Senior Software Engineer", "March 2021 – Present",
    "- Built a release dashboard for 12 teams and", "  the operations group across regions",
    "- Led onboarding for new engineers.", "## References", "ref@example.test",
  ].join("\n");
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") calls.push(request.url());
  });
  await page.goto("/experience");
  const reduced = info.project.name === "mobile";
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  await page.locator("main").evaluate((drop) => {
    const stages = new Set<string>();
    new MutationObserver(() => {
      const panel = drop.querySelector(".resume-review .section.running");
      const orb = panel?.querySelector(".orb3");
      if (panel && orb) stages.add([
        drop.querySelector(".review-status")?.textContent, getComputedStyle(panel, "::before").animationName, getComputedStyle(orb).animationName,
      ].join("/"));
      document.body.setAttribute("data-stages", Array.from(stages).join(","));
    }).observe(drop, { childList: true, characterData: true, subtree: true });
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "ada.md", mimeType: "text/markdown", buffer: Buffer.from(text),
  });
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  const motion = reduced ? "/none/none" : "/beam/breathe";
  await expect(page.locator("body")).toHaveAttribute("data-stages",new RegExp("Reading on this device"+motion));
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByText(/Connect or resume scan/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const value of ["Ada Moreno", "Oakland, CA", "ada@example.test", "(415) 555-0123", "https://ada.test"])
    await expect(page.getByText(value, { exact: true })).toBeVisible();
  await page.locator(".company-head").click();
  await expect(page.getByText("Edit story")).toHaveCount(2);
  await expect(page.locator(".folder-body")).toContainText("12 teams and the operations group across regions");
  await expect(page.locator(".folder-body [role=alert]")).toHaveCount(0);
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".intro .source")).toHaveText(text);
  expect(calls).toEqual([]);
});

test("unsorted file exposes unassigned lines and preserves original bytes", async ({ page }) => {
  const buffer = Buffer.from("Ada Moreno\nEXPERIENCE\nBuilt tests.\nCedar Labs\nEngineer");
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles({ name: "order.txt", mimeType: "text/plain", buffer });
  await expect(page.locator(".company-head")).toHaveCount(0);
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByText(/Unassigned text found/)).toBeVisible();
  await page.getByText("Review source matches and unassigned text").click();
  await expect(page.locator("article").filter({ hasText: "Unassigned · Line 3" })).toContainText("Built tests.");
  await expect(page.getByRole("button", { name: "Add company" })).toBeVisible();
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".intro .source").first()).toHaveText(buffer.toString());
  const download = page.waitForEvent("download");
  await page.getByText("Download original").click();
  expect(await readFile(await (await download).path())).toEqual(buffer);
});

test("spaced phone numbers and independent lowercase actions stay intact", () => {
  for (const name of ["Ada Moreno", "Ada Smith-Jones"]) {
    for (const contact of ["ada@example.test", "415 - 555 - 0123"]) {
      const row = "# " + name + " - Oakland, CA - " + contact;
      expect(readTemplate(row)).toMatchObject({ name, location: "Oakland, CA" });
      expect(profileMatcher(row, true)(new Set([name, "Oakland, CA", contact]))).toBe(true);
    }
  }
  for (const [name, phone] of [["Ada Moreno", "415-555-0123"], ["Ada Smith-Jones", "415 - 555 - 0123"]]) {
    const row = name + " - " + phone + " - Oakland, CA";
    expect(readTemplate(row)).toMatchObject({ name, phone, location: "Oakland, CA" });
    expect(profileMatcher(row, true)(new Set([name, phone, "Oakland, CA"]))).toBe(true);
  }
  expect(readTemplate("Ada Moreno | 415 - 555 - 0123 | ada@example.test | https://ada.test"))
    .toMatchObject({ name: "Ada Moreno", phone: "415 - 555 - 0123", email: "ada@example.test" });
  const text = "Experience\nCedar Labs\nEngineer\n- Built dashboards\nled onboarding for 12 engineers";
  expect(localCompanies(text)[0].roles[0].stories).toHaveLength(2);
});

test("wrapped dependent clauses stay in one story while independent actions remain separate", () => {
  const header = "Acme | Engineer\n2020 - Present\n";
  for (const [start, end] of [
    ["Built dashboards that", "reduced reporting time by 20%"],
    ["Built dashboards which", "cut costs by 20%"],
    ["Mentored engineers who", "led onboarding"],
    ["Built dashboards", "used by 12 teams"],
    ["Built dashboards", "adopted by 12 teams"],
  ]) {
    for (const gap of ["\n", "\n "]) {
      const contribution = start + gap + end;
      const excerpt = "- " + contribution;
      const role = header + excerpt;
      const promotion = "Senior Engineer\n2023 - Present\n- Led hiring.";
      const work = role + "\n" + promotion;
      expect(roleBlocks(work)).toEqual([role, promotion]);
      expect(experienceBlocks("Experience\n" + work)).toEqual([role, promotion]);
      expect(clearRole(role)).toBe(true);
      expect(localCompanies("Experience\n" + work)).toMatchObject([{
        employer: "Acme", roles: [
          { title: "Engineer", stories: [{ excerpt, contribution }] },
          { title: "Senior Engineer", stories: [{ excerpt: "- Led hiring." }] },
        ],
      }]);
    }
  }
  const work = header + "- Built dashboards\n reduced costs by 20%";
  expect(localCompanies("Experience\n" + work)[0].roles[0].stories.map((story) => story.contribution))
    .toEqual(["Built dashboards", "reduced costs by 20%"]);
});

test("wrapped bullets keep connective phrases and exclude profile URLs", () => {
  const header = "Cedar Labs\nEngineer\n- Built tools for";
  const text = header + "\nmanaged services\ncut costs by 20%";
  expect(localCompanies("Experience\n" + text)[0].roles[0].stories.map((story) => story.contribution))
    .toEqual(["Built tools for\nmanaged services", "cut costs by 20%"]);
  for (const link of ["github.com/ada", "linkedin.com/in/ada", "visit www.example.test", "ada.dev/portfolio", "gitlab.com/ada"]) {
    expect(clearRole(header + "\n" + link)).toBe(false);
    expect(experienceBlocks("Experience\n" + header + "\n" + link).join("")).not.toContain(link);
  }
});

test("profile separators keep cities out of qualifications and custom fields", () => {
  for (const label of ["Work authorization", "Status"]) {
    const row = `Ada Moreno | ${label}: F-1 OPT | Requires sponsorship | Oakland, CA | ada@example.test`;
    const profile = readTemplate(row);
    expect(profile.location).toBe("Oakland, CA");
    const qualification = "F-1 OPT | Requires sponsorship";
    if (label === "Status") expect(profile.custom).toEqual([{ label, value: qualification }]);
    else expect(profile.authorization).toBe(qualification);
    const fields = new Set(["Ada Moreno", qualification, "ada@example.test"]);
    expect(profileMatcher(row, true)(fields)).toBe(false);
    fields.add("Oakland, CA");
    expect(profileMatcher(row, true)(fields)).toBe(true);
  }
});

test("profile separators preserve authorization qualifications and custom values", () => {
  expect(readTemplate("Work authorization: F-1 OPT | Requires sponsorship\nR&D: May • June\nPreference 1: Remote | Hybrid"))
    .toMatchObject({ authorization: "F-1 OPT | Requires sponsorship", custom: [{ label: "R&D", value: "May • June" }, { label: "Preference 1", value: "Remote | Hybrid" }] });
});

test("mixed Markdown contact headings keep later contact rows and unheaded work", () => {
  const work = "Cedar Labs\nEngineer\n2021 - Present\n- Built tools.";
  const text = "# Ada Moreno | Oakland, CA | https://ada.test\n415-555-0123\n" + work;
  expect(readTemplate(text)).toMatchObject({
    name: "Ada Moreno", location: "Oakland, CA", phone: "415-555-0123",
    links: [{ value: "https://ada.test" }], sections: [],
  });
  expect(experienceBlocks(text)).toEqual([work]);
});

test("mixed profile labels retain each qualification up to the next field", () => {
  const text = "Email: ada@example.test | Work authorization: F-1 OPT | Requires sponsorship • R&D: May • June | Website: https://ada.test";
  expect(readTemplate(text)).toMatchObject({
    email: "ada@example.test", authorization: "F-1 OPT | Requires sponsorship",
    custom: [{ label: "R&D", value: "May • June" }],
    links: [{ label: "Website", value: "https://ada.test" }],
  });
});

test("wrapped role evidence stays with its employer before a promotion", () => {
  for (const excerpt of [
    "- Migrated services to\n **AWS**",
    "- Migrated services to\n**AWS**",
    "- Reduced costs by\n **20%**",
    "- Reduced costs by\n**20%**",
    "- Archived\n**10TB**",
    "- Built dashboards\n**using Python**",
    "- Expanded service coverage across\n North America",
    "- Expanded service coverage across\nNorth America",
    "- Built dashboards serving\n12 teams",
    "- Built dashboards serving\n12 API clients",
    "- Built dashboards\n for Cedar Labs",
    "- Built dashboards\nfor Cedar Labs",
    "- Built dashboards\non Running",
    "- Built dashboards\n with Cedar Inc.",
    "- Built dashboards\nfor Cedar Inc.",
    "- Processed\n 10TB of data",
    "- Processed\n10TB of data",
    "- Archived\n 10TB",
    "- Archived\n10TB",
    "- Cut\n 20GB",
    "- Cut\n20GB",
    "- Processed\n 10TB",
    "- Processed\n10TB",
    "- Scaled storage to\n 10TB",
    "- Scaled storage to\n10TB",
    "- Built dashboards\n using Python",
    "- Built dashboards\nusing Python",
    "- Automated deployments with\n12 GitHub Actions",
    "- Automated deployments with\n 12 GitHub Actions",
    "- Built dashboards serving\n10M users",
    "- Built dashboards serving\n10M MAUs",
    "- Increased revenue to\n10M",
    "- Increased revenue to\n 25k+",
    "- Increased revenue to\n3M",
    "- Built dashboards serving\nAWS customers",
    "- Built dashboards serving\nAWS customers in Europe",
    "- Led a\n 12-person team",
    "- Led a\n 12-person QA team",
    "- Improved throughput\n10x",
    "- Improved throughput\n 10X",
    "- Improved throughput\n10×",
    "- Reduced latency below\n200ms",
    "- Reduced latency below\n 350µs",
    "- Reduced runtime below\n10min",
    "- Built dashboards serving\n 25K API clients",
    "- Migrated workloads between\n AWS and Google Cloud",
    "- Migrated workloads between\nAWS and Google Cloud",
    "- Integrated APIs from AWS,\n Azure and Google Cloud",
    "- Integrated APIs from AWS,\nAzure and Google Cloud",
    "- Built dashboards serving\n25k customers",
    "- Migrated services to\n AWS across three regions",
    "- Migrated services to\n AWS",
    "- Migrated services to\nGoogle Cloud",
    "- Built tools for\n Contoso Inc.",
    "- Cut costs by\n 20%",
    "- Cut costs by\n20%",
    "- Reduced churn by\n .5%",
    "- Reduced churn by\n −0.5%",
    "- Reduced churn by\n-.5%",
    "- Improved retention by\n＋０．５％",
    "- Changed growth from\n−0.5% to +.5%",
    "- Changed growth from −0.5%\nto +.5%",
    "- Reduced churn\nfrom 40% to 20%",
    "- Reduced churn from\n40% to 20%",
    "- Reduced churn from 40%\nto 20%",
    "- Reduced churn from 40% to\n20%",
    "- Reduced churn from\n40% to\n20%",
    "- Migrated services to\nAWS across three regions",
    "- Built tools for\n the operations group",
    "- Built dashboards serving\n the operations group",
    "- Built dashboards serving\nthe operations group",
    "- Reduced costs by\n $2 million",
    "- Reduced costs from\n€3 million to €2 million",
    "- Reduced costs from £3 million\nto £2 million",
    "- Built dashboards serving\n  AWS customers across\n  three regions",
    "- Built tools for\n AWS and\n the operations group",
  ]) {
    const role = "Cedar Labs\nEngineer\n2020 - 2022\n" + excerpt;
    const promotion = "Senior Engineer\n2022 - Present\n- Led onboarding.";
    const work = role + "\n" + promotion;
    expect(roleBlocks(work)).toEqual([role, promotion]);
    expect(experienceBlocks("Experience\n" + work)).toEqual([role, promotion]);
    expect(clearRole(role)).toBe(true);
    expect(localCompanies("Experience\n" + work)).toMatchObject([{
      employer: "Cedar Labs",
      roles: [
        { dates: "2020 - 2022", stories: [{ excerpt }] },
        { title: "Senior Engineer", dates: "2022 - Present", stories: [{ excerpt: "- Led onboarding." }] },
      ],
    }]);
  }
});

test("flush-left counts complete unfinished bullets without swallowing dates or list items", () => {
  const header = "Acme | Engineer\n2020 - Present";
  const compact = "- Built dashboards serving\n10M users";
  expect(localCompanies("Experience\n" + header + "\n" + compact)).toMatchObject([{
    employer: "Acme", roles: [{ dates: "2020 - Present", stories: [{ excerpt: compact }] }],
  }]);
  const excerpt = "- Built dashboards serving\n12 teams";
  const block = header + "\n" + excerpt + "\n2. Led onboarding.";
  expect(clearRole(block)).toBe(true);
  expect(localCompanies("Experience\n" + block)).toMatchObject([{
    employer: "Acme", roles: [{ dates: "2020 - Present", stories: [
      { excerpt }, { excerpt: "2. Led onboarding." },
    ] }],
  }]);
  expect(clearRole(header + "\n- Built dashboards serving\n2021 - 2022")).toBe(false);
});

test("a connected technology list stays in the dated role without absorbing metadata", () => {
  const header = "Acme | Engineer\n2020 - Present\nSeattle, WA";
  for (const indent of ["", " "]) {
    const excerpt = "- Built services using\n" + indent + "Python, Java and Go";
    const block = header + "\n" + excerpt + "\n- Led hiring.";
    expect(clearRole(block)).toBe(true);
    expect(localCompanies("Experience\n" + block)).toMatchObject([{
      employer: "Acme", roles: [{
        title: "Engineer", dates: "2020 - Present", location: "Seattle, WA",
        stories: [{ excerpt }, { excerpt: "- Led hiring." }],
      }],
    }]);
  }
  for (const metadata of ["2023 - Present", "Location: London", "Remote", "Seattle, WA"])
    expect(clearRole(header + "\n- Built services using\n " + metadata)).toBe(false);
});

test("unfinished articles keep collaborators in the story but dated titles start roles", () => {
  const header = "Acme | Engineer\n2020 - Present\n";
  for (const [article, title] of [["the", "product manager"], ["a", "designer"], ["an", "engineer"]]) {
    const first = header + "- Collaborated with " + article;
    for (const indent of ["", " "]) {
      const collaborator = indent + title;
      const excerpt = "- Collaborated with " + article + "\n" + collaborator;
      const work = header + excerpt + "\n- Built dashboards.";
      expect(roleBlocks(work)).toEqual([work]);
      expect(experienceBlocks("Experience\n" + work)).toEqual([work]);
      expect(localCompanies("Experience\n" + work)).toMatchObject([{
        employer: "Acme", roles: [{ title: "Engineer", stories: [{ excerpt }, { excerpt: "- Built dashboards." }] }],
      }]);
      for (const gap of ["\n", " | "]) {
        const promotion = collaborator + gap + "2023 - Present\n- Led hiring.";
        expect(roleBlocks(first + "\n" + promotion)).toEqual([first, promotion]);
      }
    }
  }
});

test("a wrapped collaborator stays in the bullet while a dated promotion starts a role", () => {
  const header = "Cedar Labs\nEngineer\n2020 - Present";
  for (const indent of ["", " "]) {
    const excerpt = "- Collaborated with\n" + indent + "the product manager";
    const promotion = "Senior Engineer | 2023 - Present\n- Led hiring.";
    const firstRole = header + "\n" + excerpt;
    const work = firstRole + "\n" + promotion;
    expect(roleBlocks(work)).toEqual([firstRole, promotion]);
    expect(experienceBlocks("Experience\n" + work)).toEqual([firstRole, promotion]);
    expect(localCompanies("Experience\n" + work)).toMatchObject([{
      employer: "Cedar Labs", roles: [
        { title: "Engineer", stories: [{ excerpt }] },
        { title: "Senior Engineer", dates: "2023 - Present", stories: [{ excerpt: "- Led hiring." }] },
      ],
    }]);
    const block = header + "\n" + excerpt + "\n- Led onboarding.";
    expect(roleBlocks(block)).toEqual([block]);
    expect(clearRole(block)).toBe(true);
    expect(localCompanies("Experience\n" + block)).toMatchObject([{
      employer: "Cedar Labs",
      roles: [{ title: "Engineer", stories: [{ excerpt }, { excerpt: "- Led onboarding." }] }],
    }]);
  }
  const first = "Cedar Labs\nEngineer\n- Built tools to";
  const promotion = " Senior Engineer\n2022 - Present\n- Led onboarding.";
  expect(roleBlocks(first + "\n" + promotion)).toEqual([first, promotion]);
});

test("a lowercase employer before a title starts a separate job", () => {
  const first = "Cedar Labs\nEngineer\n2020 - 2022\n- Built dashboards";
  const second = "eBay\nSenior Engineer\n2022 - Present\n- Led onboarding.";
  const work = first + "\n" + second;
  expect(roleBlocks(work)).toEqual([first, second]);
  expect(localCompanies("Experience\n" + work)).toMatchObject([
    { employer: "Cedar Labs", roles: [{ stories: [{ excerpt: "- Built dashboards" }] }] },
    { employer: "eBay", roles: [{ title: "Senior Engineer", stories: [{ excerpt: "- Led onboarding." }] }] },
  ]);
});

test("ambiguous digit-leading headers block inheritance without losing the new role", () => {
  const first = "Acme | Engineer\n- Built dashboards";
  for (const header of [" 2U\nManager", "2U\nManager", "Manager\n 2U", "2U | Manager", "Manager | 2U", "500 Global\nManager", "Manager\n500 Global", "7-Eleven\nManager", " 7-Eleven\nManager", "Manager\n7-Eleven", " 1Password\nManager", "42abc\nManager", "Manager\n42abc", "42abc | Manager", "Manager | 42abc"]) {
    const second = header + "\n2023 - Present\n- Led hiring.";
    const work = first + "\n" + second;
    expect(roleBlocks(work)).toEqual([first, second]);
    expect(experienceBlocks("Experience\n" + work)).toEqual([first, second.trim()]);
    expect(localCompanies("Experience\n" + work)).toMatchObject([
      { employer: "Acme", roles: [{ stories: [{ excerpt: "- Built dashboards" }] }] },
      { employer: "", roles: [{ sourceEmployer: "", title: "Manager", dates: "2023 - Present",
        stories: [{ excerpt: "- Led hiring." }] }] },
    ]);
  }
});

test("mixed-case counts stay in the final dated story", () => {
  for (const excerpt of [
    "- Led a\n 12-person QA team",
    "- Built dashboards serving\n12 API clients",
    "- Automated deployments with\n12 GitHub Actions",
    "- Processed\n 10TB of data",
    "- Processed\n10TB of data",
    "- Archived\n 10TB",
    "- Archived\n10TB",
    "- Cut\n 20GB",
    "- Cut\n20GB",
    "- Processed\n 10TB",
    "- Processed\n10TB",
    "- Scaled storage to\n 10TB",
    "- Scaled storage to\n10TB",
  ]) {
    const work = "Acme | Engineer\n2020 - Present\n" + excerpt;
    expect(clearRole(work)).toBe(true);
    expect(localCompanies("Experience\n" + work)).toMatchObject([{
      employer: "Acme", roles: [{ dates: "2020 - Present", stories: [{ excerpt }] }],
    }]);
  }
});

test("dated roles retain wrapped counts and phrases ending in a proper noun", () => {
  for (const excerpt of ["- Led a\n 12-person team", "- Built dashboards serving\nAWS customers in Europe"]) {
    const work = "Acme | Engineer\n2020 - Present\n" + excerpt + "\n- Built tools.";
    expect(roleBlocks(work)).toEqual([work]);
    expect(clearRole(work)).toBe(true);
    expect(localCompanies("Experience\n" + work)).toMatchObject([{
      employer: "Acme", roles: [{ dates: "2020 - Present", stories: [{ excerpt }, { excerpt: "- Built tools." }] }],
    }]);
  }
});

test("flush-left uppercase text between bullets stays with the unfinished claim", () => {
  const excerpt = "- Built dashboards serving\nAWS customers";
  const final = "Acme | Engineer\n2020 - Present\n" + excerpt;
  expect(clearRole(final)).toBe(true);
  expect(localCompanies("Experience\n" + final)).toMatchObject([{
    employer: "Acme", roles: [{ dates: "2020 - Present", stories: [{ excerpt }] }],
  }]);
  const work = final + "\n- Led hiring.";
  expect(roleBlocks(work)).toEqual([work]);
  expect(clearRole(work)).toBe(true);
  expect(localCompanies("Experience\n" + work)).toMatchObject([{
    employer: "Acme", roles: [{ dates: "2020 - Present", stories: [{ excerpt }, { excerpt: "- Led hiring." }] }],
  }]);
});

test("separators inside Markdown links preserve the profile label and destination", () => {
  const value = "https://ada.test/work";
  for (const gap of [" | ", " • ", " · ", " ▪ ", " ● ", " ◦ ", "\t", " - "]) {
    const label = "Portfolio" + gap + "GitHub";
    const link = "[" + label + "](" + value + ")";
    expect(readTemplate(link).links).toEqual([{ label, value }]);
    expect(profileMatcher(link, true)(new Set([value]))).toBe(true);
  }
});

test("separators inside Markdown images cannot expose profile data", () => {
  for (const gap of [" | ", " • ", " · ", " ▪ ", " ● ", " ◦ ", "\t", " - "]) {
    const image = "![Ada" + gap + "portrait@example.test](https://images.example.test/1700000000000.jpg)";
    const row = "# Ada Moreno | " + image + " | ada@example.test";
    expect(readTemplate(row)).toMatchObject({ name: "Ada Moreno", email: "ada@example.test", phone: "", links: [] });
    expect(profileMatcher(row, true)(new Set(["Ada Moreno", "ada@example.test"]))).toBe(false);
  }
});

test("image destinations cannot supply contact fields or count as matched text", () => {
  const image = "![Portrait](https://images.example.test/1700000000000.jpg?owner=other@example.test)";
  for (const separator of [" | ", " "]) {
    const row = ["# Ada Moreno", image, "415-555-0123", "ada@example.test"].join(separator);
    expect(readTemplate(row)).toMatchObject({
      name: "Ada Moreno", email: "ada@example.test", phone: "415-555-0123", links: [],
    });
    expect(profileMatcher(row, true)(new Set(["Ada Moreno", "415-555-0123", "ada@example.test"]))).toBe(false);
  }
});

test("Markdown image resources stay out of profile links and work evidence", () => {
  for (const image of ["![Portrait](https://images.example.test/ada.jpg)", "![](images.example.test/ada.jpg)"]) {
    const row = "# Ada Moreno | " + image + " | [Site](https://ada.test)";
    expect(readTemplate(row).links).toEqual([{ label: "Site", value: "https://ada.test" }]);
    expect(profileMatcher(row, true)(new Set(["Ada Moreno", "https://ada.test"]))).toBe(false);
    expect(clearRole("Acme | Engineer\n- Built " + image)).toBe(false);
  }
});

test("dated roles retain a new employer instead of inheriting the previous company", () => {
  const first = "Acme | Engineer\n- Built dashboards";
  for (const employer of ["Contoso Inc.", "Cedar Labs", "eBay", "adidas AG", "On Running", "acme Labs", "Bank of America", "University of the Arts", "3M"]) {
    for (const title of ["Manager\n2023 - Present", "Manager | 2023 - Present"]) {
      const second = employer + "\n" + title + "\n- Led sales.";
      for (const indent of ["", " "]) {
        const work = first + "\n" + indent + second;
        expect(roleBlocks(work)).toEqual([first, indent + second]);
        expect(experienceBlocks("Experience\n" + work)).toEqual([first, second]);
        expect(localCompanies("Experience\n" + work)).toMatchObject([
          { employer: "Acme", roles: [{ stories: [{ excerpt: "- Built dashboards" }] }] },
          { employer, roles: [{ title: "Manager", dates: "2023 - Present", stories: [{ excerpt: "- Led sales." }] }] },
        ]);
      }
    }
  }
});

test("technology pairs stay in role evidence while bare profile URLs stay out", () => {
  for (const pair of [
    "Node.js/TypeScript", "ASP.NET/C#", "node.js/typescript", "asp.net/c#, SQL",
    "Node.js/TypeScript, React and SQL", "Next.js/React",
  ]) {
    const contribution = "Built " + pair + " services";
    const text = "Experience\nCedar Labs\nEngineer\n- " + contribution + "\n- Led onboarding.\nada.dev/portfolio";
    expect(localCompanies(text)).toMatchObject([{
      employer: "Cedar Labs", roles: [{ stories: [
        { contribution }, { contribution: "Led onboarding." },
      ] }],
    }]);
  }
});

test("profile links remain outside story requests in headings and contributions", () => {
  for (const link of ["Ada.dev/Portfolio", "https://asp.net/docs", "www.ada.dev/work", "[Work](ada.dev/projects)"]) {
    expect(clearRole(link + "\n- Built tools.")).toBe(false);
    expect(clearRole("Cedar Labs | Engineer\n- Built Node.js/TypeScript services " + link)).toBe(false);
  }
});

test("mixed Markdown headers keep every inline URL in source order", () => {
  const text = "# Ada Moreno | ada@example.test https://ada.test https://github.com/ada";
  expect(readTemplate(text)).toMatchObject({
    name: "Ada Moreno", email: "ada@example.test",
    links: [{ value: "https://ada.test" }, { value: "https://github.com/ada" }],
  });
  expect(readTemplate("Work authorization: OPT | ada.dev/work [Code](https://github.com/ada)")).toMatchObject({
    authorization: "OPT",
    links: [{ value: "ada.dev/work" }, { label: "Code", value: "https://github.com/ada" }],
  });
});

test("plain link delimiters stay outside balanced URL targets", () => {
  const text = "# Ada Moreno | https://ada.test, https://github.com/ada; (ada.dev/work_(2024)), (www.ada.test).";
  expect(readTemplate(text).links.map((link) => link.value)).toEqual([
    "https://ada.test", "https://github.com/ada", "ada.dev/work_(2024)", "www.ada.test",
  ]);
  expect(clearRole("Cedar Labs | Engineer\n- See (ada.dev/work_(2024)).")).toBe(false);
});

test("bare profile URLs survive Markdown headings and inline contact fragments", () => {
  for (const header of ["# Ada Moreno | ada.dev/portfolio", "# Ada Moreno | [Portfolio](ada.dev/portfolio)", "# Ada Moreno | ada@example.test ada.dev/portfolio"]) {
    expect(readTemplate(header + "\n415-555-0123")).toMatchObject({
      name: "Ada Moreno", phone: "415-555-0123", links: [{ value: "ada.dev/portfolio" }],
    });
  }
});

test("long image data stays unassigned and cached matches follow profile edits", () => {
  const image = "![avatar](data:image/png;base64," + "A".repeat(100000) + ")";
  expect(profileMatcher(image, false)(new Set())).toBe(false);
  const row = "# Ada Moreno | ada@example.test";
  const matches = profileMatcher(row, true);
  expect(matches(new Set(["Ada Moreno", "ada@example.test"]))).toBe(true);
  expect(matches(new Set(["Ada Moreno", "new@example.test"]))).toBe(false);
  expect(readTemplate("a".repeat(100000) + "@example.test").email).toBe("");
});

test("Markdown autolinks and numeric email addresses keep distinct contact values", () => {
  for (const address of ["ada@example.test", "1234567890@example.test"]) {
    const row = "# Ada Moreno <" + address + "> <https://ada.test>";
    expect(readTemplate(row)).toMatchObject({
      name: "Ada Moreno", email: address, phone: "", links: [{ value: "https://ada.test" }],
    });
    expect(profileMatcher(row, true)(new Set(["Ada Moreno", address, "https://ada.test"]))).toBe(true);
  }
  const email = "1234567890@example.test";
  const phone = "(415) 555-0123";
  for (const contacts of [email + " | " + phone, email + " " + phone, phone + " " + email]) {
    expect(readTemplate("# Ada Moreno | <https://ada.test> | " + contacts)).toMatchObject({
      name: "Ada Moreno", email, phone, links: [{ value: "https://ada.test" }],
    });
  }
  expect(readTemplate(email).phone).toBe("");
  expect(clearRole("Cedar Labs | Engineer\n- See <https://ada.test>")).toBe(false);
});

test("space-separated headers keep names, locations and punctuated Markdown targets", () => {
  const email = "ada@example.test";
  expect(readTemplate("# Ada Moreno ada@example.test https://ada.test")).toMatchObject({
    name: "Ada Moreno", email, links: [{ value: "https://ada.test" }],
  });
  for (const contact of [email, "(415) 555-0123", "https://ada.test"]) {
    expect(readTemplate(`# Ada Moreno ${contact} Oakland, CA`)).toMatchObject({
      name: "Ada Moreno", location: "Oakland, CA",
    });
  }
  expect(readTemplate("Oakland, CA ada@example.test")).toMatchObject({ location: "Oakland, CA", email });
  expect(readTemplate("# Ada Moreno | [Portfolio](https://ada.test), [Code](https://github.com/ada)").links)
    .toEqual([{ label: "Portfolio", value: "https://ada.test" }, { label: "Code", value: "https://github.com/ada" }]);
  expect(readTemplate("ada@example.test Available weekends").name).toBe("");
});

test("dashed headlines stay unassigned between the name and city", () => {
  const row = "# Ada Moreno - Senior Engineer - Oakland, CA | ada@example.test";
  expect(readTemplate(row)).toMatchObject({
    name: "Ada Moreno", location: "Oakland, CA", email: "ada@example.test",
  });
  expect(profileMatcher(row, true)(new Set(["Ada Moreno", "Oakland, CA", "ada@example.test"]))).toBe(false);
});

test("Markdown emphasis preserves individual and grouped contact fields", () => {
  for (const row of ["# **Ada Moreno** | **ada@example.test**", "# **Ada Moreno | ada@example.test**"]) {
    expect(readTemplate(row)).toMatchObject({ name: "Ada Moreno", email: "ada@example.test" });
    expect(profileMatcher(row, true)(new Set(["Ada Moreno", "ada@example.test"]))).toBe(true);
  }
});

test("multiword cities outside the name position count toward profile coverage", () => {
  const email = "ada@example.test";
  const location = "Salt Lake City, UT";
  for (const gap of [" | ", " • ", "\t", " ", " - ", "\n"]) {
    const row = email + gap + location;
    expect(readTemplate(row)).toMatchObject({ name: "", email, location });
    const matches = profileMatcher(row.split("\n").at(-1)!, gap !== "\n");
    expect(matches(new Set([email, location]))).toBe(true);
    expect(matches(new Set([email]))).toBe(false);
  }
});

test("wide contact gaps separate a name from a city without guessing at a single space", () => {
  for (const gap of ["  ", "    ", "\t"]) {
    expect(readTemplate("# Ada Moreno" + gap + "San Francisco, CA ada@example.test")).toMatchObject({
      name: "Ada Moreno", location: "San Francisco, CA", email: "ada@example.test",
    });
  }
  expect(readTemplate("# Ada Moreno Oakland, CA ada@example.test")).toMatchObject({
    name: "", location: "", email: "ada@example.test",
  });
});

test("wide spaces inside an existing location preserve the entire city", () => {
  for (const prefix of ["", "Ada Moreno | ", "Ada Moreno\n", "Name: Ada Moreno | "]) {
    expect(readTemplate(prefix + "San  Francisco, CA | ada@example.test")).toMatchObject({
      name: prefix ? "Ada Moreno" : "", location: "San  Francisco, CA", email: "ada@example.test",
    });
  }
  expect(readTemplate("Ada Moreno\nSalt Lake  City, UT").location).toBe("Salt Lake  City, UT");
});

test("source review warns only when a mixed profile row has unmatched text", async ({ page }) => {
  await page.goto("/experience");
  const complete = "# Ada Moreno 1234567890@example.test San  Francisco, CA <https://ada.test> https://ada.test, (https://github.com/ada)\nSan  Francisco, CA (415) 555-0123 ada.dev/portfolio | [Portfolio](https://ada.test), [Code](https://github.com/ada)";
  const partial = "Ada Moreno Oakland, CA 1234567890@example.test\nAda Moreno | 1234567890@example.test | Available weekends\n1234567890@example.test (415) 555-0123 Available evenings";
  await page.locator("input[type=file]").setInputFiles({
    name: "contacts.md", mimeType: "text/markdown", buffer: Buffer.from(complete + "\n" + partial),
  });
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByText(/Unassigned text found/)).toBeVisible();
  await page.getByText("Review source matches and unassigned text").click();
  await expect(page.locator("article").filter({ hasText: "Profile · Line 1" })).toContainText(complete);
  await expect(page.locator("article").filter({ hasText: "Unassigned" }).locator("p")).toHaveText(partial.split("\n"));
});

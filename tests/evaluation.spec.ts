import { expect, test } from "@playwright/test";
import { adapters } from "../local/runtime";
import {
  completeRewriteFacts,
  isImportedStory,
  linkFinding,
  matchesSelection,
  reviewStories,
} from "../resume/evaluation";
import { runbook, nextRevision, revisions, sameRunbook } from "../resume/rubric";
import { backupConfirmation, confirmedAnswers, containsFact, sourceMetrics, task, supportedNumbers, validateOutput } from "../resume/protocol";
import { compose, rewriteTask } from "../resume/rewrite";
import { appendSection, sourceChecks, newStory, type Draft } from "../resume/store";
import { emptyTemplate } from "../resume/template";

const contribution = "Helped migrate 25 reports.";
const answer = "Reduced review time by 20%.";
const updated = nextRevision([], {
  ...runbook.criteria,
  Impact: "Explain attribution.",
})!;
const review = {
  kind: "review",
  level: "Unspecified",
  role: "General resume",
  criterion: "Impact",
  version: updated.version,
  rubric: updated,
  text: contribution,
} as const;

test("resume revisions are append-only and exact in each review", () => {
  const values = { ...updated.criteria, Overall: "Lead with a decision." };
  const third = nextRevision([updated], values)!;
  expect(sameRunbook(updated, nextRevision([], values))).toBe(false);
  expect(sameRunbook(updated, structuredClone(updated))).toBe(true);
  expect(sameRunbook(undefined, runbook)).toBe(true);
  values.Impact = "Later change";
  expect(third.criteria.Impact).toBe("Explain attribution.");
  expect(updated.criteria.Overall).toBe(runbook.criteria.Overall);
  expect(nextRevision([updated], updated.criteria)).toBeUndefined();
  expect(nextRevision([], { ...values, Impact: " " })).toBeUndefined();
  expect(revisions.parse([updated, third]).map((r) => r.version)).toEqual([
    "Resume review v2",
    "Resume review v3",
  ]);
  for (const history of [[updated, updated], [third], [third, updated]]) {
    expect(revisions.safeParse(history).success).toBe(false);
  }
  expect(task.parse(review)).toEqual(review);
  for (const change of [
    { version: third.version },
    { rubric: undefined },
    {
      version: runbook.version,
      rubric: { ...updated, version: runbook.version },
    },
  ]) {
    expect(task.safeParse({ ...review, ...change }).success).toBe(false);
  }
});

test("only unambiguous evidence belongs to a story and the link pins its original draft", () => {
  const story = { ...newStory(), contribution, wording: "Migrated reports." };
  const rows = reviewStories([
    {
      employer: "Example",
      roles: [
        {
          title: "Engineer",
          dates: "",
          team: "",
          stories: [story],
        },
      ],
    },
  ]);
  const link = linkFinding(review, rows, contribution, 7)!;
  expect(link).toMatchObject({
    storyId: story.id,
    revision: 7,
    rubric: updated,
  });
  expect(linkFinding(review, rows, "5 reports", 7)).toBeUndefined();
  expect(linkFinding(review, rows, "Example", 7)).toBeUndefined();
  expect(linkFinding(review, rows, story.wording, 7)).toBeUndefined();
  expect(
    linkFinding(review, [...rows, ...rows], contribution, 7),
  ).toBeUndefined();
  story.wording = "Changed";
  expect(link.selection[0].snapshot).not.toContain("Changed");
  const sibling = {
    ...story,
    id: crypto.randomUUID(),
    contribution: "Created alerts.",
  };
  const group = [
    {
      employer: "Example",
      roles: [
        {
          title: "Engineer",
          dates: "",
          team: "",
          stories: [story, sibling],
        },
      ],
    },
  ];
  const selection = reviewStories(group);
  const comparative = linkFinding(review, selection, contribution, 8)!;
  expect(matchesSelection(comparative, selection)).toBe(true);
  sibling.contribution = contribution;
  const duplicates = reviewStories(group);
  expect(matchesSelection(comparative, duplicates)).toBe(false);
  expect(duplicates[0].snapshot).not.toEqual(duplicates[1].snapshot);
});

test("rewrite proposals prefer exact repeated roles over longer numeric prefixes", () => {
  for (const newline of ["\n", "\r\n"]) {
    const block = "Acme | Engineer" + newline + "- Saved 3";
    const longer = block + "0 hours.";
    const item = {
      employer: "Acme", title: "Engineer", team: "", dates: "",
      context: "", contribution: "Saved 3", outcome: "", excerpt: "Saved 3", wording: "Saved 3",
    };
    const draft: Draft = {
      companies: [], template: emptyTemplate(), revision: 0, findings: [], receipts: [],
    };
    const source = (...roles: string[]) => ["Experience", ...roles].join(newline);
    appendSection(draft, { stories: [item] }, block, sourceChecks({ text: source(block, longer) }));
    const proposal = draft.companies[0].roles[0].stories[0];
    const narrow = block + newline + "- Built tools.";
    const split = block + newline + "million | projected savings";
    for (const reverse of [false, true]) {
      const pair = (a: string, b: string) => reverse ? source(b, a) : source(a, b);
      expect(completeRewriteFacts(proposal, pair(block, longer))).toBe(true);
      expect(completeRewriteFacts(proposal, pair(narrow, block + " hours."))).toBe(false);
      expect(completeRewriteFacts(proposal, pair(block, split))).toBe(false);
    }
    expect(completeRewriteFacts(proposal, source(longer))).toBe(false);
  }
});

test("manual import fragments cannot discard negation or qualifications in rewrites", () => {
  const facts = {
    context: "Did not lead the migration.",
    contribution: "Supported the pilot only.",
    outcome: "Expected savings remained unverified.",
  };
  const block = "Cedar Labs | Engineer\n- " + Object.values(facts).join("\n- ");
  const source = "Experience\n" + block;
  const item = {
    ...facts, employer: "Cedar Labs", title: "Engineer", team: "", dates: "",
    excerpt: block, wording: facts.contribution,
  };
  function imported(patch: Partial<typeof item>, text = block) {
    const output = validateOutput({ kind: "import", text }, { stories: [{ ...item, ...patch }] });
    if (!output || !("stories" in output)) throw Error("Expected an accepted manual import");
    const draft: Draft = {
      companies: [], template: emptyTemplate(), revision: 0, findings: [], receipts: [],
    };
    appendSection(draft, output, text, sourceChecks({ text: source }));
    return draft.companies[0].roles[0].stories[0];
  }
  expect(isImportedStory(imported({}))).toBe(true);
  expect(completeRewriteFacts(imported({}), source)).toBe(true);
  const first = block.split("\n- Supported")[0];
  const narrow = imported({ excerpt: first, context: "", contribution: facts.context, outcome: "" }, first);
  expect(completeRewriteFacts(narrow, source)).toBe(true);
  const markdown = "Experience\n### " + block;
  expect(completeRewriteFacts(narrow, markdown)).toBe(true);
  expect(completeRewriteFacts(imported({}), markdown)).toBe(true);
  expect(completeRewriteFacts(narrow, source.replace(first, first.replace("migration.", "migration")))).toBe(false);
  const firstTwo = block.split("\n- Expected")[0];
  expect(completeRewriteFacts(imported({
    excerpt: firstTwo, outcome: "",
  }, firstTwo), source)).toBe(true);
  const prefix = first.slice(0, -1);
  const cut = imported({
    contribution: facts.context.slice(0, -1), excerpt: prefix, context: "", outcome: "",
  }, prefix);
  expect(completeRewriteFacts(cut, markdown)).toBe(false);
  expect(completeRewriteFacts(cut, "Experience\n" + prefix + "\n  without supervision.")).toBe(false);
  for (const patch of [
    { context: "lead the migration." },
    { contribution: "Supported the pilot" },
    { outcome: "Expected savings" },
  ]) {
    expect(completeRewriteFacts(imported(patch), source)).toBe(false);
  }
  const truncated = block.split(" remained")[0];
  expect(completeRewriteFacts(imported({
    excerpt: truncated, outcome: "Expected savings",
  }, truncated), source)).toBe(false);
});

test("both the provider adapter and client reject unsupported or unchecked rewrites", () => {
  const input = rewriteTask.parse({
    kind: "resumeRewrite",
    rubric: updated,
    criterion: review.criterion,
    role: review.role,
    level: review.level,
    excerpt: contribution,
    answer,
    contribution,
    context: "",
    outcome: "",
    wording: contribution,
  });
  expect(
    rewriteTask.safeParse({ ...input, excerpt: "5 reports." }).success,
  ).toBe(false);
  expect(rewriteTask.safeParse({ ...input, profile: "Private" }).success).toBe(
    false,
  );
  const valid = {
    safe: true,
    order: ["contribution", "answer"],
    checks: {
      Scope: "Migration scope clear.",
      Impact: "Time saved.",
      Overall: "Contribution first.",
    },
  };
  const engine = "claude-sonnet-5-6";
  function verify(value: unknown, task = input) {
    return adapters.claude.parse(
      JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        structured_output: value,
        modelUsage: { [engine]: {} },
      }),
      engine,
      task,
    ).feedback;
  }
  expect(verify(valid)).toEqual(valid);
  const dependent = {
    ...input, context: "I did not", contribution: "lead the migration",
    excerpt: "lead the migration", answer: "I tested the rollout.",
    wording: "I did not lead the migration",
  };
  for (const order of [["contribution", "context", "answer"], ["context", "answer", "contribution"]]) {
    expect(verify({ ...valid, order }, dependent)).toBeUndefined();
    expect(compose(dependent, { ...valid, order })).toBeUndefined();
  }
  const intact = { ...valid, order: ["context", "contribution", "answer"] };
  expect(verify(intact, dependent)).toEqual(intact);
  expect(compose(dependent, intact)?.wording).toBe("I did not lead the migration. I tested the rollout.");
  const measured = {
    ...dependent, context: "", contribution: "Reduced latency by 40%", outcome: "in simulations only",
    excerpt: "Reduced latency", wording: "Reduced latency by 40% in simulations only",
  };
  expect(compose(measured, { ...valid, order: ["outcome", "contribution", "answer"] })).toBeUndefined();
  expect(compose(measured, { ...valid, order: ["answer", "contribution", "outcome"] })).toBeUndefined();
  expect(compose(measured, { ...valid, order: ["contribution", "outcome", "answer"] })?.wording)
    .toBe("Reduced latency by 40% in simulations only. I tested the rollout.");
  const qualification = "This figure was a projection only.";
  for (const key of ["outcome", "previousAnswers"]) {
    const projected = rewriteTask.parse({
      ...measured, contribution: "Reduced latency by 40%.", answer: "Reduced costs by 10%.",
      wording: "Reduced latency by 40%. " + qualification,
      outcome: key === "outcome" ? qualification : "",
      previousAnswers: key === "previousAnswers" ? [qualification] : undefined,
    });
    const interrupted = { ...valid, order: ["contribution", "answer", key] };
    expect(verify(interrupted, projected)).toBeUndefined();
    expect(compose(projected, interrupted)).toBeUndefined();
    const together = { ...valid, order: ["contribution", key, "answer"] };
    expect(verify(together, projected)).toEqual(together);
    expect(compose(projected, together)?.wording).toBe(
      "Reduced latency by 40%. This figure was a projection only. Reduced costs by 10%.",
    );
  }
  const previousAnswers = ["Saved 30% in simulations only.", "Production results are unknown."];
  const successive = rewriteTask.parse({ ...input, previousAnswers });
  expect(verify(valid, successive)).toBeUndefined();
  expect(compose(successive, valid)).toBeUndefined();
  const retained = { ...valid, order: ["contribution", "previousAnswers", "answer"] };
  expect(verify(retained, successive)).toEqual(retained);
  const proposal = compose(successive, retained)!;
  expect(proposal.wording).toBe(
    "Helped migrate 25 reports. Saved 30% in simulations only. Production results are unknown. Reduced review time by 20%.",
  );
  expect(supportedNumbers({ ...input, ...proposal })).toBe(true);
  expect(supportedNumbers({ ...input, ...proposal, wording: "Saved 30%." })).toBe(false);
  const qualified = {
    ...input, context: "In simulations only.", outcome: "Production results are unknown.",
  };
  const complete = { ...valid, order: ["context", "contribution", "outcome", "answer"] };
  for (const key of complete.order) {
    const partial = { ...valid, order: complete.order.filter(field => field !== key) };
    expect(verify(partial, qualified)).toBeUndefined();
    expect(compose(qualified, partial)).toBeUndefined();
  }
  expect(verify(complete, qualified)).toEqual(complete);
  expect(compose(qualified, complete)?.wording).toBe(
    "In simulations only. Helped migrate 25 reports. Production results are unknown. Reduced review time by 20%.",
  );
  const repeated = { ...input, context: "  " + contribution, outcome: answer };
  const distinct = { ...valid, order: ["context", "outcome"] };
  expect(verify(distinct, repeated)).toBeUndefined();
  expect(compose(repeated, complete)?.wording).toBe([contribution, contribution, answer, answer].join(" "));
  const projections = {
    ...input, context: "Reduced latency by 40%.", contribution: qualification,
    outcome: "Reduced costs by 10%.", answer: qualification, excerpt: "Reduced latency",
  };
  const missing = { ...valid, order: ["context", "contribution", "outcome"] };
  expect(verify(missing, projections)).toBeUndefined();
  expect(compose(projections, missing)).toBeUndefined();
  expect(verify(complete, projections)).toEqual(complete);
  expect(compose(projections, complete)?.wording).toBe(
    "Reduced latency by 40%. This figure was a projection only. Reduced costs by 10%. This figure was a projection only.",
  );
  const prior = [qualification, "Reduced costs by 10%.", qualification];
  const again = compose({ ...input, previousAnswers: prior, answer: qualification }, retained)!;
  expect(again.wording).toBe(
    "Helped migrate 25 reports. This figure was a projection only. Reduced costs by 10%. This figure was a projection only. This figure was a projection only.",
  );
  expect(confirmedAnswers(again)).toEqual([...prior, qualification]);
  const wording = contribution + " " + answer;
  expect(compose(input, valid)?.wording).toBe(wording);
  const confirmation = { answer, wording };
  expect(supportedNumbers({ ...input, wording, confirmation })).toBe(true);
  expect(
    supportedNumbers({
      ...input,
      wording: "Delivered 20% growth.",
      confirmation,
    }),
  ).toBe(false);
  for (const change of [
    { safe: false },
    { checks: { ...valid.checks, Impact: "" } },
    { wording: "Led a migration." },
    { order: ["answer", "contribution"] },
    { order: ["contribution"] },
    { order: ["contribution", "answer", "answer"] },
    { order: ["context", "contribution", "answer"] },
  ]) {
    expect(verify({ ...valid, ...change })).toBeUndefined();
    expect(compose(input, { ...valid, ...change })).toBeUndefined();
  }
});

test("automatic links require one complete occurrence across the submitted selection", () => {
  for (const [contribution, excerpt] of [
    ["Filled Acme · Engineer openings.", "Acme · Engineer"],
    ["Repeated tools.\n\nBeta in the report.", "tools.\n\nBeta"],
    ["Managed hiring and hiring.", "hiring"],
    ["Go Go Go", "Go Go"],
  ]) {
    const rows = reviewStories([
      { employer: "Acme", roles: [{ title: "Engineer", team: "", dates: "",
        stories: [{ ...newStory(), contribution: "Built tools." }] }] },
      { employer: "Beta", roles: [{ title: "Manager", team: "", dates: "",
        stories: [{ ...newStory(), contribution }] }] },
    ]);
    const input = { ...review, text: "Acme · Engineer · Built tools.\n\nBeta · Manager · " + contribution };
    const feedback = { finding: "Clarify responsibilities.", excerpt };
    expect(validateOutput(input, feedback)).toEqual(feedback);
    expect(linkFinding(input, rows, excerpt, 1), excerpt).toBeUndefined();
    expect(linkFinding(input, rows, "Built tools.", 1)?.storyId).toBe(rows[0].id);
  }
});

test("a trailing quantity cannot hide the next employer or role in automatic evidence", () => {
  for (const excerpt of ["X", "X · Manager", "3"]) {
    const contributions = ["Led a team of 3", "Built tools.", "Published reports on " + excerpt + "."];
    const metadata = [["Acme", "Engineer"], ["X", "Manager"], ["Beta", "Analyst"]];
    const rows = reviewStories(metadata.map(([employer, title], i) => ({
      employer, roles: [{ title, team: "", dates: "",
        stories: [{ ...newStory(), contribution: contributions[i] }] }],
    })));
    const lines = metadata.map((fields, i) => [...fields, contributions[i]].join(" · "));
    const input = { ...review, text: lines.join("\n\n") };
    const feedback = { finding: "Clarify responsibilities.", excerpt };
    expect(validateOutput(input, feedback)).toEqual(feedback);
    expect(linkFinding(input, rows, excerpt, 1, metadata.flat()), excerpt).toBeUndefined();
    expect(linkFinding(input, rows, "Built tools.", 1, metadata.flat())?.storyId).toBe(rows[1].id);
  }
});

test("monetary evidence keeps currency, bounds, signs and scale together", () => {
  const facts = { context: "", contribution: "Reduced costs.", outcome: "" };
  for (const [amount, truncated] of [
    ["≥$2 million", "$2 million"], ["≥$2 million", "≥2 million"], ["$2 million", "€2 million"],
    ["<= − € 2M", "€ 2M"], ["≈ £ -2.5K", "-2.5K"], ["-$2", "$2"], ["$+2", "+2"],
    ["＞＝￥２", "２"], ["₹\n  5 million", "5 million"], ["2 million €", "2 million"],
    ["− 2 million €", "2 million €"], ["≤ − 3 million €", "− 3 million €"],
    ["- 2 €", "2 €"], ["+ 2 €", "2 €"], ["－　２ ￥", "２ ￥"],
    ["- $2", "$2"], ["+ $2", "$2"], ["− 2 €–− 1 €", "− 1 €"],
    ["20K\n€+", "20K"], ["20K\r\n  €＋", "20K\r\n  €"],
    ["20K€+", "20K€"], ["20K€＋", "20K€"], ["≥ 20K €+", "20K €+"],
    ["$2 - $5", "$2"], ["−€5–−€2", "−€2"], ["$20+", "20+"],
  ]) {
    const wording = "Saved " + amount + ".";
    expect(containsFact(amount, truncated)).toBe(false);
    expect(containsFact(wording, amount)).toBe(true);
    expect(containsFact(wording, truncated)).toBe(false);
    expect(supportedNumbers({ ...facts, contribution: wording, wording: truncated })).toBe(false);
    expect(supportedNumbers({ ...facts, wording, confirmation: { wording, answer: truncated } })).toBe(false);
    expect(backupConfirmation({ ...facts, wording, confirmation: { wording, answer: wording + " Private 55." } }))
      .toEqual({ wording, metrics: [amount] });
  }
});

test("wrapped signs and lower bounds remain part of confirmed evidence", () => {
  const facts = { context: "", contribution: "Reviewed funding.", outcome: "" };
  for (const [amount, clipped] of [
    ["−\n4%", "4%"], ["≤ -\r\n  4%", "4%"], ["＋\u2028 4%", "4%"],
    ["−\n$2M", "$2M"], ["$\n− 2M", "− 2M"], ["$-\n2M", "2M"],
    ["20K€\n＋", "20K€"], ["20K\r\n  +", "20K"], ["20\n＋%", "20"],
  ]) {
    const wording = "Net change was " + amount + ".";
    expect(containsFact(wording, clipped), amount).toBe(false);
    expect(containsFact(wording, amount)).toBe(true);
    expect(supportedNumbers({ ...facts, wording: clipped, contribution: wording })).toBe(false);
    expect(supportedNumbers({ ...facts, wording: clipped, confirmation: { wording: clipped, answer: wording } })).toBe(false);
    expect(backupConfirmation({ ...facts, wording, confirmation: { wording, answer: wording } }))
      .toEqual({ wording, metrics: [amount] });
  }
  for (const text of ["20K\n\n+", "20K\n+ 5", "20K\n＋ 5", "20K\n+ Built reports."])
    expect(containsFact(text, "20K")).toBe(true);
  expect(containsFact("−\n\n4%", "4%")).toBe(true);
});

test("wrapped currency stops at separate bullets, paragraphs and roles", () => {
  for (const separator of ["\n- ", "\n2. ", "\n\n"]) {
    const text = "Managed 20K" + separator + "€+ in funding";
    expect(containsFact(text, "20K", sourceMetrics(text))).toBe(true);
  }
  const roles = "Managed 20K\n€ Finance | Manager";
  expect(containsFact(roles, "20K", sourceMetrics(roles, new Set([1])))).toBe(true);
});

test("comparison and approximation qualifiers stay with the visible metric", () => {
  const facts = { context: "", contribution: "Maintained uptime.", outcome: "" };
  for (const operator of ["<", ">", "<=", ">=", "≤", "≥", "~", "≈", "＜", "＞", "＜＝", "＞＝", "～", "≦", "≧"]) {
    for (const gap of ["", " ", "\u00a0", "\n  "]) {
      const exact = "99.9%";
      const token = operator + gap + exact;
      const wording = "Maintained " + token + " uptime.";
      expect(containsFact(wording, exact)).toBe(false);
      expect(containsFact(wording, token)).toBe(true);
      expect(supportedNumbers({ ...facts, contribution: wording, wording: exact })).toBe(false);
      expect(supportedNumbers({ ...facts, wording, confirmation: { wording, answer: exact } })).toBe(false);
      expect(supportedNumbers({ ...facts, wording, confirmation: { wording, metrics: [exact] } })).toBe(false);
      const answer = "Private detail for 12 services: " + operator + exact;
      expect(backupConfirmation({ ...facts, wording, confirmation: { wording, answer } }))
        .toEqual({ wording, metrics: [token] });
    }
  }
});

test("metric evidence distinguishes lower bounds from exact counts and addition", () => {
  const facts = { context: "", contribution: "Supported teams.", outcome: "" };
  for (const count of ["20+", "20＋"]) {
    const wording = `Received ${count} 5-star reviews.`;
    const exact = "Received 20 5-star reviews.";
    expect(containsFact(wording, "Received 20")).toBe(false);
    expect(containsFact(wording, "Received " + count)).toBe(true);
    expect(supportedNumbers({ ...facts, contribution: wording, wording: exact })).toBe(false);
    expect(supportedNumbers({ ...facts, wording, confirmation: { wording, answer: exact } })).toBe(false);
    expect(backupConfirmation({ ...facts, wording, confirmation: { wording, answer: wording } }))
      .toEqual({ wording, metrics: [count, "5"] });
  }
  for (const [qualified, exact] of [
    ["20+", "20"], ["5K＋", "5K"], ["30%+", "30%"], ["20K€+", "20K€"],
    ["≤ − 4%", "4%"], ["≤ − 4%", "− 4%"], ["− 4%", "4%"], ["＋ 4%", "4%"],
  ]) {
    for (const [answer, wording] of [[qualified, exact], [exact, qualified]]) {
      expect(supportedNumbers({ ...facts, contribution: answer, wording })).toBe(false);
      expect(supportedNumbers({ ...facts, wording, confirmation: { wording, answer } })).toBe(false);
      expect(supportedNumbers({ ...facts, wording, confirmation: { wording, metrics: [answer] } })).toBe(false);
    }
  }
  for (const [wording, metrics] of [
    ["20% + 5%", ["20%", "5%"]], ["20K€ + 5K€", ["20K€", "5K€"]],
    ["20 + 5 €", ["20", "5 €"]], ["20 € + 5 €", ["20 €", "5 €"]],
    ["20 million + $5", ["20 million", "$5"]],
    ["20K€+ 5K€", ["20K€", "5K€"]], ["$20K＋\n5K€", ["$20K", "5K€"]],
    ["$20K+$5K", ["$20K", "+$5K"]], ["$20K\n+$5K", ["$20K", "+$5K"]],
    ["20K€＋￥５", ["20K€", "＋￥５"]], ["20K€\r\n  ＋£ .5M", ["20K€", "＋£ .5M"]],
    ["20 + 5", ["20", "5"]], ["20+5", ["20", "+5"]], ["20＋.5", ["20", "＋.5"]],
    ["20 ＋ 5", ["20", "5"]], ["20＋5", ["20", "＋5"]],
  ] as const) {
    expect(backupConfirmation({ ...facts, wording, confirmation: { wording, answer: wording } }))
      .toEqual({ wording, metrics });
  }
});

test("a monetary descriptor keeps the preceding count qualified", () => {
  for (const price of ["$1M", "1M€", "1 million\n€"]) {
    for (const count of ["20+", "20＋"]) {
      for (const gap of [" ", "\u00a0", "\n", "\r\n  "]) {
        const wording = "Closed " + count + gap + price + " deals.";
        const exact = "Closed 20 " + price + " deals.";
        const facts = { contribution: "Closed deals.", context: "", outcome: "" };
        const confirmation = { wording, answer: wording + " Private 55." };
        const saved = { wording, metrics: [count, price] };
        expect(backupConfirmation({ ...facts, wording, confirmation })).toEqual(saved);
        expect(backupConfirmation({ ...facts, wording, confirmation: saved })).toEqual(saved);
        expect(containsFact(wording, "Closed " + count)).toBe(true);
        expect(containsFact(wording, "Closed " + count + gap)).toBe(true);
        expect(containsFact(wording, "Closed 20")).toBe(false);
        expect(supportedNumbers({ ...facts, contribution: wording, wording: exact })).toBe(false);
        expect(supportedNumbers({ ...facts, contribution: exact, wording })).toBe(false);
        expect(supportedNumbers({ ...facts, wording: exact, confirmation: { wording: exact, answer: wording } })).toBe(false);
      }
    }
  }
});

test("monetary citations keep their source boundary through trailing whitespace", () => {
  for (const gap of [" ", "\t", "\u00a0", "\n", "\r\n  "]) {
    for (const operand of ["$5K", "5K€"]) {
      const excerpt = "Managed $20K+" + gap;
      const text = "Acme | Engineer\n- " + excerpt + operand;
      expect(containsFact(text, excerpt)).toBe(false);
      expect(sourceChecks({ text }).contains(excerpt)).toBe(false);
      expect(containsFact(text, excerpt + operand)).toBe(true);
      expect(containsFact(text + "\n- " + excerpt + "in funding.", excerpt)).toBe(true);
    }
  }
});

test("monetary addition supplies no lower bound in facts or confirmations", () => {
  for (const first of ["$20K", "20K€", "20"]) {
    const operators = ["+", "＋", "\n+", "\r\n  ＋"];
    if (first !== "20") operators.push("+ ", "+\n");
    for (const second of ["$5K", "5K€", "5 million €", "5K\n€", "5K+€", "5K€+"]) {
      for (const operator of operators) {
        const contribution = first + operator + second;
        const wording = first + "+";
        const item = { context: "", contribution, outcome: "", wording };
        expect(containsFact(contribution, first), contribution).toBe(true);
        expect(containsFact(contribution, first + operator.trimEnd())).toBe(false);
        expect(supportedNumbers(item)).toBe(false);
        const confirmed = { ...item, contribution: "Managed budgets.", confirmation: { wording, answer: contribution } };
        expect(supportedNumbers(confirmed)).toBe(false);
        expect(backupConfirmation(confirmed)).toBeUndefined();
      }
    }
  }
});

test("automatic review accepts a final quantity but rejects a truncated wrapped metric", () => {
  const feedback = { finding: "Clarify responsibilities.", excerpt: "Led a team of 3" };
  const engine = "claude-sonnet-5-6";
  const claude = JSON.stringify({
    type: "result", subtype: "success", is_error: false,
    structured_output: feedback, modelUsage: { [engine]: {} },
  });
  const codex = [
    { type: "thread.started", thread_id: "synthetic" },
    { type: "turn.started" },
    { type: "item.completed", item: { type: "agent_message", text: JSON.stringify(feedback) } },
    { type: "turn.completed", usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 6 } },
  ].map(event => JSON.stringify(event)).join("\n");
  for (const [suffix, expected] of [
    ["\n\nX · Manager · Built tools.", feedback],
    ["\nX the previous size.", undefined],
    ["\n000 people.", undefined],
  ] as const) {
    const input = { ...review, text: "Acme · Engineer · Led a team of 3" + suffix };
    expect(validateOutput(input, feedback)).toEqual(expected);
    expect(adapters.claude.parse(claude, engine, input).feedback).toEqual(expected);
    expect(adapters.codex.parse(codex, "gpt-6.2-sol", input).feedback).toEqual(expected);
  }
});

test("review links and rewrite requests require complete evidence terms", () => {
  const stories = ["Built Java services.", "Built JavaScript dashboards."].map(
    contribution => ({ ...newStory(), contribution }),
  );
  const rows = reviewStories([{
    employer: "Example", roles: [{ title: "Engineer", team: "", dates: "", stories }],
  }]);
  for (const text of [stories.map(s => s.contribution).join("\n"), rows.map(row => row.fields)]) {
    expect(linkFinding({ ...review, text }, rows, "Java", 1)?.storyId).toBe(stories[0].id);
    expect(linkFinding({ ...review, text }, rows.slice(1), "Java", 1)).toBeUndefined();
  }
  for (const [text, excerpt, valid] of [
    ["Built dashboards.", ".", false],
    ["!!!", "!!!", false],
    ["。", "。", false],
    ["分析", "分析", true],
    ["１２", "１２", true],
    ["JavaScript", "Java", false],
    ["TypeScript", "Script", false],
    ["éJava", "Java", false],
    ["Cafe\u0301", "Cafe", false],
    ["Used C++.", "C", false],
    ["Built Node.js services", "Node", false],
    ["Managed $20K + $5K.", "+ $5K", false],
    ["Managed $20K + $5K. Net change was + $5K.", "+ $5K", true],
    ["Reduced by 25%", "25", false],
    ["JavaScript, Java.", "Java", true],
    ["Used (C++), Node.js.", "C++", true],
    ["Reduced by 25%.", "25%", true],
    ["“Café”", "Café", true],
  ] as const) {
    const row = { ...rows[0], story: { ...stories[0], contribution: text } };
    for (const selection of [text, [{ ...row.fields, contribution: text }]])
      expect(!!linkFinding({ ...review, text: selection }, [row], excerpt, 1), text).toBe(valid);
    const output = validateOutput({ ...review, text }, { finding: "What changed?", excerpt });
    expect(!!output, text).toBe(valid);
    const request = rewriteTask.safeParse({
      kind: "resumeRewrite", rubric: updated, criterion: review.criterion,
      role: review.role, level: review.level, excerpt, answer,
      contribution: text, context: "", outcome: "", wording: "",
    });
    expect(request.success, text).toBe(valid);
  }
});

test("imported rewrite facts follow consecutive passages in the cited source", () => {
  const latency = "Reduced latency by 40%.";
  const projection = "This figure was a projection only.";
  const costs = "Reduced costs by 10%.";
  const block = "Cedar Labs | Engineer\n- " + [latency, projection, costs].join("\n- ");
  function eligible(context: string, contribution: string, outcome: string, text = block, excerpt = text) {
    const source = "Experience\n" + text;
    const output = validateOutput({ kind: "import", text }, { stories: [{
      employer: "Cedar Labs", title: "Engineer", team: "", dates: "",
      context, contribution, outcome, excerpt, wording: contribution,
    }] });
    if (!output || !("stories" in output)) throw Error("Expected an accepted manual import");
    const draft: Draft = {
      companies: [], template: emptyTemplate(), revision: 0, findings: [], receipts: [],
    };
    appendSection(draft, output, text, sourceChecks({ text: source }));
    return completeRewriteFacts(draft.companies[0].roles[0].stories[0], source);
  }
  const negative = "Cedar Labs | Engineer\n- Did not lead the migration.\n- Led hiring.";
  const duplicate = negative + "\n- lead the migration.\n- Led hiring.";
  expect(eligible("", "lead the migration.", "Led hiring.", duplicate, negative)).toBe(false);
  expect(eligible(latency, costs, projection)).toBe(false);
  expect(eligible(latency, costs, "")).toBe(false);
  expect(eligible("", latency, costs)).toBe(false);
  expect(eligible(latency, latency, projection)).toBe(false);
  expect(eligible(latency, projection, costs)).toBe(true);
  expect(eligible("", latency, "", block, latency)).toBe(true);
  expect(eligible("", costs, "", block, costs)).toBe(true);
  expect(eligible("", latency, projection)).toBe(true);
  expect(eligible(projection, costs, "")).toBe(true);
  const repeated = block + "\n- " + latency + "\n- " + costs;
  expect(eligible(latency, costs, "", repeated, block)).toBe(false);
  expect(eligible(latency, costs, "", repeated, latency + "\n- " + costs)).toBe(true);
});

test("selected role and story titles disambiguate manual evidence without becoming evidence", () => {
  const rows = reviewStories([
    { employer: "Acme", roles: [{
      title: "Engineer", team: "Platform", location: "Boston", dates: "2022",
      stories: [{ ...newStory(), title: "Hiring", contribution: "Built tools." }],
    }] },
    { employer: "Beta", roles: [{
      title: "Manager", team: "", dates: "",
      stories: [{ ...newStory(), contribution: "Hiring an Engineer from Acme for Platform in Boston in 2022." }],
    }] },
  ]);
  for (const excerpt of ["Acme", "Engineer", "Platform", "Boston", "2022", "Hiring"]) {
    const feedback = { finding: "Clarify responsibilities.", excerpt };
    const input = { ...review, text: rows.map(row => row.fields) };
    expect(validateOutput(input, feedback)).toEqual(feedback);
    expect(linkFinding(input, rows, excerpt, 1), excerpt).toBeUndefined();
    expect(validateOutput({ ...review, text: [rows[0].fields] }, feedback)).toBeUndefined();
    expect(linkFinding({ ...review, text: [rows[1].fields] }, rows.slice(1), excerpt, 1)?.storyId).toBe(rows[1].id);
  }
});

test("manual evidence quotes one story field and leaves shared quotes in the summary", () => {
  const stories = ["Reduced delays.", "Improved visibility."].map(outcome => ({
    ...newStory(), title: "Reporting", context: "During rollout.",
    contribution: "Built dashboards.", outcome, wording: "Created reports.",
  }));
  const rows = reviewStories([{
    employer: "Cedar Labs", roles: [{ title: "Engineer", dates: "", team: "", stories }],
  }]);
  const input = { ...review, text: rows.map(row => row.fields) };
  const engine = "claude-sonnet-5-6";
  for (const excerpt of [
    "Story", "Context", "Contribution", "Outcome", "Draft wording",
    "Contribution: Built dashboards.", "Cedar Labs · Engineer",
    "During rollout.\nContribution: Built dashboards.", "Created reports.\n\nCedar Labs",
  ]) {
    const feedback = { finding: "What changed?", excerpt };
    expect(validateOutput(input, feedback), excerpt).toBeUndefined();
    expect(adapters.claude.parse(JSON.stringify({
      type: "result", subtype: "success", is_error: false,
      structured_output: feedback, modelUsage: { [engine]: {} },
    }), engine, input).feedback, excerpt).toBeUndefined();
  }
  for (const excerpt of ["During rollout.", "Built dashboards.", "Reduced delays.", "Created reports."]) {
    const feedback = { finding: "What changed?", excerpt };
    expect(validateOutput(input, feedback)).toEqual(feedback);
  }
  expect(linkFinding(input, rows, "Built dashboards.", 1)).toBeUndefined();
  expect(linkFinding(input, rows, "Reduced delays.", 1)?.storyId).toBe(stories[0].id);
  const literal = { ...rows[0].fields, context: "Contribution: verified locally." };
  const feedback = { finding: "What changed?", excerpt: "Contribution" };
  expect(validateOutput({ ...review, text: [literal] }, feedback)).toEqual(feedback);
  expect(validateOutput({ ...review, text: "Cedar Labs · Engineer · Built dashboards." },
    { ...feedback, excerpt: "Cedar Labs" })).toBeDefined();
});

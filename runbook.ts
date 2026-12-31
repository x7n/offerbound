import type { Company, Role } from "./plan";
import { categoryLabels, type Prompt } from "./interviews";

export const rubricVersion = 1;
export const noRoleTarget = "No role · General baseline";
export const criteria = {
  "Context and stakes": [
    "Identify who was affected and the risk",
    "Dismiss a known risk without checking it",
  ],
  "Personal ownership": [
    "Name your own action and responsibility",
    "Pass responsibility on without a handoff",
  ],
  Judgment: [
    "Compare options and justify the decision",
    "Ignore a known constraint in the choice",
  ],
  Collaboration: [
    "Explain how input changed or confirmed a plan",
    "Exclude an affected partner despite a known dependency",
  ],
  "Outcome and follow-through": [
    "Describe an observable result and how you checked it",
    "Claim success despite a known failure without follow-up",
  ],
};
export const levels = {
  junior:
    "With guidance, solve a scoped task, explain a choice and check its immediate effect.",
  senior:
    "Independently own a team outcome, weigh trade-offs and verify impact.",
  staff:
    "Resolve ambiguity across teams, align decisions and verify lasting impact.",
};
const general = "General baseline · Describe a concrete decision, your contribution and its effect.";

export function anchors(question: Prompt, role?: Role, practiceLevel?: string) {
  const level = (practiceLevel ?? role?.level)?.trim().toLowerCase();
  const engineering = /\b(engineer|developer|sre)$/i.test(role?.title.trim() ?? "");
  const anchor =
    (practiceLevel || engineering) &&
    (level === "junior" || level === "senior" || level === "staff")
      ? "Engineering · " + levels[level]
      : general;

  const mapped = practiceLevel && question.categoryIds?.length ? question.categoryIds : [];
  const rules = Object.entries(criteria)
    .filter(
      ([name]) =>
        !question.criteria?.length || question.criteria.includes(name),
    )
    .map(([name, [meets, below]]) => ({
      name,
      expectation: [
        anchor,
        "Meets bar: " + meets + ".",
        "Below bar: " + below + ".",
        "Insufficient evidence: the answer does not establish this behavior.",
      ].join(" "),
    }));
  if (!mapped.length) return rules;
  return mapped.map(id => ({
    name: categoryLabels[id],
    expectation: "Assess " + categoryLabels[id] + " using the relevant evidence from these checks. " +
      rules.map(r => r.name + ": " + r.expectation).join(" "),
  }));
}

export function documentedSignals(company: Pick<Company, "signals">) {
  return (company.signals ?? [])
    .filter((signal) => signal.source.trim() || signal.notes.trim())
    .map((signal) => ({
      signal,
      expectation: [
        "Company signal: " + signal.name,
        "Source: " + (signal.source || "Candidate"),
        "Candidate notes: " + signal.notes,
        "Example in action: " + (signal.example || "None recorded"),
      ].join("\n"),
    }));
}

export function signalExpectation(expectation: string) {
  return expectation + "\nConnect only observed behavior to this signal. Missing evidence is insufficient.";
}

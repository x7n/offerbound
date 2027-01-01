import Router from "next/router";
import type { Session } from "./interviews";
import {
  questions,
  type Company,
  type Plan,
  type Role,
  type Workspace,
} from "./plan";

export function sameRole(a?: Role, b?: Role) {
  return (
    a?.id === b?.id &&
    a?.title === b?.title &&
    a?.level === b?.level &&
    a?.location === b?.location
  );
}

export function roleName(role: Role) {
  const value = (text: string) =>
    text.includes("·") || text.startsWith('"') ? JSON.stringify(text) : text;
  return [
    "Role: " + value(role.title),
    role.level && "Level: " + value(role.level),
    role.location && "Location: " + value(role.location),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function roleLabel(company: Company, id: string) {
  const role = company.roles.find((r) => r.id === id);
  return role ? roleName(role) : "Role unavailable";
}

export function targetUrl(company: Company, role?: Role) {
  return "/targets?company=" + company.id + (role ? "&role=" + role.id : "");
}

export function setupOrigin(
  company: Company,
  query: Record<string, string | string[] | undefined>,
  attempt?: Pick<Session, "question" | "role" | "round"> & Partial<Pick<Session, "id" | "finished">>,
) {
  const opening = company.openings?.find(o => o.id === query.fromOpening && o.role === query.role);
  if (!opening) return;
  if (query.bankRole !== undefined && query.bankRole !== opening.role) return;
  if (query.answerRole !== undefined && query.answerRole !== opening.role) return;
  const role = company.roles.find(r => r.id === opening.role);
  if (!role || (query.round !== undefined && !role.stages?.some(stage =>
    stage.interviews.some(round => round.id === query.round)))) return;
  if (query.submission !== undefined) return;
  if (query.draft !== undefined || query.resume !== undefined) {
    const id = query.draft ?? query.resume;
    const draft = company.sessions?.find(s => s.id === id) ?? attempt;
    if (!draft || draft.id !== id || draft.finished || draft.role !== role.id || draft.round !== query.round) return;
    if (query.resume !== undefined && (query.draft !== undefined || draft.question.id !== query.answer)) return;
  } else if (query.answer !== undefined && (!attempt || attempt.question.id !== query.answer ||
      attempt.role !== role.id || attempt.round !== query.round)) return;
  if (query.application !== undefined && !company.applications?.some(a =>
    a.id === query.application && a.role === opening.role && a.opening === opening.id &&
    (query.interview === undefined || a.schedule.some(s => s.id === query.interview)))) return;
  return opening.id;
}

export function setupUrl(company: Company, role: Role | undefined, fromOpening: string | undefined, view?: string) {
  const origin = role && company.openings?.find(o => o.role === role.id && o.id === fromOpening);
  const base = targetUrl(company, role) + (view ? "&view=" + view : "");
  if (!origin) return base;
  return base + "&fromOpening=" + origin.id + (view === "Openings" ? "#opening-" + origin.id : "");
}

export type TargetNavigation = Pick<Workspace, "plan" | "save"> & {
  onSaveError: (message: string) => void;
};

export function targetLink(
  { plan, save, onSaveError }: TargetNavigation,
  company: Company,
  role?: Role,
  fromOpening?: string,
  href = setupUrl(company, role, fromOpening),
) {
  return {
    href,
    async onNavigate(event: { preventDefault: () => void }) {
      if (plan.selected === company.id && plan.selectedRole === role?.id)
        return;
      event.preventDefault();
      if (!await save({ ...plan, selected: company.id, selectedRole: role?.id })) {
        onSaveError("Could not save. Check browser storage and try again.");
        return;
      }
      await Router.push(href).catch(() => onSaveError("Saved, but could not open the company."));
    },
  };
}

export function practiceUrl(company?: Company, role?: Role, question?: string) {
  const query = new URLSearchParams();
  if (question) query.set("question", question);
  if (company) {
    query.set("company", company.id);
    if (role) query.set("role", role.id);
    const goal = (role ?? company).goal;
    if (goal) query.set("goal", goal.id);
  } else query.set("independent", "1");
  return "/practice?" + query;
}

export function readiness(plan: Plan, company?: Company, role?: Role) {
  const goal = (role ?? company)?.goal;
  const history = plan.attempts.filter(
    (a) => a.company === (company?.id ?? null) && a.role === role?.id,
  );
  const areas = questions.map((question) => {
    const attempts = history.filter(
      (a) =>
        a.goal === goal?.id &&
        a.question === question.id &&
        a.prompt === question.prompt &&
        a.response.trim(),
    );
    // A provider may have reviewed an edited excerpt or a different rubric.
    const feedback = attempts
      .flatMap((attempt) => {
        const review = attempt.assessments.find(
          (a) =>
            a.outcome === "Completed" &&
            a.feedback &&
            a.version === question.version &&
            a.evidence.question === attempt.prompt &&
            a.evidence.answer === attempt.response &&
            a.evidence.rubric === question.rubric,
        );
        return review ? [{ attempt, review }] : [];
      })
      .sort((a, b) => Date.parse(b.review.date) - Date.parse(a.review.date));
    // General feedback remains visible without credit toward a confirmed goal.
    return { question, attempts, reviews: goal ? feedback : [], feedback };
  });
  const remaining = areas.filter((a) => !a.attempts.length);
  const next = remaining[0] ?? areas.find((a) => !a.reviews.length) ?? areas[0];
  return { history, areas, remaining, next, goal };
}

export function proficiencyLabel(areas: ReturnType<typeof readiness>["areas"]) {
  const count = areas.reduce((total, area) => total + area.reviews.length, 0);
  return count
    ? `${count} assessed ${count === 1 ? "attempt" : "attempts"}`
    : "Proficiency unassessed";
}

import { questions, type Company, type Plan, type Role } from "./plan";

export function roleName(role: Role) {
  return [role.title, role.level, role.location].filter(Boolean).join(" · ");
}

export function targetUrl(company: Company, role?: Role) {
  return "/targets?company=" + company.id + (role ? "&role=" + role.id : "");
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
    const reviews = goal
      ? attempts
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
          .sort((a, b) => Date.parse(b.review.date) - Date.parse(a.review.date))
      : [];
    return { question, attempts, reviews };
  });
  const remaining = areas.filter((a) => !a.attempts.length);
  const next = remaining[0] ?? areas.find((a) => !a.reviews.length) ?? areas[0];
  return { history, areas, remaining, next, goal };
}

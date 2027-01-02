import type { NextRouter } from "next/router";
import { questionBank } from "../interviews";
import { questions, type Plan } from "../plan";
import type { ChatContext } from "./protocol";

export function currentChatContext(plan: Plan, { pathname, query, asPath }: NextRouter, section?: string, independent = false): ChatContext {
  const resume = pathname === "/experience";
  const starter = pathname === "/practice" && questions.find(q => q.id === query.question);
  const attempt = pathname === "/assess" ? plan.attempts.find(a => a.id === query.id) : undefined;
  const unassigned = query.independent || (starter && independent);
  const selected = starter && !unassigned && query.company === undefined;
  const roleId = query.answerRole ?? query.role ?? attempt?.role ?? (selected ? plan.selectedRole : undefined);
  const companyId = query.company ?? attempt?.company ?? (selected ? plan.selected : undefined);
  const company = unassigned ? undefined : plan.companies.find(c => c.id === companyId ||
    (companyId === undefined && !!roleId && c.roles.some(r => r.id === roleId)));
  const opening = company?.openings?.find(o => o.id === query.fromOpening ||
    (query.view === "Openings" && asPath.endsWith("#opening-" + o.id)));
  const role = company?.roles.find(r => r.id === (opening?.role ?? roleId));
  const session = (company ?? plan).sessions?.find(s => s.id === (query.draft ?? query.resume ?? query.submission));
  const prompt = pathname === "/practice" || query.view === "Questions"
    ? session?.question ?? (query.answer ? questionBank(plan, company).find(q => q.question.id === query.answer)?.question : undefined)
    : undefined;
  return {
    page: resume ? "Resume Studio" : opening ? "Opening" : company && pathname === "/targets" ? "Company" : section ?? "Assessment",
    resume,
    company: company && { id: company.id, name: company.name.slice(0, 300) },
    opening: opening && { id: opening.id, title: opening.title.slice(0, 300) },
    role: role?.title.slice(0, 300),
    question: prompt ? { id: prompt.id, type: prompt.type, text: prompt.text.slice(0, 6000) } :
      starter ? { id: starter.id, type: "Practice", text: starter.prompt } : undefined,
  };
}

export function contextLabel(context: ChatContext) {
  return [
    context.question?.type ?? context.page,
    context.company?.name,
    context.opening?.title ?? context.role,
    context.question?.text,
  ].filter(Boolean).join(" · ");
}

export function suggestionsFor(context: ChatContext) {
  if (context.resume) return ["Rewrite the attached excerpt", "Suggest stronger evidence for the attached excerpt"];
  if (context.question?.type === "Behavioral")
    return ["How can I explain the tradeoff clearly?", "Give me a follow-up question"];
  if (context.question?.type === "System design")
    return ["Challenge my design assumptions", "Give me a follow-up question"];
  if (context.opening) return ["Research the team for this opening", "Help me prepare for this opening"];
  if (context.company) return ["Research interview signals", "Suggest questions for the recruiter"];
  return ["Help me plan my interview prep", "Give me a practice exercise"];
}

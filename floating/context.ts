import type { NextRouter } from "next/router";
import { createContext, useContext, useLayoutEffect } from "react";
import { displayedQuestionType, type Prompt } from "../interviews";
import type { Plan } from "../plan";
import type { ChatContext } from "./protocol";

export type PracticeScope = {
  companyId?: string;
  roleId?: string;
  question: NonNullable<ChatContext["question"]>;
};

export const PracticeContext = createContext<(scope?: PracticeScope) => void>(() => {});

export function usePracticeContext(companyId: string | undefined, roleId: string | undefined,
  question: Prompt | { id: string; prompt: string } | undefined) {
  const publish = useContext(PracticeContext);
  const id = question?.id;
  const type = question && ("prompt" in question ? "Practice" : displayedQuestionType(question));
  const text = question && ("prompt" in question ? question.prompt : question.text);
  useLayoutEffect(() => {
    if (!id || !type || text === undefined) return;
    publish({ companyId, roleId, question: { id, type, text: text.slice(0, 6000) } });
    return () => publish();
  }, [publish, companyId, roleId, id, type, text]);
}

export function currentChatContext(plan: Plan, { pathname, query, asPath }: NextRouter,
  section?: string, practice?: PracticeScope): ChatContext {
  const resume = pathname === "/experience";
  const roleId = practice ? practice.roleId : query.role;
  const companyId = practice ? practice.companyId : query.company;
  const company = plan.companies.find(c => c.id === companyId ||
    (!practice && companyId === undefined && !!roleId && c.roles.some(r => r.id === roleId)));
  const opening = company?.openings?.find(o => o.id === query.fromOpening ||
    (query.view === "Openings" && asPath.endsWith("#opening-" + o.id)));
  const role = company?.roles.find(r => r.id === (opening?.role ?? roleId));
  return {
    page: resume ? "Resume Studio" : opening ? "Opening" : company && pathname === "/targets" ? "Company" : section ?? "Assessment",
    resume,
    company: company && { id: company.id, name: company.name.slice(0, 300) },
    opening: opening && { id: opening.id, title: opening.title.slice(0, 300) },
    role: role?.title.slice(0, 300),
    question: practice?.question,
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

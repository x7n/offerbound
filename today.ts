import type { InterviewClock } from "./LocalDate";
import {
  activeInterview,
  applicationLabel,
  comparePreparation,
  compareSlots,
  localSlotDate,
  preparation,
  roundLabel,
  scheduleLabels,
  type Scheduled,
} from "./interviews";
import type { Company, Plan, Role } from "./plan";
import { roleName, targetUrl } from "./readiness";

type Rounds = ReturnType<typeof preparation>["rounds"];
type Draft = { title: string; context: string; href: string; detail?: string };

function interviewTime({ date, time, timeZone }: Scheduled) {
  const local = new Date(date + "T" + (time ?? "12:00"));
  const day = local.toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric",
  });
  if (timeZone) return [day, time, timeZone].filter(Boolean).join(" · ");
  if (!time) return day;
  const zone = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
    .formatToParts(local).find(part => part.type === "timeZoneName")?.value;
  return [day, time, zone].filter(Boolean).join(" · ");
}

function recentDrafts(plan: Plan, roundsFor: (company: Company, role: Role) => Rounds): Draft[] {
  // Sessions have insertion order within each workspace, but no edit timestamps.
  const sessions = [];
  workspaces: for (const company of [undefined, ...plan.companies]) {
    const saved = (company ?? plan).sessions ?? [];
    for (let i = saved.length - 1; i >= 0; i--) {
      const session = saved[i];
      if (session.finished) continue;
      const role = company?.roles.find(r => r.id === session.role);
      if (session.role && !role) continue;
      let label = session.label;
      if (session.round) {
        if (!role) continue;
        const round = role.stages?.flatMap(stage => stage.interviews).find(r => r.id === session.round);
        if (!round || (round.type !== "Other" && round.type !== session.question.type)) continue;
        label = roundLabel(role, round);
      }
      const base = company ? targetUrl(company, role) + "&view=Questions&" : "/practice?";
      sessions.push({
        title: session.question.text,
        detail: session.question.detail,
        context: [company?.name ?? "Question Bank", role && roleName(role), label, session.question.type].filter(Boolean).join(" · "),
        href: base + "draft=" + session.id + (session.round ? "&round=" + session.round : ""),
      });
      if (sessions.length === 2) break workspaces;
    }
  }
  const paused = [];
  for (const company of plan.companies) {
    for (const practice of company.practice ?? []) {
      if (!practice.paused) continue;
      const role = company.roles.find(r => r.id === practice.role);
      if (!role) continue;
      const round = roundsFor(company, role).find(r => r.id === practice.round);
      if (!round) continue;
      const draft = {
        title: round.label,
        context: company.name + " · " + roleName(role),
        href: targetUrl(company, role) + "#round-" + round.id,
      };
      if (sessions.length) return [sessions[0], draft];
      paused.push(draft);
      if (paused.length === 2) return paused;
    }
  }
  return sessions.length ? sessions : paused;
}

export function agenda(plan: Plan, today: string, now: InterviewClock) {
  const end = new Date(today + "T12:00");
  end.setDate(end.getDate() + 6);
  const through = end.toLocaleDateString("sv-SE");
  const rounds = new Map<Role, Rounds>();
  function roundsFor(company: Company, role: Role) {
    const cached = rounds.get(role);
    if (cached) return cached;
    const result = preparation(company, role, plan, today, now).rounds;
    rounds.set(role, result);
    return result;
  }
  const interviews = [];
  let earliest: Scheduled | undefined;
  const attention = [];
  for (const company of plan.companies) {
    for (const app of company.applications ?? []) {
      if (app.status === "Closed" || app.status === "Accepted") continue;
      const role = company.roles.find(r => r.id === app.role);
      if (!role) continue;
      const base = targetUrl(company, role) + "&application=" + app.id;
      const href = base + "&view=Applications";
      if (app.followUp && !app.followUp.done && app.followUp.date <= today) {
        attention.push({
          company: company.name,
          date: app.followUp.date,
          context: roleName(role) + " · " + applicationLabel(company, app) + " · " + app.status,
          reason: app.next.trim() || "Follow up on this application.",
          action: app.status === "Offer" ? "Review offer" : "Open application",
          href,
        });
      }
      for (const item of app.schedule) {
        if (!activeInterview(app, item, today, now)) continue;
        if (compareSlots(item, earliest) < 0) earliest = item;
        interviews.push({ company, role, app, schedule: item, base, href });
      }
    }
  }
  const upcoming = interviews
    .filter(({ schedule }) => localSlotDate(schedule) <= through || compareSlots(schedule, earliest) === 0)
    .map((entry, order) => {
      const id = entry.schedule.expected ?? entry.schedule.id;
      const round = roundsFor(entry.company, entry.role).find(r => r.id === id);
      return { ...entry, order, id, round };
    })
    .sort(comparePreparation)
    .filter(({ schedule }, i) => i === 0 || localSlotDate(schedule) <= through)
    .map(({ company, role, app, schedule, base, href, id, round }) => {
      const labels = scheduleLabels(company, app, schedule);
      const title = labels.linked ?? labels.name;
      const context = [company.name, roleName(role), labels.context];
      if (labels.name !== title) context.push(labels.name);
      if (schedule.onsite) context.push("Onsite: " + schedule.onsite);
      const interview = "&interview=" + schedule.id;
      return {
        title, context: context.join(" · "),
        href: href + interview,
        prepare: base + interview + "#round-" + id,
        date: schedule.date,
        withinWeek: localSlotDate(schedule) <= through,
        when: interviewTime(schedule),
        hint: round?.draftPrompt ? "Resume your saved draft." :
          round?.attempts.length ? "Review earlier practice." : "",
      };
    });
  const drafts = recentDrafts(plan, roundsFor);
  const [first, second] = drafts;
  const visible = (text: string) => text.trim().replace(/\s+/g, " ");
  if (second && visible(first.title) === visible(second.title) && visible(first.context) === visible(second.context)) {
    const details = drafts.map(draft => visible(draft.detail ?? ""));
    drafts.forEach((draft, index) => {
      const label = details[0] === details[1] ? "Draft " + (index + 1) : details[index];
      if (label) draft.context += " · " + label;
    });
  }
  return {
    attention: attention.sort((a, b) => a.date.localeCompare(b.date)),
    upcoming, through, drafts,
  };
}

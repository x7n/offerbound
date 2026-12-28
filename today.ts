import {
  activeInterview,
  applicationLabel,
  preparation,
  scheduleLabels,
  slot,
} from "./interviews";
import type { Plan } from "./plan";
import { targetUrl } from "./readiness";

type Action = {
  caption: string;
  title: string;
  reason: string;
  href: string;
  action: string;
  preparation?: string;
};

export function nextAction(
  plan: Plan,
  today: string,
  now: string,
  match?: Action,
): Action | undefined {
  const interviews = [];
  const followUps = [];
  let draft: Action | undefined;
  let opening: Action | undefined;
  for (const company of plan.companies) {
    for (const app of company.applications ?? []) {
      if (app.status === "Closed" || app.status === "Accepted") continue;
      const role = company.roles.find((r) => r.id === app.role);
      if (!role) continue;
      const base = targetUrl(company, role) + "&application=" + app.id;
      const href = base + "&view=Applications";
      if (app.followUp && !app.followUp.done && app.followUp.date <= today)
        followUps.push({ company, app, href, date: app.followUp.date });
      for (const item of app.schedule) {
        if (!activeInterview(app, item, today, now)) continue;
        interviews.push({ company, role, app, item, base, href });
      }
    }
    const session = company.sessions?.find((s) => !s.finished);
    if (!draft && session) {
      const role = company.roles.find((r) => r.id === session.role);
      draft = {
        caption: "Resume practice",
        title: session.question.text,
        reason:
          company.name + " · " + session.label + " · Resume your saved draft.",
        href:
          targetUrl(company, role) +
          "&view=Questions&draft=" +
          session.id +
          (session.round ? "&round=" + session.round : ""),
        action: "Resume practice",
      };
    }
    const paused = company.practice?.find((p) => p.paused);
    if (!draft && paused) {
      const role = company.roles.find((r) => r.id === paused.role);
      const round =
        role &&
        preparation(company, role, plan, today, now).rounds.find(
          (r) => r.id === paused.round,
        );
      if (round)
        draft = {
          caption: "Resume practice",
          title: round.label,
          reason: company.name + " · Resume your saved draft.",
          href: targetUrl(company, role) + "#round-" + round.id,
          action: "Resume practice",
        };
    }
    const saved = company.openings?.find(
      (o) => !company.applications?.some((a) => a.opening === o.id),
    );
    if (!opening && saved)
      opening = {
        caption: "Saved opening",
        title: "Review your saved opening",
        reason:
          company.name +
          " · " +
          saved.title +
          " · No application recorded yet. Check resume fit before applying.",
        href:
          targetUrl(
            company,
            company.roles.find((r) => r.id === saved.role),
          ) +
          "&view=Openings#opening-" +
          saved.id,
        action: "Review opening",
      };
  }

  // Today’s remaining slots precede due work. Future slots follow it.
  // Preserve plan order on equal dates, times and preparation evidence.
  const follow = followUps.sort((a, b) => a.date.localeCompare(b.date))[0];
  const ordered = interviews.sort(
    (a, b) =>
      a.item.date.localeCompare(b.item.date) ||
      (a.item.time ?? "24:00").localeCompare(b.item.time ?? "24:00"),
  );
  const first = ordered[0]?.item;
  if (follow && first?.date !== today) {
    const { company, app, href, date } = follow;
    return {
      caption: "Application follow-up",
      title: app.next || "Follow up on your application",
      reason:
        company.name +
        " · " +
        applicationLabel(company, app) +
        (date < today ? " · Overdue since " : " · Due today · ") +
        date +
        (first ? ". Your next interview is " + slot(first) + "." : "."),
      href,
      action: "Open application",
    };
  }
  if (!first) return draft ?? match ?? opening;

  const tied = ordered.filter(
    ({ item }) => item.date === first.date && item.time === first.time,
  );
  const candidates = tied.map((entry) => {
    const { company, role, item } = entry;
    const round = preparation(company, role, plan, today, now).rounds.find(
      (r) => r.id === (item.expected ?? item.id),
    );
    return { ...entry, round };
  });
  const { company, app, item, base, href, round } = candidates.sort(
    (a, b) =>
      Number(!!b.round?.draftPrompt) - Number(!!a.round?.draftPrompt) ||
      (a.round?.attempts.length ?? 0) - (b.round?.attempts.length ?? 0),
  )[0];
  const labels = scheduleLabels(company, app, item);
  const interview = "&interview=" + item.id;
  return {
    caption: "Scheduled interview",
    title: labels.linked ?? labels.label,
    reason:
      company.name +
      " · " +
      labels.context +
      " · Next interview " +
      slot(item) +
      (round?.draftPrompt
        ? ". Resume your saved draft."
        : round?.attempts.length
          ? ". Review earlier practice."
          : ". Prepare for this round."),
    href: href + interview,
    action: "Open interview",
    preparation: base + interview + "#round-" + (item.expected ?? item.id),
  };
}

import { checkSelection } from "./checkSelection";
import { type CheckTask } from "./checks";
import { completeReviewStory } from "./evaluation";
import { appliedStoryWording, confirmedAnswers, supportedNumbers } from "./protocol";
import { sameTarget, type GuideResult, type GuideTask, type Turn } from "./guideProtocol";
import { maskContacts } from "./rolePrivacy";
import { currentBullet, joinPassages } from "./rewrite";
import { privatePatterns } from "./sharingFilter";
import { newStory, type Resume, type Role, type Story } from "./store";

export type Change = {
  operation: GuideResult["edits"][number]["operation"];
  ids: string[];
  wording: string;
  answers: string[];
};

export function visibleStory(story: Story, role: Role) {
  return story.approved || appliedStoryWording(story, role.id) ? story.wording : story.contribution;
}

export function changesFor(record: Resume, task: GuideTask, edits: GuideResult["edits"], history: Turn[]) {
  const [item] = task.evaluation.items;
  const company = record.draft.companies.find((c) => c.roles.some((r) => r.id === item.itemId))!;
  const role = company.roles.find((r) => r.id === item.itemId)!;
  const profile = privatePatterns(record.draft.template);
  return edits.map((edit) => {
    const { operation, index, includeOriginal } = edit;
    const refs = task.recommendations[index].evidence;
    const answers = history.filter((t) => t.choice === "answer" && sameTarget(t, edit)).map((t) => t.answer);
    const ids = operation === "add" ? [crypto.randomUUID()] : refs.map((ref) => ref.storyId ?? item.itemId);
    const originals =
      operation === "add"
        ? []
        : ids.map((id) => {
            if (id === role.id) {
              if (role.summary && item.fields.find((f) => f.fieldId === "roleSummary")?.text !== role.summary)
                throw Error();
              return role.summary ?? "";
            }
            const story = role.stories.find((s) => s.id === id)!;
            const text = visibleStory(story, role);
            const fields = item.stories!.find((s) => s.storyId === id)!.fields;
            if (
              !completeReviewStory(story, role, company.employer, record.source.text) ||
              maskContacts(text, profile) !== currentBullet(fields) ||
              ((!includeOriginal || operation === "combine") &&
                [text, story.context, story.outcome, story.contribution].some(
                  (v) => maskContacts(v, profile) !== v,
                ))
            )
              throw Error();
            return text;
          });
    const passages = [...(includeOriginal ? originals.filter(Boolean) : []), ...answers];
    const wording = joinPassages(passages);
    if (
      wording.length > 1500 ||
      new Set(passages).size !== passages.length ||
      (wording &&
        (wording === originals[0] || role.stories.some((s) => visibleStory(s, role) === wording))) ||
      maskContacts(wording, profile) !== joinPassages(passages.map((p) => maskContacts(p, profile)))
    )
      throw Error();
    return { operation, ids, wording, answers };
  });
}

// Materialize on a copy for both Check and Apply. Never write a provider object.
export function materialize(record: Resume, task: CheckTask, roleId: string, changes: Change[]) {
  const draft = structuredClone(record.draft);
  const roles = draft.companies.flatMap((c) => c.roles).filter((r) => r.id === roleId);
  if (roles.length !== 1 || !changes.length) throw Error();
  const [role] = roles;
  const used = new Set<string>();
  for (const { operation, ids, wording, answers } of changes) {
    for (const id of ids) {
      if (used.has(id)) throw Error();
      used.add(id);
    }
    const [first, second] = ids;
    if (operation === "summary") {
      if (first !== roleId) throw Error();
      role.summary = wording;
    } else if (operation === "add") {
      role.stories.push({ ...newStory(), id: first, contribution: wording, wording });
    } else {
      const story = role.stories.find((s) => s.id === first)!;
      if (!story) throw Error();
      if (operation !== "remove") {
        const facts = confirmedAnswers(story);
        if (second)
          facts.push(
            visibleStory(
              role.stories.find((s) => s.id === second)!,
              role,
            ),
          );
        facts.push(...answers);
        story.confirmation = { roleId, wording, answer: facts.pop()!, previousAnswers: facts };
        story.wording = wording;
        story.approved = false;
        if (story.detected) story.detected = false;
        if (!supportedNumbers(story)) throw Error();
      }
      if (operation === "remove" || second)
        role.stories = role.stories.filter((s) => s.id !== (second ?? first));
    }
  }
  const next = checkSelection(draft, true, task.document).task;
  const item = next.items.find((i) => i.section === "role" && i.itemId === roleId);
  if (
    !item ||
    item.stories?.length !== role.stories.length ||
    (role.summary?.trim() && !item.fields.some((f) => f.fieldId === "roleSummary"))
  )
    throw Error();
  return { draft, next, check: { ...next, items: [item] } };
}

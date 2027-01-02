import { z } from "zod";

export const formats = ["Behavioral", "System design", "Coding"] as const;
export const questionTypes = [...formats, "Recruiter Screen"] as const;
export const roundTypes = ["Other", ...formats] as const;
// These labels have no dedicated practice format. Keep their practice scope "Other".
export const specialties = [
  "Recruiter",
  "Hiring manager",
  "Technical",
  "Cross-functional",
] as const;
export const kinds = [...roundTypes, ...specialties] as const;
export const minutes = z.number().int().min(1).max(480);
export const processRunbook = z.strictObject({
  version: z.number().int().positive(),
  markdown: z.string().trim().min(1).max(12000).refine(text => !text.includes("\0")),
});
export const processTask = z.strictObject({
  kind: z.literal("process"),
  runbook: processRunbook.optional(),
  description: z.string().trim().min(1).max(8000),
});
const singleLine = /^\S(?:.*\S)?$/;
const quote = z.string().min(1).max(240).regex(singleLine);
export const processOutput = z.strictObject({
  stages: z
    .array(
      z.strictObject({
        name: quote,
        rounds: z
          .array(
            z.strictObject({
              source: quote,
              type: z.enum(kinds),
            }),
          )
          .min(1)
          .max(50),
      }),
    )
    .min(1)
    .max(50),
});
// Parse attached literals within a quote. Estimates and shared times need
// the surrounding description to determine which rounds they apply to.
const duration = String.raw`(\d+(?:\.\d+)?)\s*[- ]?\s*(minutes?|mins?|m|hours?|hrs?|h)\b`;
const prefix = new RegExp("^" + duration + "\\s+", "i");
const suffix = new RegExp("(?:\\s+|:\\s*|\\s*\\()" + duration + "\\)?$", "i");
const hasTime = new RegExp(duration, "i");
const listBreak =
  /[ \t]*[\r\n](?:[ \t]*[\r\n])*(?<indent>[ \t]*)(?:(?:\d+(?<number>[.)])|(?<bullet>[-*•]))[ \t]+)?/;
const listEnd = new RegExp(listBreak.source + "$");
const listMarker = /(?:^|[\r\n])[ \t]*\d+\.[ \t]+$/;
const partialNumber = /\d[ \t]*(?:[.,:–/+\u2014-]|to)[ \t]*$/i;
const lowerBound = new RegExp(
  duration + "\\)?\\s*\\+|(?:^|\\s)\\+\\s*" + duration,
  "i",
);
const counts = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
const countToken = `(\\d+|${counts.join("|")})`;
const rangeStart = String.raw`${countToken}(?: +to +| *[-–] *)`;
const countRange = new RegExp(String.raw`^${rangeStart}(?=${countToken} +)`, "i");
const perRoundTime = String.raw`(?:(?:about|around|roughly|approximately|up to|at least)\s+)?(\d+(?:[ \t]+\w+[ \t]+|[ \t]*[-–][ \t]*)\d+|[\w-]+?)(?:\s*-)?\s*(?:minutes?|mins?|hours?|hrs?)\b`;
const embeddedTime = new RegExp(
  String.raw`^((?:${rangeStart})?${countToken}) +${perRoundTime} +`,
  "i",
);
const countBefore = new RegExp(
  String.raw`\b(?:${rangeStart}(?:${countToken} +)?|${countToken} +)(?:${perRoundTime} +)?$`,
  "i",
);
const timeBefore = new RegExp(
  String.raw`(?:^|[,;]|\band)\s*((?:${duration}|${perRoundTime})\s+)$`,
  "i",
);
const roundCount = String.raw`${countToken}\s+(?:different\s+)?(?:rounds?|interviews?)\b(?:\s+of\s+interviews?\b)?`;
const totalPrefix = String.raw`(?:stated\s+)?total\s*(?:is\s+|of\s+|:\s*)?`;
const totalSuffix = String.raw`\s+(?:in\s+)?total\b`;
const roundTotal = new RegExp(
  String.raw`\b(?:(?:a|the)\s+)?(?:${totalPrefix}${roundCount}|stated\s+total\s+of\s+${countToken}(?=\s*(?:$|[.,;!](?!\d)|conflicts?\s+with\b))|${roundCount}${totalSuffix})(?:\s+conflicts?\s+with\s+(?:the\s+)?${countToken}\s+listed\b)?\.?`,
  "gi",
);
const sharedBudget =
  /\b(?:combined|total|altogether|split|divided|shared|distributed\s+(?:evenly|equally|among|between|over|to)|across|jointly|in\s+all)\b/i;
const operand = String.raw`(?:\d+(?:\.\d+)?|\.\d+)(?:\s*%)?`;
const allocation = new RegExp(
  String.raw`\b(time|distributed|allocation|ratio)\s*:?\s*(${operand}(?:\s*[/:]\s*${operand})+)`,
  "gi",
);
const clockTime = /(?:[01]?\d|2[0-3])\s*:\s*[0-5]\d/;
const clock = new RegExp("^" + clockTime.source + "$");
const clockAnnotation = new RegExp(
  String.raw`^(?:(?:start|end)\s+)?time\s*:?\s*${clockTime.source}$`,
  "i",
);
const precedingClock = new RegExp(
  "(?:^|\\s|:)" + clockTime.source + "[ \\t]*[.,][ \\t]+$",
);
// "Time: 60:40" can qualify an allocation, but "Start time: 10:30"
// is an ordinary clock time and should not invalidate the interview.
function hasSharedBudget(text: string) {
  if (sharedBudget.test(text.replace(roundTotal, ""))) return true;
  for (const [, label, value] of text.matchAll(allocation)) {
    if (label.toLowerCase() !== "time" || !clock.test(value)) return true;
  }
  return false;
}
const uncertain =
  /[?~≈<≤≥]|(?<!-)>|\bmin(?=\s*:?\s*\d)|\b(?:est|estimated?|estimates|approx(?:imate(?:ly)?)?|roughly|about|around|probably|possibly|maybe|tentative(?:ly)?|typically|usually|up to|at (?:most|least)|max(?:imum)?|minimum|under|over|between|tbd|prep(?:aration)?|break|buffer|half|quarter)\b/i;
export function parseRound(source: string) {
  if (!singleLine.test(source)) return { name: source };
  source = source.replace(/^one,\s+(?=\S)/i, "");
  const spoken = source.match(spokenPrefix);
  if (spoken && !hasTime.test(source) && !uncertain.test(source) && !hasSharedBudget(source))
    return { name: source.slice(spoken[0].length), minutes: minuteValue(spoken[1]) };
  const embedded = source.match(embeddedTime);
  const match = embedded
    ? embedded[0].slice(embedded[1].length).trimStart().match(prefix)
    : (source.match(prefix) ?? source.match(suffix));
  let name = source;
  if (embedded) name = embedded[1] + " " + source.slice(embedded[0].length);
  else if (match) name = source.replace(match[0], "").trim();
  if (embedded && (!countedRound(name) || hasTime.test(name)))
    return { name: source };
  if (match) {
    const value = Number(match[1]) * (/^h/i.test(match[2]) ? 60 : 1);
    if (
      name &&
      !hasTime.test(name) &&
      !hasSharedBudget(source) &&
      !uncertain.test(source) &&
      !lowerBound.test(source) &&
      !partialNumber.test(name) &&
      minutes.safeParse(value).success
    )
      return { name, minutes: value };
  }
  return embedded ? { name, unresolved: true } : { name: source };
}

// Alternative participants qualify a single interview. Keep the qualifier
// verbatim, and still reject alternatives between interview formats.
const participants = /\bwith (?:[A-Z]{2,6}|designer|engineer|manager) or (?:designer|engineer|manager|[A-Z]{2,6})(?=$|[.,;])/;
const exclusion =
  /\b(?:either|or|no|not|without|skip(?:ped)?|exclud(?:e|ed)|omit(?:ted)?|cancel(?:led|ed)?|removed|\w+n['’]t)\b/i;
const positions = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];
const ordinal = new RegExp(
  String.raw`\b(?:${positions.join("|")}|last(?!\s+${perRoundTime})|\d+(?:st|nd|rd|th))\b`,
  "i",
);
const leadingOrdinal = new RegExp("^[ \\t]*" + ordinal.source, "i");
const sequence =
  /\b(?:then|next|followed by|before|after|afterwards|finally|sequentially|in sequence)\b|->|→/i;
const stageTransition = new RegExp(
  String.raw`^\s*[,;]?\s*(?:${sequence.source})\s*`,
  "i",
);
const reverseOrder =
  /\b(?:after|preceded by|follows|in reverse order)\b|^\s*before\b|←|<-/i;
const sequentialGroup =
  /\b(?:in sequence|in (?:that |this )?order|one at a time|sequential(?:ly)?|consecutively|one by one)\b/i;
const sentenceEnd = /[!\r\n]|(?<=\?)|(?<!\bapprox)(?<!\best)\.(?!\d)/i;
const durationBoundary = new RegExp(
  sentenceEnd.source + String.raw`|\b(?:then|followed by)\b`,
  "i",
);
function interviewParts(text: string) {
  return text
    .split(/[,&+/|]|\b(?:and|plus)\b/i)
    .map((part) => part.trim())
    .filter((part) => part && !clockAnnotation.test(part) && !clock.test(part));
}
function firstClause(text: string) {
  return text.split(sentenceEnd, 1)[0].split(sequence, 1)[0];
}
function ambiguousPrefix(text: string) {
  const clause = firstClause(text).replace(sharedTimes, "");
  return interviewParts(clause).some((part) => !hasTime.test(part) && !spokenPrefix.test(part));
}
function continuesTime(text: string) {
  const following = text.split(sentenceEnd, 1)[0].trimStart();
  return (
    /^\p{L}/u.test(following) &&
    !/^(?:and|then|next|before|followed by|in sequence|in (?:that |this )?order)\b/i.test(
      following,
    ) &&
    !leadingOrdinal.test(following)
  );
}
function sentence(
  text: string,
  start: number,
  end: number,
  boundary = sentenceEnd,
) {
  return (
    (text.slice(0, start).split(boundary).pop() ?? "") +
    text.slice(start, end) +
    text.slice(end).split(boundary, 1)[0]
  );
}
function listHeadings(text: string) {
  const lines = text.split(/\r\n?|\n/);
  const headings: string[] = [];
  let indent = Infinity;
  for (let i = lines.length - 2; i >= 0 && indent > 0; i--) {
    const line = lines[i].trim();
    const depth = lines[i].search(/\S/);
    if (line.endsWith(":") && depth < indent) {
      headings.push(line);
      indent = depth;
    }
  }
  return headings.join("\n");
}
function wholePhrase(text: string, start: number, end: number) {
  return (
    !sequence.test(text.slice(start, end)) &&
    !/[\p{L}\p{N}_]/u.test(text[start - 1] ?? "") &&
    !/[\p{L}\p{N}_]/u.test(text[end] ?? "")
  );
}
export type ProcessTask = z.infer<typeof processTask>;
export type ProcessOutput = z.infer<typeof processOutput>;
function numberOf(word: string) {
  return /^\d+$/.test(word) ? Number(word) : counts.indexOf(word.toLowerCase());
}
// A dictated group can qualify the duration before listing its interviews.
// Keep the entire amount so adjacent numbers never become a single endpoint.
const sharedHead = String.raw`(?:each|every)\b(?:\s+(?:one|round|interview)\b)?`;
const sharedPrefix = String.raw`${sharedHead}\s+(?:(?:with|is|lasts|will\s+be)\s+)?`;
const sharedAmount = String.raw`[\w–-]+(?:\s+[\w–-]+){0,3}?`;
const groupTiming = String.raw`(?:and\s+)?${sharedPrefix}(?<amount>${sharedAmount})\s+(?:minutes?|mins?)(?=\s*(?:,\s*including|\.\s*there (?:are|is))\b)`;
const groupIntro = new RegExp(
  String.raw`^\s*,?\s*(?::|(?:with|including|includes|comprising)\b)\s*(?:(?:(?:(?:a|the)\s+)?${totalPrefix})?${roundCount}(?:${totalSuffix})?)?\s*,?\s*(?:${groupTiming})?\s*(?:,?\s*including\b|(?<listing>\.\s*there (?:are|is)\b))?\s*:?\s*`,
  "i",
);
const estimate = new RegExp(
  String.raw`\b(?:for\s+)?(?:about|around|roughly|approximately)\s+(\d+|fifteen|twenty|thirty|forty-five|sixty|ninety)\s*(?:minutes?|mins?)[ \t]*(?=$|(?:,\s*)?(?:${durationBoundary.source}))`,
  "i",
);
const attachedEstimate = new RegExp(String.raw`^\s*,?\s*${estimate.source}`, "i");
const words: Record<string, number> = {
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  "forty-five": 45,
  sixty: 60,
  ninety: 90,
};
function minuteValue(amount: string) {
  return minutes.safeParse(/^\d+$/.test(amount) ? Number(amount) : words[amount.toLowerCase()]).data;
}

const spokenPrefix = new RegExp(
  String.raw`^(?:one\s+)?(${Object.keys(words).join("|")})\s+minutes?\s+`, "i",
);

// In a restart like "six mi sixty minutes" both fragments must be
// prefixes of the completed words. Conflicting numbers stay unresolved.
const dictatedTime = String.raw`${sharedPrefix}(?:(?:about|around|roughly|approximately) )?(?:\w+ (?:mi|min|minu|minut) )?(${sharedAmount})\s+(?:minutes?|mins?)`;
const bareAmount = String.raw`(?:\d+(?:\.\d+)?|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -](?:${counts.slice(1, 10).join("|")}))?|${counts.join("|")})\b`;
const timingValue = String.raw`(?:${bareAmount}(?=\s*(?:$|[.,;!?？\r\n]|\b(?:to|or)\b))|${uncertain.source}|unknown\b|unclear\b|${sharedAmount}\s*(?:minutes?|mins?|hours?|hrs?)\b|${duration})`;
const timingHead = String.raw`(?:${sharedHead}(?=\s+(?:(?:with|is|lasts|will\s+be)\s+)?${timingValue}|\s+(?:is|lasts|will\s+be)(?:\s+${bareAmount}|\s*(?:$|[.,;!?？\r\n])))|both\s+last\b)`;
const sharedTime = new RegExp(
  String.raw`(?:^|[.,;!?？\r\n]|\band\b|\b(?=${timingHead}))\s*(?:and\s+)?(?<declaration>${timingHead}[^.,;!?？\r\n]*?|last\s+${perRoundTime}|${perRoundTime}\s+each)(?:\s*[!?？]+|(?=\s*(?:$|[.,;\r\n]|\band\b|${sequence.source})))`,
  "i",
);
const sharedDuration = new RegExp(
  String.raw`^(?:${dictatedTime}|(?:${sharedPrefix}|(?:both\s+)?last\s+)${perRoundTime}|${perRoundTime}\s+each)$`,
  "i",
);

const sharedTimes = new RegExp(sharedTime.source, "gi");
const cue = String.raw`(?:make\s+that|instead|correction|i\s+meant|actually|sorry)`;
const perInterview = String.raw`(?:per[ -](?:round|interview)|(?:for\s+)?each(?:\s+(?:round|interview|one))?|apiece)`;
const timeUnit = String.raw`(?:minutes?|mins?|hours?|hrs?)\b`;
const endpoint = String.raw`${bareAmount}(?:\s*${timeUnit})?`;
const rangeJoin = String.raw`(?:[-–\u2014]|\b(?:to|or)\b)`;
const condition = String.raw`(?:on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)days?|depending|if|unless|when|provided|assuming|as\s+long\s+as|subject\s+to)`;
const correctionValue = String.raw`(?:between\s+${endpoint}\s+and\s+|${endpoint}\s*${rangeJoin}\s*)?${bareAmount}(?:\s*${timeUnit}(?:\s+${perInterview})?|\s+${perInterview}|(?=\s*(?:$|[.,;!?？\r\n]|\b(?:and|instead|for|${condition})\b|${sequence.source})))`;
const qualifiedCorrection = String.raw`(?:(?:uh|um|about|around|roughly|approximately|maybe|possibly|either)[\s,:;-]+)*${correctionValue}`;
const correction = String.raw`(?:${cue}\b[\s,:;-]+${qualifiedCorrection}|${correctionValue}\s+instead)\b`;
const timeFragment = String.raw`(?:${duration}|${perRoundTime})`;
const tentativeTime = String.raw`(?<=\.\s*)(?:maybe|possibly)\s+${correctionValue}(?=\s*(?:[.,;!?？]|$|\b(?:for|${condition})\b))`;
const alternativeTime = new RegExp(String.raw`\b(?:${correction}|or\s+(?:${timeFragment}|${qualifiedCorrection})|${tentativeTime})`, "gi");
const timingFragments = new RegExp(String.raw`${sharedTime.source}|\b${timeFragment}|(?<correction>${alternativeTime.source})`, "gi");
const attendance = String.raw`${cue}[\s,:;-]+${bareAmount}\s+(?:engineers?|people|interviewers?|panelists?|participants?|managers?|designers?)(?:\s+(?:will\s+)?attend)?`;
const participantNote = String.raw`(?:each|every)\s+(?:(?:interviewer|participant)\s+(?:asks|gets)|(?:round|interview)\s+(?:covers|is\s+with))\s+(?:(?!\b(?:and|each|every|both)\b|${sequence.source})[a-z ])+`;
const groupNote = new RegExp(String.raw`^[.,;]\s*(?:${participantNote}|${attendance}|(?:we\s+)?(?:starts?|ends?)\s+at\s+(?:${clockTime.source}|[01]?\d|2[0-3])(?:\s*[ap]m)?)(?=\s*(?:[.,;!?]|$))`, "i");

function separatesGroups(text: string) {
  return roundParts(text.replace(/[.!?\r\n]+/g, ",")).some(part => {
    const { name } = parseRound(part.replace(stageTransition, ""));
    return countedRound(name) || listedType(name) || kinds.some(kind => kind.toLowerCase() === name.toLowerCase()) ||
      /^(?:manager|leadership|design|(?:virtual )?on[ -]?site)(?: rounds?| interviews?)?$/i.test(name);
  });
}

function sharedTiming(text: string, introduced = false) {
  const declarations = [];
  let end = 0;
  for (const match of text.matchAll(timingFragments)) {
    if (match.index < end) continue;
    const declaration = match.groups?.declaration;
    const gap = text.slice(end, match.index);
    if (!declaration && !end && !(match.groups?.correction &&
        (introduced || suffix.test(gap.replace(/[.,;]\s*$/, ""))))) continue;
    if (end && separatesGroups(gap)) break;
    if (!declaration && separatesGroups(text.slice(match.index + match[0].length).replace(/^\s*for\s+/i, "").split(/[.,;!?\r\n]|\band\b/i, 1)[0])) break;
    const duration = declaration?.trim().match(sharedDuration);
    const amount = (duration?.[1] ?? duration?.[2] ?? duration?.[3] ?? "").toLowerCase();
    const restart = match[0].match(/\b(\w+) (?:mi|min|minu|minut) (?!each\b)/i)?.[1].toLowerCase();
    const estimate = !!duration?.[1] && /\b(?:about|around|roughly|approximately)\b/i.test(match[0]);
    const invalid = !amount || /[?？]/.test(match[0]) || (restart && (!/^[a-z]+$/.test(restart) || !amount.startsWith(restart))) ||
      (!estimate && uncertain.test(match[0])) || /(?:hours?|hrs?)\b/i.test(match[0]);
    declarations.push({ value: invalid ? undefined : minuteValue(amount), estimate, both: /\bboth\b/i.test(match[0]), index: match.index, correction: !!match.groups?.correction });
    end = match.index + match[0].length;
    if (match.groups?.correction) {
      const tail = text.slice(end).split(/[.,;!?？\r\n]|\band\b/i, 1)[0].split(sequence, 1)[0];
      if (!separatesGroups(tail)) end += tail.length;
      end += text.slice(end).match(/^[?？]/)?.[0].length ?? 0;
    }
    end += text.slice(end).match(groupNote)?.[0].length ?? 0;
  }
  if (!declarations.length) return;
  const { index, value } = declarations[0];
  const lead = text.slice(0, index).match(/(?<!\d)[.!?;][^.!?;\r\n]*$/);
  return {
    index: lead && !separatesGroups(lead[0]) && !hasTime.test(lead[0]) ? lead.index! : index,
    end,
    value: declarations.every(d => d.value === value) ? value : undefined,
    estimate: declarations.some(d => d.estimate),
    both: declarations.every(d => d.both),
    correction: declarations[0].correction,
  };
}

function withoutSharedTiming(list: string, introduced: boolean) {
  let names = "";
  for (let timing = sharedTiming(list, introduced); timing; timing = sharedTiming(list)) {
    names += list.slice(0, timing.index);
    list = list.slice(timing.end);
  }
  return names + list;
}

// A leading number may describe panelists, days or a topic. Expand only
// when it counts round names, never participants or a duration.
function singleCount(source: string) {
  const match = source.match(/^(\w+)\s+(.+)$/);
  if (!match) return;
  const count = numberOf(match[1]);
  const name = match[2];
  if (count < 1) return;
  const label = name.split(",", 1)[0].replace(/\b(rounds|interviews?)\s+with\s+.+$/i, "$1");
  if (count === 1 && /^(?:business partner|behaviou?r(?:al)? question|project dive deep|[\w-]+ interview)\b/i.test(label))
    return { count, name };
  if (
    !/^(?:systems? designs?|(?:[\w-]+ +){0,3}(?:interviews?|rounds?|screens?|calls?|deep dives?|panels?))$/i.test(
      label,
    ) ||
    (count > 1 && !/s$/i.test(label)) ||
    /\b(?:in|on|with|for)\b/i.test(label)
  )
    return;
  return { count, name };
}

// A bracketed focus note describes its interviews. It never adds or counts
// rounds, so a note containing a number keeps the whole phrase in one row.
const focusNote = String.raw`\((?![^()]*\b${countToken}\b)[^()\r\n]*\)`;
const focusNotes = new RegExp(String.raw`\s*${focusNote}`, "gi");
const attachedNote = new RegExp(
  String.raw`^[ \t]*${focusNote}(?:[ \t]+(?:interviews?|rounds?)\b)?`,
  "i",
);

function countedRound(source: string) {
  const label = source.replace(focusNotes, "");
  const range = label.match(countRange);
  if (range)
    return singleCount(label.slice(range[0].length))
      ? { count: 1, name: source, ambiguous: true }
      : undefined;
  const [first, ...rest] = roundParts(label);
  if (first && singleCount(first) && rest.some(singleCount))
    return { count: 1, name: source, ambiguous: true };
  const counted = singleCount(label);
  return counted && {
    count: counted.count,
    name: source.replace(/^\w+\s+/, ""),
    ambiguous: false,
  };
}

function precedingCount(text: string, source: string) {
  const token = text.match(countBefore)?.[0];
  return token && countedRound(parseRound(token + source).name) ? token : "";
}

const relativeTime = /^\s+which (?:is|lasts) ([\w-]+) minutes?(?=,|\.|\s+(?:then|followed by)\b|$)/i;
const uncertainScreen = /^(?:recorder|recorded|recruiter) screaming$/i;

function dictatedLabel(name: string) {
  if (uncertainScreen.test(name)) return { name: "Screening", type: "Other" } as const;
  if (/^this behaviou?r(?:al)? interviews?$/i.test(name))
    return { name: "Behavioral interview", type: "Behavioral" } as const;
  if (/^business partner interviews?(?: with [\w -]+)?$/i.test(name))
    return { name: name.replace(/interviews\b/i, "interview"), type: "Cross-functional" } as const;
  const topic = name.match(/^(?:inexperienced |experience )?interview,? (?:to )?dive deep into (?:the )?(product|project)$/i);
  if (topic) return { name: /^product$/i.test(topic[1]) ? "Product deep dive" : "Project deep dive", type: "Other" } as const;
}

// Keep a purpose clause with the interview it qualifies, even after a pause.
function roundParts(text: string) {
  return text
    .split(/,(?!\s+(?:to )?dive deep into\b)|;|\band\b/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

const interviewName = new RegExp(
  String.raw`\b(?:on-?site|screen|interviews?|leadership|design|deep dive|${formats.join("|")}|${specialties.join("|")})\b|^Other$`,
  "i",
);

function namesInterview(text: string) {
  return interviewName.test(
    text.replace(roundTotal, "").trim().replace(/^(?:an interview starts? with a|the interview includes)\b\s*/i, ""),
  );
}

const omissionTime = new RegExp(perRoundTime, "i");

function omissions(text: string) {
  const phrases = roundParts(text);
  const parts = phrases.map(parseRound);
  const rounds = parts.map(
    ({ name }) => !!countedRound(name) || namesInterview(name),
  );
  return {
    first: rounds[0],
    missed: rounds.some(Boolean),
    timed: hasTime.test(text) || omissionTime.test(text),
    otherHeading: parts.some(part =>
      interviewParts(part.name).some(label => label.includes(":")),
    ),
    unverified: parts.some((part, i) => {
      if (rounds[i - 1] && phrases[i].match(sharedTime)?.[0] === phrases[i])
        return false;
      return hasTime.test(part.name) || (part.minutes !== undefined && !rounds[i]);
    }),
  };
}

function sameItem(item: RegExpMatchArray, first: RegExpMatchArray) {
  // Typed lines under a counted heading can have stray leading spaces.
  return (first.groups?.indent === undefined || item.groups?.indent === first.groups.indent) &&
    item.groups?.number === first.groups?.number &&
    item.groups?.bullet === first.groups?.bullet;
}

function skippedItems(text: string, first: RegExpMatchArray) {
  let length = 0;
  let timed = false;
  while (length < text.length) {
    const item = text.slice(length).match(listBreak);
    if (!item || item.index !== 0 || !sameItem(item, first)) break;
    const line = text.slice(length + item[0].length).split(/[\r\n]/, 1)[0];
    const omitted = omissions(line);
    const marked = item.groups?.bullet || item.groups?.number;
    if ((!omitted.first && !(marked && !omitted.timed && /\p{L}/u.test(line))) ||
        omitted.unverified || omitted.otherHeading ||
        sequence.test(line) || sentenceEnd.test(line)) break;
    timed ||= omitted.timed;
    length += item[0].length + line.length;
  }
  return { length, timed };
}

const excludedRound =
  /^\s*\(\s*(?:cancell?ed|removed|skip(?:ped)?(?![ -]level)|omitted|excluded|(?:(?:is |will )?not|no longer|\w+n['’]t) (?:be |being )?(?:required|needed|happening|included|held|part of))\b/i;

// "(PM or design)" and "(no coding)" describe a round, but "(cancelled)" excludes it.
function descriptive(note: string) {
  return !hasTime.test(note) && !excludedRound.test(note);
}

const headingCount = new RegExp(
  String.raw`^[ \t]*(?:[,:(–-]|with\b|of\b)?[ \t]*${roundCount}\)?[ \t]*(?:[,:(–-]|of\b)?[ \t]*`,
  "i",
);

// "virtual on-site 6 rounds each 60 mins" on its own line introduces the
// lines below it. The count and time must account for the entire heading.
function countedHeading(text: string) {
  const count = text.match(headingCount);
  if (!count) return;
  const time = text.slice(count[0].length).replace(/\)?[ \t]*[:.]?[ \t]*$/, "");
  const amount = time
    .replace(/\b(\d+(?:\.\d+)?)[ \t]*(?:hours?|hrs?)\b/i, (_, hours) => Number(hours) * 60 + " minutes")
    .replace(/\bper[ \t]+(?:round|interview)$/i, "each");
  const timing = time ? sharedTiming(amount) : undefined;
  if (time && (timing?.index !== 0 || timing.end !== amount.length)) return;
  return { stated: numberOf(count[1]), time, timing };
}

// An agent may quote the count or time of a heading line in the stage name.
function headedName(description: string, name: string) {
  const label = name.match(/^(?:virtual )?on[ -]?site\b/i)?.[0];
  const at = description.indexOf(name);
  if (!label || at < 0) return name;
  const line = description.slice(at).split(/[\r\n]/, 1)[0];
  return countedHeading(line.slice(label.length)) ? label : name;
}

function stageAnchor(stage: ProcessOutput["stages"][number]) {
  const first = stage.rounds[0].source;
  return stage.name === parseRound(first).name ? first : stage.name;
}

// Both the runtime and editor check source order. Only the editor needs the
// expanded rows. Counts and minutes never come from model-supplied numbers.
export function resolveProcess(description: string, value: unknown, partial = false) {
  const checked = checkProcess(description, value, partial);
  return typeof checked === "string" ? undefined : checked;
}

// Only fixed codes leave the validator, never agent output.
export const processCause = z.enum(["format", "quote", "group", "choice", "order", "timing"]);
export type ProcessCause = z.infer<typeof processCause>;
export function rejectedProcess(description: string, value: unknown) {
  const checked = checkProcess(description, value, false);
  return typeof checked === "string" ? checked : undefined;
}

function checkProcess(description: string, value: unknown, partial: boolean) {
  const parsedOutput = processOutput.safeParse(value).data;
  if (!parsedOutput) return "format";
  const draft: ProcessOutput = {
    stages: parsedOutput.stages.map(stage => ({ ...stage, name: headedName(description, stage.name) })),
  };
  const budget = hasSharedBudget(description);
  let hasRoundTime = false;
  let hasUnverifiedTime = budget;
  const notes: string[] = [];
  const stages = [];
  let offset = 0;
  const unquoted: string[] = [];
  const anchors = draft.stages.map(stageAnchor);
  for (const [index, stage] of draft.stages.entries()) {
    let first = stage.rounds[0].source;
    const anchor = anchors[index];
    const explicit = anchor !== first;
    let grouped = explicit || stage.rounds.length > 1;
    let groupStart = description.indexOf(anchor, offset);
    // A transition may announce a group before the next sentence lists it.
    if (explicit && groupStart >= 0) {
      const end = groupStart + anchor.length;
      const repeat = description.slice(end).match(/^\.\s+(?:the\s+)?/i);
      if (repeat && description.startsWith(anchor, end + repeat[0].length))
        groupStart = end + repeat[0].length;
    }
    if (groupStart < 0) return "quote";
    if (hasTime.test(stage.name)) return "timing";
    // Recover a literal prefix omitted from a standalone quote. Grouped
    // prefixes can refer to several rows and must still go through scope checks.
    if (!grouped && !budget && !hasTime.test(first)) {
      const before = description.slice(offset, groupStart);
      const spoken = before.match(spokenPrefix)?.[0];
      const attached = spoken === before ? spoken : before.match(timeBefore)?.[1];
      if (
        attached &&
        (prefix.test(attached) || spoken === before) &&
        !ambiguousPrefix(attached + description.slice(groupStart))
      ) {
        first = attached + first;
        groupStart -= attached.length;
      }
    }
    unquoted.push(description.slice(offset, groupStart));
    let start = groupStart;
    let sentenceList = false;
    let stated: number | undefined;
    let groupTime: string | undefined;
    let groupMinutes: number | undefined;
    let plain = description;
    let missed = false;
    let leadingCount = "";
    let leadingTime = "";
    let firstItem: RegExpMatchArray | null = null;
    if (explicit) {
      const end = groupStart + stage.name.length;
      start = description.indexOf(first, end);
      if (start < 0) return "quote";
      leadingCount = precedingCount(description.slice(end, start), first);
      const separator = description.slice(end, start - leadingCount.length);
      firstItem = separator.match(listEnd);
      let heading = separator.slice(0, firstItem?.index);
      const listStart = firstItem && heading.match(listBreak);
      if (firstItem && listStart) {
        const skipped = heading.slice(listStart.index);
        if (skippedItems(skipped, firstItem).length !== skipped.length) return "group";
        missed = true;
        heading = heading.slice(0, listStart.index);
      }
      const intro = heading.match(groupIntro);
      const headed = firstItem && /\bon[ -]?site\b/i.test(stage.name) && intro?.[0].length !== heading.length
        ? countedHeading(heading)
        : undefined;
      if (!(intro || headed) || !wholePhrase(description, groupStart, end))
        return sequence.test(stage.name) ? "order" : "group";
      if (firstItem?.groups && headed && !firstItem.groups.number && !firstItem.groups.bullet)
        firstItem.groups = { ...firstItem.groups, indent: undefined! };
      const afterIntro = headed ? "" : heading.slice(intro![0].length);
      leadingTime = afterIntro.match(timeBefore)?.[1] ?? "";
      const skipped = afterIntro.slice(0, afterIntro.length - leadingTime.length);
      if (skipped) {
        const omitted = omissions(skipped);
        if (
          !/(?:[,;]|\band)\s*$/i.test(skipped) ||
          !omitted.first ||
          omitted.unverified ||
          sentenceEnd.test(skipped) ||
          omitted.otherHeading ||
          sequence.test(skipped)
        )
          return "group";
        missed = true;
      }
      if (headed) {
        stated = headed.stated;
        groupTime = headed.time || undefined;
        groupMinutes = headed.timing?.value;
        if (groupMinutes && headed.timing?.estimate)
          notes.push(
            `The original estimate for ${stage.name} was about ${groupMinutes} minutes per round. Confirm the estimate.`,
          );
      } else if (intro) {
        if (intro[1]) stated = numberOf(intro[1]);
        const amount = intro.groups?.amount;
        if (amount) {
          groupTime = amount + " minutes";
          groupMinutes = minuteValue(amount);
        }
        sentenceList = !!intro.groups?.listing;
      }
    }
    const countedList = !!firstItem && stated !== undefined;
    const before = description.slice(0, groupStart);
    const headings = listHeadings(before);
    const interviews: {
      name: string;
      type: (typeof kinds)[number];
      minutes?: number;
    }[] = [];
    let hasDuration = false;
    const timeCandidates: typeof interviews = [];
    let pairStart = 0;
    const unclearTime = `The original description was unclear about timing for ${stage.name}. Check the duration.`;
    function clearAmbiguousTime() {
      if (timeCandidates.some(row => row.minutes === undefined))
        notes.push(unclearTime);
      timeCandidates.length = 0;
    }
    let memberStart = 0;
    function clearMemberTime() {
      for (let i = interviews.length - 1; i >= memberStart; i--) {
        interviews[i].minutes = undefined;
        if (timeCandidates.at(-1) === interviews[i]) timeCandidates.pop();
      }
      notes.push(unclearTime);
    }
    function applyTime(timing: NonNullable<ReturnType<typeof sharedTiming>>, estimated: boolean, skipped = false) {
      if (!timeCandidates.length) return;
      const { both, value } = timing;
      const rows = both ? interviews.slice(-2) : timeCandidates;
      if (
        both &&
        (skipped || interviews.length - pairStart < 2 || rows.some(row => !timeCandidates.includes(row)))
      )
        return clearAmbiguousTime();
      if (both && groupMinutes && !budget)
        for (const row of timeCandidates.slice(0, -2)) row.minutes ??= groupMinutes;
      if (!value || (groupTime && groupMinutes !== value) || budget) {
        notes.push(unclearTime);
      } else {
        if (grouped && (estimated || timing.estimate))
          notes.push(
            `The original estimate for ${stage.name} was about ${value} minutes per round. Confirm the estimate.`,
          );
        for (const row of rows) {
          if (row.minutes !== undefined && row.minutes !== value)
            notes.push(
              `The initial draft used ${row.minutes} minutes for ${row.name}, but the description specified ${value} minutes per round.`,
            );
          if (grouped) row.minutes ??= value;
        }
      }
      timeCandidates.length = 0;
    }
    let correctedMember = false;
    for (const [i, round] of stage.rounds.entries()) {
      let source = i === 0 ? first : round.source;
      const at = i === 0 ? start : description.indexOf(source, offset);
      if (at < 0) return "quote";
      // A shortened quote must not silently drop an adjacent participant choice.
      const qualifier = description.slice(at + source.length).match(participants);
      if (qualifier && qualifier.index === 1 && description[at + source.length] === " ")
        source += " " + qualifier[0];
      const note = countedList && description.slice(at + source.length).match(attachedNote);
      if (note) source += note[0];
      if (countedList)
        plain = plain.slice(0, at) +
          source.replace(focusNotes, text => descriptive(text) ? " ".repeat(text.length) : text) +
          plain.slice(at + source.length);
      if (!wholePhrase(plain, at, at + source.length))
        return sequence.test(plain.slice(at, at + source.length)) ? "order" : "quote";
      const separator = description.slice(offset, i === 0 ? groupStart : at);
      const afterHeading = i === 0 && explicit;
      const preceding = afterHeading ? leadingCount : precedingCount(separator, source);
      const beforeRound = afterHeading
        ? separator
        : separator.slice(0, separator.length - preceding.length);
      const omittedPrefix = afterHeading
        ? leadingTime
        : beforeRound.match(timeBefore)?.[1];
      let gap = i > 0 && omittedPrefix
        ? beforeRound.slice(0, -omittedPrefix.length)
        : beforeRound;
      // A dictated list can put a pause after each singular count.
      let detail = "";
      if (i > 0) {
        const interrupted = gap.match(/\bone (\w+, (?:interview with )?)$/i);
        if (interrupted && /interview with /i.test(interrupted[1] + source)) {
          detail = interrupted[1];
          gap = gap.slice(0, interrupted.index);
        }
        gap = gap.replace(/\bone,?\s+$/i, "");
      }
      const phrase = detail + preceding + source;
      const parsed = parseRound(phrase);
      const timed = parsed.minutes !== undefined;
      if (parsed.unresolved || omittedPrefix) notes.push(unclearTime);
      if (!parsed.unresolved && !timed && hasTime.test(phrase)) return "timing";
      const counted = countedRound(parsed.name);
      const name = counted?.ambiguous ? phrase : counted?.name ?? parsed.name;
      if (!partial && (participants.test(name) || /,\s*interview with\b/i.test(name)))
        notes.push(`Check the original wording of “${name}”.`);
      if (counted?.ambiguous)
        notes.push(
          `The initial draft kept “${name}” in one row. Check the count for ${stage.name}.`,
        );
      const unresolved = parsed.unresolved || !!omittedPrefix || counted?.ambiguous;
      grouped ||= !!counted;
      const item = i > 0 && firstItem && gap.match(listEnd);
      if (firstItem && item) {
        if (!sameItem(item, firstItem)) return "group";
        const siblings = skippedItems(gap.slice(0, item.index), firstItem);
        if (siblings.length !== item.index) return "group";
        if (siblings.length) {
          missed = true;
          pairStart = interviews.length;
        }
        if (siblings.timed) clearAmbiguousTime();
        gap = "";
      }
      const omitted =
        grouped && !afterHeading
          ? omissions(i === 0 ? gap.replace(stageTransition, "") : gap)
          : undefined;
      if (
        i > 0 &&
        (sequence.test(gap) ||
          sentenceEnd.test(gap) ||
          (omitted?.otherHeading ?? interviewParts(gap).some((part) => part.includes(":"))))
      )
        return "group";
      hasRoundTime ||= timed || hasTime.test(phrase);
      hasUnverifiedTime ||= omitted?.unverified ?? hasTime.test(gap);
      if (
        (hasRoundTime && hasUnverifiedTime) ||
        (timed &&
          (prefix.test(phrase) || spokenPrefix.test(phrase)) &&
          (ambiguousPrefix(description.slice(at)) ||
            ((gap.endsWith(".") || partialNumber.test(gap)) &&
              !precedingClock.test(gap) &&
              !listMarker.test(description.slice(0, at))))) ||
        (timed &&
          suffix.test(phrase) &&
          continuesTime(description.slice(at + source.length)))
      )
        return "timing";
      offset = at + source.length;
      hasDuration ||= timed;
      if (omitted?.missed) missed = true;
      if (i > 0 && !/^(?:[\s,;&+/|]|\b(?:and|plus)\b)*$/i.test(gap)) {
        missed = true;
        pairStart = interviews.length;
      }
      if (omittedPrefix) timeCandidates.length = 0;
      else if (omitted?.timed) clearAmbiguousTime();
      const copies = counted?.count ?? 1;
      if (copies + interviews.length > 50) return "format";
      const approx =
        !timed && !budget && description.slice(offset).match(attachedEstimate);
      const groupEstimate =
        approx &&
        (copies > 1 || interviewParts(name).length > 1 ||
          interviewParts(
            description.slice(0, offset).split(durationBoundary).at(-1) ?? "",
          ).slice(0, -1).some(part =>
            namesInterview(part) || countedRound(part) ||
            draft.stages.some(({ rounds }) => rounds.some(row => part.endsWith(row.source))),
          ));
      let duration = unresolved ? undefined : parsed.minutes;
      const relative = !grouped && !timed && !budget && !unresolved &&
        description.slice(offset).match(relativeTime);
      if (relative) {
        duration = minuteValue(relative[1]);
        offset += relative[0].length;
        hasDuration ||= duration !== undefined;
        if (!duration) notes.push(unclearTime);
      }
      if (approx) {
        const amount = approx[1].toLowerCase();
        const value = minutes.safeParse(words[amount] ?? Number(amount)).data;
        if (value) offset += approx[0].length;
        if (value && !unresolved && !groupEstimate) {
          duration = value;
          notes.push(
            `The original estimate for ${name} was about ${value} minutes. Confirm the estimate.`,
          );
        }
      }
      // A quote may stop at the pause before the purpose of the interview.
      const purpose = description.slice(offset).match(/^,? (?:to )?dive deep into (?:the )?(?:product|project)(?=[.,;]|$)/i);
      const display = dictatedLabel(name + (purpose?.[0] ?? "")) ?? { name, type: round.type };
      if (!partial && uncertainScreen.test(name))
        notes.push(`Confirm the screening format. The description says “${name}”.`);
      memberStart = interviews.length;
      for (let n = 0; n < copies; n++) {
        const row = { ...display, minutes: duration };
        interviews.push(row);
        if (!unresolved) timeCandidates.push(row);
      }
      if (groupEstimate) clearAmbiguousTime();
      if (grouped && i + 1 < stage.rounds.length) {
        const nextRound = description.indexOf(stage.rounds[i + 1].source, offset);
        if (nextRound < 0) return "quote";
        const local = sharedTiming(description.slice(offset, nextRound), !!groupTime || duration !== undefined);
        if (local?.index === 0) {
          if (local.correction && duration !== undefined) {
            clearMemberTime();
            correctedMember = true;
          } else applyTime(local, uncertain.test(headings));
          offset += local.end;
        }
      }
    }
    const next = anchors[index + 1];
    const end = next ? description.indexOf(next, offset) : description.length;
    if (end < 0) return "quote";
    const remainder = description.slice(offset, end);
    const roundsText = withoutSharedTiming(plain.slice(start, offset), !!groupTime);
    const adjacent = [
      before.match(/(?:^|[.,;:!?\r\n])\s*(\w+)[ \t]*[,:.)-][ \t]*$/)?.[1],
      before.match(/\w+[ \t]*$/)?.[0],
      description.slice(groupStart, start) + roundsText,
      remainder.match(leadingOrdinal)?.[0],
    ];
    for (const part of adjacent) {
      const label = part?.match(ordinal)?.[0].toLowerCase();
      if (!label) continue;
      const position =
        label === "last"
          ? draft.stages.length
          : parseInt(label, 10) || positions.indexOf(label) + 1;
      if (position !== index + 1) return "order";
    }
    const context = sentence(plain, groupStart, offset);
    // A partial draft can end before the qualified interview in this sentence.
    const choices = context.replace(participants, phrase => phrase.replace(" or ", " / "));
    const clause = firstClause(remainder);
    const timingText = sentence(description, groupStart, offset, durationBoundary);
    const timing = correctedMember ? timingText.replace(alternativeTime, "") : timingText;
    const local = timing.match(estimate);
    const beforeEstimate = timing.slice(0, local?.index).trimEnd().replace(/,$/, "").trimEnd();
    const scoped =
      local &&
      draft.stages.some(({ rounds }) =>
        rounds.some(({ source }) => beforeEstimate.endsWith(source) && !hasTime.test(source)),
      );
    const uncertainTime =
      uncertain.test(headings) ||
      uncertain.test((scoped ? beforeEstimate : timing).replace(sharedTimes, "")) ||
      context.split(/[,;]/).some(
        (part) =>
          /\b(?:all|both)\s+(?:times|durations)\b/i.test(part) &&
          uncertain.test(part),
      );
    if (
      exclusion.test(correctedMember || groupTime || sharedTime.test(choices) ? choices.replace(alternativeTime, "") : choices) ||
      exclusion.test(headings)
    )
      return "choice";
    if (
      reverseOrder.test(context) ||
      (interviews.length > 1 &&
        (sequentialGroup.test(context) ||
          ordinal.test(roundsText + clause)))
    )
      return "order";
    if (hasDuration && (uncertainTime || lowerBound.test(context))) return "timing";
    if (grouped && stated === undefined) {
      const total = remainder
        .split(sequence, 1)[0]
        .matchAll(roundTotal)
        .next().value;
      if (total) stated = numberOf(total[1] ?? total[2] ?? total[3]);
    }
    const timedLast = interviews.at(-1)?.minutes !== undefined;
    const shared = sharedTiming(remainder, !!groupTime || timedLast);
    const beforeShared = remainder.slice(0, shared?.index);
    const siblings = firstItem && listBreak.test(beforeShared)
      ? skippedItems(beforeShared, firstItem)
      : null;
    const skipped = beforeShared
      .replace(roundTotal, "")
      .replace(/[.,;]\s*$/, "")
      .trim();
    const omitted = omissions(skipped);
    const inScope = siblings
      ? siblings.length === beforeShared.length
      : !skipped ||
        (grouped &&
          omitted.missed &&
          !omitted.unverified &&
          !sentenceEnd.test(skipped) &&
          !sequence.test(skipped) &&
          !omitted.otherHeading);
    if (shared?.correction && timedLast && !skipped) {
      clearMemberTime();
      offset += shared.end;
    } else if (shared && (grouped || index === draft.stages.length - 1) && inScope) {
      offset += shared.end;
      if (siblings?.timed ?? omitted.timed) clearAmbiguousTime();
      else if (!partial || !skipped || next) applyTime(shared, uncertainTime, !!skipped);
      missed ||= !!siblings || omitted.missed;
    } else if (siblings?.length) {
      missed = true;
      offset += siblings.length;
      if (siblings.timed) clearAmbiguousTime();
    }
    const rest = firstClause(description.slice(offset, end));
    const trailing = omissions(rest.replace(roundTotal, ""));
    if (grouped && trailing.timed) {
      clearAmbiguousTime();
      if (trailing.missed && !trailing.otherHeading && !trailing.unverified)
        offset += rest.length;
    }
    if (groupTime && !(partial && !next && shared && skipped)) {
      if (!groupMinutes || budget) {
        if (!partial) notes.push(`“${groupTime}” is unclear. Confirm the duration for ${stage.name}.`);
      } else {
        for (const row of timeCandidates) row.minutes ??= groupMinutes;
      }
    }
    if (!partial && grouped && (missed || trailing.missed))
      notes.push(
        `Some listed rounds may be missing from the initial draft for ${stage.name}. Compare it with the original description.`,
      );
    if (
      !partial &&
      stated !== undefined &&
      stated > 0 &&
      interviews.length !== stated
    )
      notes.push(
        sentenceList && /\bon[ -]?site$/i.test(stage.name)
          ? `Description says ${counts[stated] ?? stated} onsite ${stated === 1 ? "round" : "rounds"}; ${counts[interviews.length] ?? interviews.length} ${interviews.length === 1 ? "is" : "are"} listed. Review the draft.`
          : `The original description stated ${stated} rounds for ${stage.name}. The initial draft had ${interviews.length}. Check the count.`,
      );
    stages.push({ name: uncertainScreen.test(stage.name) ? "Screening" : stage.name, interviews });
  }
  const tail = description.slice(offset);
  if (!partial && hasRoundTime && hasTime.test(tail)) return "timing";
  unquoted.push(tail);
  if (!partial && unquoted.some(namesInterview))
    notes.push(
      "Some interviews may be missing from the initial draft. Compare the stages with the original description.",
    );
  return { draft, stages, notes };
}

export function validateProcess(description: string, value: unknown) {
  return resolveProcess(description, value)?.draft;
}

// Recovery is intentionally narrower than agent-assisted drafting. Accept a
// complete, recognizable list only, then run the same source and timing checks.
function listedType(label: string): (typeof kinds)[number] | undefined {
  const dictated = dictatedLabel(label);
  if (dictated) return dictated.type;
  if (/^systems? designs?(?: (?:rounds?|interviews?))?$/i.test(label)) return "System design";
  if (/^behaviou?r(?:al)?(?: (?:questions?|interviews?|rounds?))?$/i.test(label)) return "Behavioral";
  if (/^coding(?: (?:interviews?|rounds?))?$/i.test(label)) return "Coding";
  if (/^(?:project )?(?:deep dive|dive deep)(?: interview)?$/i.test(label)) return "Other";
  if (/^cross[ -](?:functional(?:ity)?(?: team)?|team) (?:interview|collaboration)(?: with [\w -]+)?$/i.test(label))
    return "Cross-functional";
  if (/^(?:recorded |phone )?screen(?:ing)?$/i.test(label)) return "Other";
  if (/^recruiter (?:screen(?:ing)?|call|interview)$/i.test(label)) return "Recruiter";
  if (/^hiring manager (?:call|interview)$/i.test(label)) return "Hiring manager";
}

// Recover typed lines only when every line is a recognizable interview and
// the rows under the onsite heading add up to its stated count.
function recoverLines(description: string) {
  const lines = description
    .split(/\r\n?|\n/)
    .map(line => line.trim().replace(/^(?:\d+[.)]|[-*•])[ \t]+/, ""))
    .filter(Boolean);
  const onsite = /^(?:virtual )?on[ -]?site\b/i;
  const at = lines.findIndex(line => onsite.test(line));
  if (at < 0) return;
  const name = lines[at].match(onsite)![0];
  const heading = countedHeading(lines[at].slice(name.length));
  if (!heading) return;
  function round(source: string) {
    const parsed = parseRound(source);
    const count = countedRound(parsed.name);
    const label = (count?.name ?? parsed.name).replace(focusNotes, "").trim();
    const type = listedType(label) ??
      (/^business partner$/i.test(label) ? "Cross-functional"
        : /^(?:in-)?experience interview$/i.test(label) ? "Other" : undefined);
    return type && !count?.ambiguous ? { name: parsed.name, source, type } : undefined;
  }
  const stages: ProcessOutput["stages"] = [];
  for (const line of lines.slice(0, at)) {
    const row = round(line);
    if (!row) return;
    stages.push({ name: row.name, rounds: [{ source: row.source, type: row.type }] });
  }
  const rounds: ProcessOutput["stages"][number]["rounds"] = [];
  for (const line of lines.slice(at + 1)) {
    const row = round(line);
    if (!row) return;
    rounds.push({ source: row.source, type: row.type });
  }
  const resolved = resolveProcess(description, { stages: [...stages, { name, rounds }] });
  if (resolved?.stages.at(-1)?.interviews.length === heading.stated) return resolved;
}

export function recoverProcess(description: string) {
  if (/[\r\n]/.test(description.trim())) return recoverLines(description.trim());
  const match = description.match(
    /^(?:(.+?)(?:,?\s+(?:(?:then\s+)?followed by|then)\s+(?:a |the )?))?((?:virtual )?on[ -]?site)\b(.+)$/i,
  );
  if (!match) return;
  const [, screen, name, rest] = match;
  const intro = rest.match(groupIntro);
  if (!intro) return;
  const stages: ProcessOutput["stages"] = [];
  if (screen) {
    const label = screen.replace(/^(?:one|a|first round is)\s+/i, "");
    const source = label.replace(/\s+which (?:is|lasts) [\w-]+ minutes?$/i, "");
    const { name } = parseRound(source);
    const type = listedType(name);
    if (!type) return;
    stages.push({ name, rounds: [{ source, type }] });
  }
  const rounds: ProcessOutput["stages"][number]["rounds"] = [];
  const names = withoutSharedTiming(rest.slice(intro[0].length).replace(/\.$/, ""), !!intro.groups?.amount);
  for (const source of roundParts(names)) {
    const parsed = parseRound(source);
    const count = countedRound(parsed.name);
    if (count?.ambiguous) return;
    const type = listedType(count?.name ?? parsed.name);
    if (!type) return;
    rounds.push({ source, type });
  }
  stages.push({ name, rounds });
  const resolved = resolveProcess(description, { stages });
  // Never fill a short list with invented rows. Surplus named rounds are
  // independently grounded and the resolver flags the discrepancy for review.
  if (!resolved) return;
  if (intro[1] && resolved.stages[stages.length - 1].interviews.length < numberOf(intro[1])) return;
  return resolved;
}

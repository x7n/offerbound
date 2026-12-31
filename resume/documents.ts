import { z } from "zod";

export const interviewFile = "interview-process.md";
export const evaluationFile = "resume-evaluation.md";
export const rewriteFile = "story-rewrite.md";
const evaluationV1 = `# Resume evaluation

## Used when
In Resume, after the candidate chooses Evaluate resume. Also used to validate a proposed story rewrite before Apply is available. Evaluate only the selected resume and sections. Profile and contact details are excluded.

## Scope
Can the reader tell what the candidate personally did, decided, or owned? Use the role and team for context. Keep team achievements separate from individual contributions. Ask about ownership only when it materially changes how the story reads.

## Impact
Can the reader tell what changed, for whom, or what issue the work prevented? Qualitative outcomes count. Ask for a number only when the candidate can verify it and it would clarify the result. Preserve qualifiers such as “in simulations” and “before launch.”

## Overall
Check that prominent skills and summary claims have support in the experience. Flag material contradictions and repeated claims. Skip absent sections. Check Summary last and only if selected.

## Decision and output
Review Work Experience role by role and story by story, then Skills and any selected supporting sections. Return a pass or one consequential gap for each checked item. When both Scope and Impact need work, raise the gap that most limits understanding first. Link every finding to its exact item and a short quote. Ask one question that the candidate can answer from memory or evidence. Leave the resume unchanged.

## Examples
- Pass: “Built a shared component library adopted by four product teams.” The action and observed adoption are clear.
- Impact: “Added keyboard checks to the release workflow.” Ask what the checks caught before release.
- Scope: “Improved account setup.” Ask which step the candidate changed and what they personally did.`;

const evaluationV2 = `# Resume evaluation

## Used when
In Resume, after the candidate chooses Evaluate resume. Also used to validate a proposed story rewrite before Apply is available. Profile and contact details are excluded.

## Scope
Read each story in its role and team context. What problem did the candidate tackle, and what did they personally change, decide or own? Distinguish team results from individual actions. Ask about a missing method, workflow, tool or scale only if it would clarify the contribution.

## Impact
What was broken, slow or costly before? What changed, for whom, or what issue did the work prevent? A task alone is not an outcome. Qualitative results count. For an unclear metric or claim, ask about the baseline, attribution or missing qualification (for example, simulation versus production). Preserve stated qualifiers. Never require a number for a clear result or invent one.

## Overall
Check prominent skills and summary claims against the experience provided. Flag material contradictions, unsupported claims and repetition. Do not assume unseen experience is missing. Skip absent sections.

## Decision and output
Review Work Experience role by role and story by story, then Skills and supporting sections, with Summary last. Check Scope and Impact independently. Pass clear stories. Lead with the most consequential gap. Include a second only when the other criterion has an independent material gap requiring a different fact. Give at most one Overall gap per section. Quote exact evidence for each gap and ask one focused question per gap. Skip stylistic preferences. Leave the resume unchanged.

## Examples
- Pass: “Built a shared component library adopted by four product teams.” The action and observed adoption are clear.
- Impact: “Added keyboard checks to the release workflow.” Ask what the checks caught before release.
- Scope and Impact: “Helped improve deployment reliability.” Ask which change the candidate owned and separately what changed for teams deploying releases.`;

const evaluationV3 = `# Resume evaluation

## Used when
In Resume, after the candidate chooses Evaluate resume. Also used to validate a proposed story rewrite before Apply is available. Profile and contact details are excluded.

## Scope
Read each story in its role and team context. What was broken, slow, risky or costly before the work? What did the candidate personally change, decide or own, and how? Check for a specific workflow, tool or system when it clarifies the approach. Do not require a tool where irrelevant. Distinguish team outcomes from individual work. Never infer attribution or turn a duty into an invented achievement.

## Impact
What changed afterward, who benefited and what evidence shows the result? Prefer verified before-and-after measures such as time saved, revenue protected, fewer errors or reduced risk when available. A clear qualitative outcome is valid without a number. Preserve qualifications such as “in simulations” and “before launch.” Never invent a baseline, measure or result.

## Role summaries
Use Scope to check what product, platform or domain the role served and for whom, what system, workflow or boundary the team owned, and the candidate's own remit within that team. Read the role heading and summary together. A concise mandate is enough. Pass when the context is clear. For material ambiguity or overstatement, ask one precise question about the most useful missing detail. If a verified story from this role supplies it, point to that evidence in the reason instead of guessing or asking for the same fact again. Do not require metrics, a recap of achievement bullets or a summary for a role without one.

## Overall
Check prominent skills and summary claims against the experience provided. Flag material contradictions, unsupported claims and repetition. Do not assume unseen experience is missing. Skip absent sections.

## Decision and output
Review all Work Experience stories in role order, then present role summaries, then Skills and supporting sections, with overall Summary last. Check Scope and Impact independently for stories. Pass clear items. Lead with the most consequential gap. Include a second only for an independent material gap in the other story criterion. Give at most one Scope gap per role summary and one Overall gap per other section. Quote exact evidence for each gap. Ask one focused question about the missing baseline, action, method, scope or outcome. Never ask the candidate to repeat evidence already supplied. Skip stylistic preferences. Leave the resume unchanged.

## Examples
- Pass: “Automated release checks in CI, cutting reviewers’ manual checks from 30 minutes to 5 per release.” The method, beneficiary and observed change are clear.
- Impact: “Maintained the release checklist.” Ask which issues the checklist caught, if any.
- Scope and Impact: “Helped improve deployment reliability.” Ask which change the candidate owned and separately what changed for teams deploying releases.`;

const previousDefaults = {
  [evaluationFile]: `# Resume evaluation

## Decision and output
Use the item’s section to select its rule below. Within each role, review the stories in order and then that role’s present summary before moving to the next role. Review supporting sections next and the overall resume Summary last. Skip absent optional sections. Profile stays local. Leave the resume unchanged.

Pass clear items. For a material gap, quote the exact item, give a brief reason and ask one precise question about the missing fact. Never ask the candidate to repeat evidence already provided. Point to verified evidence instead. Never invent facts, attribution or measures. Preserve qualifications such as “in simulations” and “before launch.”

## Stories (experience)
Check Scope and Impact independently. Lead with the most consequential gap. Include a second only if the other criterion needs a different material fact.

- Scope: What was broken, slow, risky or costly before? What did the candidate personally change and how? Ask about a specific workflow, tool or system only when it clarifies the approach. Separate personal actions from team results.
- Impact: What changed afterward and who benefited? Prefer verified before-and-after measures such as time saved, revenue protected, fewer errors or reduced risk where available. A clear qualitative outcome counts. A duty alone does not establish an achievement.

## Role summaries (roleSummary)
Check Scope only. Read the role heading and summary together against stories from this role alone. What product, platform or workflow did the role serve, and who used it? What system, workflow or boundary did the team own? What was the candidate’s own remit within the team? Mention scale only if evidenced and helpful. Flag materially missing context or conflicting scope. When the answer is already in a story, cite it and ask only about what remains unclear. A concise mandate is sufficient. Do not ask for before-and-after KPIs, metrics or a recap of achievement bullets. A role summary is optional.

## Supporting sections (skills, education, sections)
Check Overall. Flag a material inconsistency, unsupported claim or unnecessary repetition in the selected section. Check skills against available experience. Never infer a gap from evidence outside this request.

## Overall resume Summary (summary)
Check Overall. Does the summary convey a clear professional focus or strengths, level or scope, and the strongest supported themes across roles? Compare it with the available career evidence and skills. Identify generic or exaggerated claims and redundant bullets that could be removed. Keep a concise, credible positioning statement. Do not require a job target, a metric or a single-project narrative. Do not treat missing batches as missing experience.

## Examples
- Story pass: “Automated release checks in CI, cutting reviewers’ manual checks from 30 minutes to 5 per release.”
- Story Impact: “Maintained the release checklist.” Ask what issues the checklist caught, if any.
- Role Scope: “Worked on several projects.” Ask which workflow the team owned.
- Overall Summary: “World-class innovator.” Ask which demonstrated strength should lead.`,
  [rewriteFile]: `# Story rewrite

## Used when
In Resume, when the candidate selects Guide me to rewrite on a story. Use the original story, its role context, and the candidate’s confirmed answers. Use resume-evaluation.md to decide whether the proposed story is ready.

## Ask
Start with the specific finding. For Scope, ask what the candidate did, owned, or decided. For Impact, ask what changed, who benefited, or which issue the work prevented. Ask one focused question at a time. If an answer still leaves a material gap, ask a narrower follow-up before drafting. If the candidate has no evidence, preserve the original or offer a narrower claim that the evidence supports.

## Write
Use plain verbs and the candidate’s own vocabulary. Make the smallest useful change. Keep technical terms that carry meaning. Preserve dates, quantities, team versus individual credit, and qualifiers. Drop generic praise and inflated claims. Keep the work as one scannable bullet unless the candidate chooses otherwise.

## Validate
Check the draft against Scope, Impact, and Overall in the evaluation rubric. Check that every new fact comes from a confirmed answer and still applies to this role. If a material criterion fails, ask about the specific remaining gap. Present the original and the proposed bullet together after validation. Apply only when the candidate approves.

## Recheck
Keep the validated result for the same wording, evidence, and rule versions. Ask new questions only when a material input changes. A stylistic preference alone does not reopen a passed story.

## Example
When the candidate confirms that keyboard checks caught a checkout focus trap and the team fixed it before launch, propose: “Added keyboard checks to the release workflow, catching a checkout focus trap that the team fixed before launch.”`,
};
const roleDefaults = {
  [evaluationFile]: `# Resume evaluation

## Work Experience

Evaluate one role as a unit. Read its heading, role summary, and available stories together. Use the summary to understand the product, audience, team responsibilities, and personal remit. Use the stories to see how the candidate acted and what changed. Keep evidence within its role.

Return one short verdict per role. Say what the role communicates and what most limits it. If the role is clear and well supported, mark it checked without creating a finding.

When a change would help, point to the exact story or summary and recommend an action:
- **Keep** when a story adds distinct and useful evidence.
- **Refine** when a story is valuable but lacks the problem, candidate's action or approach, or an observed outcome.
- **Combine** when two stories describe the same accomplishment and one bullet could preserve the useful facts.
- **Omit** when a story repeats stronger evidence or names a duty already covered by the summary.
- **Rework the role** when its remit or most important accomplishments are unclear across the section. Say which facts would resolve the uncertainty before proposing a rewrite.

Ask about the highest-value missing fact first. Reuse answers already present in another story from this role. Prefer verified before-and-after results when available. A concrete qualitative result counts. Preserve individual and team attribution, qualifiers, and exact numbers. Do not treat missing or excluded evidence as evidence of a gap.

Check Scope and Impact within each story. What was broken, slow, risky or costly before? What did the candidate personally change and how? What changed afterward and who benefited? Ask about a workflow, tool or scale only when useful. A duty alone does not establish an achievement. A role summary is optional.

Link every recommendation to exact evidence. Prioritize material changes. Skip stylistic preferences. Profile stays local. Leave the resume unchanged.

## Supporting sections (skills, education, sections)
Check Overall. Flag a material inconsistency, unsupported claim or unnecessary repetition in the selected section. Check skills against available experience. Never infer a gap from evidence outside this request.

## Overall resume Summary (summary)
Check Overall. Does the summary convey a clear professional focus or strengths, level or scope, and the strongest supported themes across roles? Compare it with the available career evidence and skills. Identify generic or exaggerated claims and redundant bullets that could be removed. Keep a concise, credible positioning statement. Do not require a job target, a metric or a single-project narrative. Do not treat missing batches as missing experience.`,
  [rewriteFile]: `# Story rewrite

Start from the candidate's chosen role recommendation. Ask only for material facts not already available in that role. Propose the smallest set of changes that resolves the issue. Show which bullets are kept, changed, combined, or suggested for removal. Preserve all approved source evidence, even when a bullet is omitted from this resume. Use plain language and confirmed facts.

Validate the proposed result in the context of the full role with the same pinned evaluation rule. Check coverage and redundancy again after a merge or removal. If a material gap remains, ask about it before offering Apply. Display the proposed changes for approval. Keep the current version intact until the candidate applies them.

## Single-field proposals

For a role summary, address the selected question about scope without turning the summary into an achievement list. For the overall Summary, check professional positioning against career evidence. Keep dates, quantities, attribution and qualifications intact. Changes to multiple bullets and removal suggestions are advisory only. Keep validated results only while wording, evidence and pinned guidance match.`,
};
const singleRoleDefaults = {
  [rewriteFile]: `# Story rewrite

## Guide a role
Read the evaluated role and recommendations together. Build a short plan in priority order. Keep distinct accomplishments intact. Start with the missing fact that would most improve the role. Use the recommendation and exact wording to ask one short, specific question at a time. Explain why it matters in plain language. Reuse evidence already supplied within this role. Never ask for a fact already known.

Check the pending answer against the specific gap before moving on. If vague, contradictory, speculative or missing the requested scope, action or observed outcome, explain what is missing and ask a narrower follow-up. Ask for a complete corrected sentence because rejected answers are discarded. Accept a concrete qualitative result. Do not require a metric. After two unsuccessful attempts suggest skipping. Never use skipped material.

- Summary: clarify the product, audience, team boundary and personal remit only where unclear. Ask for a concise replacement if the original adds nothing.
- Refine: ask what changed, how the candidate acted or what happened, whichever useful fact is missing. Append only supported details.
- Combine: keep both complete accounts of one accomplishment together when doing so reduces fragmentation without repeating claims. Otherwise leave them alone.
- Remove: always request a decision. Respect keep. If the candidate chooses strengthen, ask for missing evidence to make that duty a distinct accomplishment. Suggest removal only on agreement.
- Add: if the role suggests a separate example, anchor it to the related recommendation. Ask only for missing situation, personal action and observed result. Use complete candidate-confirmed sentences. Do not propose a new story unless the answers establish all three and are distinct from existing stories.

Stop once useful gaps have been addressed or skipped. Propose only grounded changes. Return complete without edits if none qualify. Validate coverage, attribution and redundancy against the same pinned evaluation rule. If validationFeedback identifies a remaining gap, ask about it before proposing again.

## Single-field proposals
For one story preserve the original and qualifications. For role summaries address scope. For overall Summary use professional positioning and career evidence. Keep dates, quantities and attribution intact. Leave the draft unchanged until approval.`,
  [evaluationFile]: `# Resume evaluation

## Work Experience

Evaluate one role as a unit. Read the heading, role summary and stories together as a recruiter or hiring manager would. Can a quick read tell you what the product or domain is, who uses it, what the team owns, what the candidate personally owns, and which accomplishments substantiate that scope?

Give one short verdict about what comes through and what most limits understanding. Check a present role summary in context. A clear team mission can still leave personal remit unclear. When the distinction matters, cite the summary and ask for the highest-value missing fact. If the stories already establish the answer, suggest bringing that supported context forward. Pass a clear summary without advice.

Surface distinct story gaps that materially affect this reading, even alongside a role-context finding. Suggest leading with the strongest evidence or adding supported context where useful. Avoid repeating the verdict or filling a quota. A clear, well-supported role can pass without recommendations.

When a change would help, point to the exact story or summary and recommend an action:
- **Keep** when a story adds distinct and useful evidence.
- **Refine** when a story is valuable but lacks the problem, candidate's action or approach, or an observed outcome.
- **Combine** when two stories describe the same accomplishment and one bullet could preserve the useful facts.
- **Omit** when a story repeats stronger evidence or names a duty already covered by the summary.
- **Rework the role** when its remit or most important accomplishments are unclear across the section. Say which facts would resolve the uncertainty before proposing a rewrite.

Ask about the highest-value missing fact first. Reuse answers already present in another story from this role. Prefer verified before-and-after results when available. A concrete qualitative result counts. Preserve individual and team attribution, qualifiers, and exact numbers. Do not treat missing or excluded evidence as evidence of a gap.

Check Scope and Impact within each story. What was broken, slow, risky or costly before? What did the candidate personally change and how? What changed afterward and who benefited? Ask about a workflow, tool or scale only when useful. A duty alone does not establish an achievement. A role summary is optional.

Link every recommendation to exact evidence. Prioritize material changes. Skip stylistic preferences. Profile stays local. Leave the resume unchanged.

## Supporting sections (skills, education, sections)
Check Overall. Flag a material inconsistency, unsupported claim or unnecessary repetition in the selected section. Check skills against available experience. Never infer a gap from evidence outside this request.

## Overall resume Summary (summary)
Check Overall. Does the summary convey a clear professional focus or strengths, level or scope, and the strongest supported themes across roles? Compare it with the available career evidence and skills. Identify generic or exaggerated claims and redundant bullets that could be removed. Keep a concise, credible positioning statement. Do not require a job target, a metric or a single-project narrative. Do not treat missing batches as missing experience.`,
};
const evaluationV7 = singleRoleDefaults[evaluationFile].replace("# Resume evaluation",
    "# Resume evaluation\n\nEvaluate resume substance only. Ignore contact details as evidence. Do not score or suggest changes to personal contact information.");

export const defaults = {
  ...singleRoleDefaults,
  [evaluationFile]: `# Offerbound 通用简历评估 Runbook

## 1. 共用规则

- **目标**：评估这份简历能否清楚、可信地说明候选人做过什么、承担过什么责任、产生过什么结果。没有职位描述也可以完成评估。
- **依据**：使用本次上传的简历和候选人在本次流程中明确确认的事实。候选人明确提供了职业方向时，可用它判断内容取舍。排除联系方式和 Profile 数据。
- **评估尺度**：沿用现有的 Scope 和 Impact。Scope 看问题、职责边界、本人行动和方法。Impact 看受益对象和可核实的变化。具体的定性成果同样有效。
- **反馈要求**：每条建议定位到栏目、岗位或原句，说明问题对阅读或判断有什么影响，并给出一个可执行的动作。用现有证据就能改清楚时，直接给出建议写法。缺少关键事实时，提出一个具体问题。
- **结果约定**：沿用现有评估结果结构和栏目结论。岗位经历按任职段归纳，技能、教育和其他栏目按证据、矛盾与重复检查，最后核对职业摘要。结果采用文字判断。

## 2. 六项评估规则

### 1. 全篇连贯性

- **看什么**：快速扫读简历开头，判断能否看出候选人的职业定位和最有代表性的成果。核对摘要与经历是否相互支持，跨岗位的晋升、转岗和职责变化是否容易理解。
- **何时提示**：重要成果埋在后文，摘要中的定位缺乏经历支撑，或两段任职的日期、头衔、职责归属出现具体矛盾。
- **怎么处理**：指出值得提前呈现的原文，或建议补一句能解释职责变化的说明。日期疑似冲突时，引用相关经历并请候选人核实。合理的并行任职可以直接保留。

### 2. 改写中的事实与数字

- **看什么**：检查建议写法是否改变了职责、成果归属、因果关系、时间、规模或指标。留意估算值、派生数字、占位符和可能涉及保密的细节。
- **何时提示**：新说法超出原文和已确认事实，数字的来源或测量口径不清楚，或稿件中还留有待填内容。
- **怎么处理**：能用原有事实说清楚时，保留原有事实。确有必要增加估算或派生数字时，说明依据和口径，请候选人确认，并保留必要的估算表述。对于可能涉密的内容，建议使用候选人确认可以公开的范围或表述。应用前清除未解决的占位符。

### 3. 全篇修改优先级

- **看什么**：判断哪些问题最影响读者理解候选人的职业定位、责任范围和代表性成果，哪些内容值得优先保留。
- **何时提示**：一项修改能明显改善全篇阅读，或同一个问题反复出现在多个岗位。
- **怎么处理**：把重复问题合并，按影响给出最多三项优先修改。每项写明涉及哪些内容、为什么先改、先做哪一步。指出一两处改写时值得保留的亮点。

### 4. 单条表述精炼

- **看什么**：检查句子是否清楚交代本人行动和结果，以及是否存在空泛修饰、重复信息或影响理解的长句。
- **何时提示**：措辞占了篇幅却没有增加信息，关键行动被埋在句尾，或读者无法区分个人贡献和团队成果。
- **怎么处理**：给出一条保留原意的修改建议，优先把行动和关键结果放到容易扫读的位置。如果句子已经清楚且具体，建议保留。如果精炼仍依赖未知事实，只追问最有用的一项。

### 5. 工程师的 AI 能力证据

- **看什么**：工程类简历是否体现候选人如何在实际工作中使用 AI，或如何设计、交付和维护 AI 功能。关注工程场景、本人贡献、验证方式和可说明的结果。辅助编程、测试、排障和交付都可以提供证据。
- **何时提示**：简历只列工具名，声称效率提升却缺少具体场景或依据，或完全没有体现 AI 实践。
- **怎么处理**：已有具体案例时，建议突出最有说服力的一处。只有工具名时，追问一次具体使用场景或验证方法。没有相关内容时，写「简历未体现 AI 实践」，并询问是否有实际经历可补充。评估结论描述简历里的证据。

### 6. 经历权重与篇幅

- **看什么**：按证据强度、与当前职业定位的关联、时间和独特性，判断每段经历值得展开到什么程度。对有 20 年以上经验的候选人，重点检查近期代表性成果是否有足够篇幅，以及早期岗位是否重复展开了同类职责。
- **何时提示**：早期经历挤占了近期重要成果的位置，多段经历重复列出相同的职责，或重要的晋升、稀缺能力和责任规模被压缩得看不出来。
- **怎么处理**：给出明确的**保留、压缩、合并或省略**建议，并解释原因。早期经验如果能证明后续经历没有体现的能力或责任，就保留最关键的事实。经历年份影响展开程度，最终取舍依据是它对整份简历的贡献。

## 3. 报告排序

1. **先给全篇判断。** 用一两句话说明简历现在最清楚地证明了什么，以及最影响理解的问题。
2. **再给优先动作。** 列出最多三项值得先改的内容。每项包含原文位置、问题和下一步。标出值得保留的亮点。
3. **再给栏目与岗位明细。** 沿用现有的逐岗结论和栏目顺序。全篇已经解释过的问题在对应位置简短引用，把详细建议留给该段独有的问题。
4. **最后集中列待确认事实。** 只列会影响修改结果的问题。同一个事实只问一次，并写明回答后可以解决哪条建议。

优先处理事实矛盾和证据不足，其次处理影响全篇理解的结构和篇幅，最后处理局部措辞。AI 证据缺口按它对这份工程简历的影响排序。

## 4. 改写与复评停止条件

| 阶段 | 执行动作 | 停止条件 |
|---|---|---|
| **初评** | 在一次评估里完成六项检查，合并重复发现，给出按优先级排列的报告。 | 报告已覆盖适用项，且每条优先建议都有原文位置和下一步。待确认的问题随报告交付。 |
| **局部改写** | 处理用户选中的内容。基于现有事实给出一个可审阅版本。缺少会改变写法的关键事实时，问一个具体问题。 | 已给出可审阅版本，或该处改写正在等待候选人确认。其他有充分证据的选中内容可以继续。 |
| **应用前复评** | 用同一套 rubric 检查修改内容，以及直接受它影响的摘要、岗位归属或上下文。核对是否引入新事实、丢失关键信息或产生矛盾。 | 原问题已解决、事实有依据、相关内容一致时，交给用户应用。仍有实质问题时，指出具体位置和未满足的条件，等待用户决定。 |
`,
};
type ResumeFile = keyof typeof defaults;
export type Filename = ResumeFile | typeof interviewFile;
const markdown = z.string().max(12000).regex(/\S/);
const history = z.array(markdown).min(1);
export const documents = z.strictObject({
  [interviewFile]: history.optional(),
  [evaluationFile]: history.optional(),
  [rewriteFile]: history.optional(),
});
type Documents = z.infer<typeof documents>;
export function savedInterviewRunbook(files: Documents | undefined) {
  const history = files?.[interviewFile];
  return history && { version: history.length, markdown: history.at(-1)! };
}

export function versions(files: Documents | undefined, filename: ResumeFile) {
  return (
    files?.[filename] ??
    (filename === evaluationFile
      ? [evaluationV1, evaluationV2, evaluationV3, previousDefaults[evaluationFile], roleDefaults[evaluationFile], singleRoleDefaults[evaluationFile], evaluationV7, defaults[evaluationFile]]
      : [previousDefaults[filename], roleDefaults[filename], defaults[filename]])
  );
}

export function shareableRunbook(document: { filename: ResumeFile; markdown: string }, safe: (value: string) => boolean) {
  const builtins = new Set(versions(undefined, document.filename).flatMap(text => text.split("\n")));
  const custom = document.markdown.split("\n").filter(line => !builtins.has(line));
  return safe(custom.join("\n"));
}

export function documentSchema<T extends Filename>(filename: T) {
  return z.strictObject({
    filename: z.literal(filename),
    version: z.int().positive(),
    markdown,
  });
}

export function activeDocument<T extends ResumeFile>(
  files: Documents | undefined,
  filename: T,
) {
  const history = versions(files, filename);
  return { filename, version: history.length, markdown: history.at(-1)! };
}

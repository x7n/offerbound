# Resume structure

How an imported resume keeps its sections, roles and bullets from import to
export. Evaluation and rewrites are described in
[resume evaluation](resume-evaluation.md).

## What stays in place

- **Sections** keep the order of the imported file in **Structured**, saved
  versions, comparisons and every download. Saved versions and downloads also
  keep the source headings. **Structured** uses the standard names for Summary,
  Skills, Education and Work Experience.
- **Several headings for one standard part**, for example two work sections,
  are combined at the first one and use its heading. A second Summary or
  Education section stays separate with its own heading.
- **Roles** keep their source order. A return to an earlier employer stays
  where it is and does not join the first stay. Consecutive roles at one
  company share a company heading.
- **Bullets** stay with the role they were written under. A repeated duty is
  kept in each role that lists it.
- **Unrecognized jobs** stay in **Needs review** with their text. They do not
  join the role above or below, except for the undated Chinese case under
  [Known limits](#known-limits).

An unindented Chinese line directly below a bullet without final punctuation
is read in one of three ways:

- It continues the bullet when it is plain text, or when the bullet ends in an
  open connector such as `和`, `从` or `，`. A count such as `3 名测试工程师`
  is plain text, not a title.
- It starts a new role when it is a recognized job heading with its own dates
  or a company name.
- Otherwise it is in doubt, for example `Java 后端开发` or `上海 · 广州`. The
  role above keeps its heading and earlier bullets. The line and what follows
  stay in **Needs review** until the next recognized heading.

The local parser decides the structure. An agent scan can return entries in
any order. The app matches them to the source and keeps the source order.

`template.layout` stores the order as a list of parts with their original
headings. It is optional. A resume saved without it uses the standard order:
Summary, Skills, Experience, Education, then other sections. A new section
goes last. Backups include the field and accept records without it.

## Recognized forms

English and Chinese section headings, dates and titles are recognized. Chinese
rules are in `resume/chinese.ts` and apply only to lines with Chinese text.

- Company, title, team, place and dates can share a line. On separate lines,
  these orders are read in full:
  - Company then title, with the dates above, between or below them.
  - Title, company, then dates.
  - A place below both the company and the title, in any of these orders.
  - A team line without a label or dates, between a company and the title
    below it.
- Dates can be in brackets. A place in the same brackets becomes the location.
  Dates above a company or title stay in **Needs review** when the role before
  them has none, because they may belong to that role.
- Dates can use words, numbers, `2019年3月` or `2019.03`, and end with
  `至今` or Present.
- A tool list without final punctuation continues on the next line when that
  line is also a list, or when the list ends in a comma. A role description
  continues only into an open phrase without numbers. Recognized work
  statements and job headings are not joined. A line that is not joined stays
  in **Needs review** with the bullets after it. Above the first bullet, it
  takes the whole role there. Several descriptions in one role are all kept.
- Bullets can use symbols, `1.`, `1、` or `（1）`. Lists made in Word are read
  from the document's list formatting.
- Labels such as `工作职责：` or Key achievements are context, not bullets.

Name, contact and identity labels in Chinese follow the same privacy rule as
English. A line with a recognized label is not sent to an agent. If it sits
inside a role, a scan leaves out that whole role and it stays in the local
draft. An evaluation leaves out only the story, summary, skill, education
entry or other section that holds the label.

Two rules decide what counts as a Chinese label:

- An identity word, such as `姓名`, `联系人`, `地址`, `签证` or `薪资`, makes a line,
  field or clause private when it comes first, whatever follows it.
- A contact channel, such as `电话`, `微信` or `飞书`, is private before a colon,
  an equals sign or `是`, or when an account or number follows. `微信 SDK` and
  an employer such as `飞书 | 2019.03-2022.05` can still be shared.

Any short label that ends in one of these words before a colon is private too.
Brackets or symbols around a label, such as `【微信】abc123` or `★ 联系人 王某`, do
not change either rule.

## Leaving stories out

Moving sections or stories is not offered. To leave out a story, evaluate the
resume and use **Guide me through this role**. **Remove from this draft** appears
when the evaluation advises it. The decision recorded in
[issue 103](https://github.com/x7n/offerbound/issues/103) and the action compare
as follows.

- **The candidate chooses:** matches. Each removal can be unchecked. It is
  offered only for stories the evaluation or the guide suggests.
- **Only the working draft changes:** matches. The original and saved versions
  stay the same.
- **No agent check when wording is unchanged:** differs. **Agree to remove**
  sends a request and **Check selected changes** sends another. **Apply**
  appears only if the whole role passes. Another finding in the role can block
  a removal.
- **A prompt to evaluate again follows:** partly. The report, when there is one,
  says to evaluate again. The button reads **Evaluate again**, or **Retry
  unchecked** while some results are not verified.

## Verification and limits

Automated tests use two synthetic resumes, English and Chinese, that cover more
than 20 years. They check TXT, Word and multi-page PDF imports, review, an agent
scan with reordered results, saving, and all three downloads. The PDF and Word
downloads are imported again and compared. Tests run on desktop and at 320px.

On 2026-12-31 the two synthetic resumes also went through a live scan and the
default v8 evaluation with Claude Sonnet 5.6. Scans took about 12 seconds and
evaluations about 37. Both scans kept every role, bullet and section in order.
Both reports picked recent results as strengths and advised leaving out the
repeated early duties. The English report also cited the AI work and asked for
an outcome for the older department leadership.

- In two of three Chinese evaluations, three of twelve results were marked as
  not verified and the report said **Limited context**. In the reply inspected,
  each had two questions in one field. The app accepts one question per
  finding. Evaluate again to retry.

With the final parser, both languages also went through the whole live journey:
scan, evaluation, edit and export. In each, two repeated duties were removed
from a 2011 role. The downloads kept every other bullet, all six roles, the
section order and the headings. In two earlier runs, one per language, the
agent check described in [Leaving stories out](#leaving-stories-out) blocked
the removal.

### Known limits

- A job with a title the app does not know needs manual placement.
- A Chinese line that is only a name, or a heading written with a comma such as
  `字节跳动，首席布道师`, reads as plain text below an unfinished bullet and
  joins it. So does an undated job below a bullet that ends in a connector
  such as `和` or `，`, or that it is indented under.
- An undated title such as `Head of Product` directly below an English bullet
  without final punctuation reads as the rest of that bullet.
- Below a role description without final punctuation, a Chinese line that is
  only a name joins it. Below a tool list, a heading written with a comma joins
  it when neither field looks like a company or a title.
- A line that is not joined to the tool list or role description above it, such
  as `Kubernetes` below `Tools: Go, Java, AWS`, sends the whole role to
  **Needs review** when it sits above the first bullet. The text is kept.
- A team name can be saved as the employer when it shares its line with dates,
  follows a blank line, or opens a second team at the same company. The second
  team is not flagged for review. Check the employer after import.
- Other heading orders lose fields, and the lines that are not read stay in
  **Needs review**. For example:
  - Dates before the company on one line, with the title below, such as
    `2019年3月 - 至今 星河科技有限公司` above `高级工程师`, leave the role
    without its company and dates.
  - `部门：` and then `职位：` lines below a company leave the role without its
    company and team, and without dates that sit above them. With `Team:` and
    `Title:`, the whole role goes to review.
  - A place between the company and the title, such as `Acme`, `Portland, OR`,
    `Engineer`, leaves the role without its company and place, and without
    dates that sit above the title.
  - A place or team line above the company is not saved with the role. Dates
    next to that line, above the company, are not saved either.
  - Dates next to the title with the company below, such as `2019 - 2022`,
    `Engineer`, `Acme`, send the whole role to review. With dates first and a
    place below the company, only the dates are lost.
  - A place or team line between the title and a company below it, or a team
    line below the title, sends the whole role to review.
- Personal details written as free text, without a recognized label or contact
  format, can still be sent. Check the sharing notice and the text first.
- These words can also keep a line of ordinary work local, for example
  `对接企业微信：打通审批流程` or `姓名脱敏服务与权限审计`.
- A PDF has no paragraph marks. Wrapped lines in Summary and other sections
  keep their line breaks. Bullets show them in the editor, and downloads join
  the lines of untouched bullets.
- During an agent scan the page shows the standard order. The source order
  appears when the scan finishes.
- Chinese number units such as `万` and `亿` are not compared when the app
  checks numbers in a rewrite.
- Scanned pages and Traditional Chinese headings are not covered by tests.

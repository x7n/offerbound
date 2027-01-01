import { expect, test, type Page } from "@playwright/test";
import { Document, Packer, Paragraph } from "docx";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import PDFDocument from "pdfkit";
import { connectSyntheticAgents } from "./profiles";
import { draft as savedDraft } from "../backup/resumes";
import { checkSelection } from "../resume/checkSelection";
import { normalizeImport, reviewDocument } from "../resume/recognition";
import { maskContacts } from "../resume/rolePrivacy";
import { prepare } from "../resume/Sharing";
import { resolveScan } from "../resume/scan";
import { hasResumeContent, sourceChecks, type Draft, type ResumeVersion } from "../resume/store";
import { emptyTemplate, placements, removeSection } from "../resume/template";
import { safeLine } from "../resume/roles";
import { sharingFilter } from "../resume/sharingFilter";
import { storyText, versionText } from "../resume/VersionText";
import { wordText } from "../resume/wordText";

const careers = {
  zh: {
    text: readFileSync("tests/fixtures/career-zh.markdown", "utf8"),
    font: "NotoSansSC",
    name: "李明远",
    roles: [
      ["星河支付科技有限公司", "首席工程师", "2019年3月 - 至今", 5],
      ["星河支付科技有限公司", "高级技术专家", "2015年7月 - 2019年2月", 3],
      ["云帆物流信息技术有限公司", "技术经理", "2011年4月 - 2015年6月", 4],
      ["北辰电信软件有限公司", "研发部经理", "2007年5月 - 2011年3月", 4],
      ["远山网络技术有限公司", "高级软件工程师", "2004年8月 - 2007年4月", 3],
      ["青禾软件有限公司", "软件工程师", "2002年7月 - 2004年7月", 3],
    ],
    order: ["职业摘要", "专业技能", "教育背景", "工作经历", "项目经历", "证书", "语言"],
    cards: ["Profile", "Summary", "Skills", "Education", "Work Experience", "项目经历", "证书", "语言"],
  },
  en: {
    text: readFileSync("tests/fixtures/career-en.markdown", "utf8"),
    font: "NotoSans",
    name: "Morgan Example",
    roles: [
      ["Harbor Payments", "Principal Engineer", "March 2019 - Present", 4],
      ["Harbor Payments", "Staff Engineer", "July 2015 - February 2019", 2],
      ["Lumen Logistics", "Engineering Manager", "April 2011 - June 2015", 4],
      ["Cedar Telecom", "Director of Billing Engineering", "May 2007 - March 2011", 4],
      ["Juniper Networks Lab", "Senior Software Engineer", "August 2004 - April 2007", 3],
      ["Harbor Payments", "Software Engineer", "June 1999 - July 2004", 3],
    ],
    order: ["SUMMARY", "CERTIFICATIONS", "EXPERIENCE", "PROJECTS", "EDUCATION", "LANGUAGES"],
    cards: ["Profile", "Summary", "Skills", "CERTIFICATIONS", "Work Experience", "PROJECTS", "Education", "LANGUAGES"],
  },
};
type Career = (typeof careers)["zh" | "en"];
const destination = { provider: "codex" as const, engine: "gpt-6.2-sol", current: () => true, profile: false };

type Fields = Pick<ResumeVersion, "companies" | "template">;
function roles({ companies }: Fields) {
  return companies.flatMap(c => c.roles.map(r => [c.employer, r.title, r.dates, r.stories.length]));
}
// Wrapped lines differ by file type. Compare each bullet without line breaks.
function bullets({ companies }: Fields) {
  return companies.flatMap(c => c.roles.map(r => r.stories.map(s => s.contribution.replace(/\s+/g, "").replace(/[。.]$/, ""))));
}
function version(fields: Fields): ResumeVersion {
  return { ...fields, resumeId: "synthetic", versionId: "synthetic", name: "Synthetic", savedAt: new Date(0) };
}
function headings(text: string, { order }: Career) {
  return text.split("\n").filter(line => order.includes(line));
}

async function wordList(text: string) {
  // Real Word lists keep the marker outside the paragraph text.
  return Packer.toBuffer(new Document({ sections: [{
    children: text.split("\n").filter(Boolean).map(line => line.startsWith("- ")
      ? new Paragraph({ text: line.slice(2).replace(/[。.]$/, ""), bullet: { level: 0 } }) : new Paragraph(line)),
  }] }));
}
async function longPdf({ text, font }: Career) {
  const doc = new PDFDocument({ size: "LETTER", margin: 64, font: `public/resume-fonts/${font}_400Regular.ttf` });
  const chunks: Buffer[] = [];
  doc.on("data", chunk => chunks.push(chunk));
  const done = new Promise(resolve => doc.on("end", resolve));
  doc.fontSize(13);
  for (const line of text.split("\n"))
    if (line) doc.text(line.replace(/^- /, "• "), { lineGap: 3 });
    else doc.moveDown();
  doc.end();
  await done;
  return Buffer.concat(chunks);
}
function drafts(page: Page) {
  return page.evaluate(() => new Promise<Draft[]>((resolve, reject) => {
    const open = indexedDB.open("offerbound-resumes");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction("drafts").objectStore("drafts").getAll();
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
    };
  }));
}

for (const [language, career] of Object.entries(careers)) {
  test(`a long ${language} career keeps its roles, bullets and section order`, () => {
    const { fields, matches } = normalizeImport(career.text);
    expect(fields.template.name).toBe(career.name);
    expect(roles(fields)).toEqual(career.roles);
    const source = career.text.split("\n").filter(line => line.startsWith("- ")).map(line => line.slice(2));
    expect(fields.companies.flatMap(c => c.roles.flatMap(r => r.stories.map(s => s.contribution)))).toEqual(source);
    expect(matches.filter(row => row.label === "Unassigned")).toEqual([]);
    const checks = sourceChecks({ text: career.text });
    for (const { employer, roles } of fields.companies) for (const role of roles) for (const story of role.stories)
      expect(checks.supports(story, { employer, ...role })).toBe(true);
    expect(headings(versionText(version(fields)), career)).toEqual(career.order);
  });

  test(`a long ${language} career reaches the scan and evaluation complete`, () => {
    const { fields } = normalizeImport(career.text);
    const { approval } = prepare(career.text, destination, fields.template, true);
    const { task } = approval!.input;
    expect(approval).toMatchObject({ omitted: false, partial: false });
    expect(task.experience).toHaveLength(career.roles.length);
    expect(task.sections.map(row => row.label)).toEqual(fields.template.sections.map(row => row.label));
    expect(JSON.stringify(task)).not.toMatch(/李明远|Morgan|@example|0000|010 2000/);
    const experience = fields.companies.flatMap(({ employer, roles }) => roles.flatMap(({ title, team, dates, stories }) =>
      stories.map(({ contribution }) => ({ employer, title, team, dates, contribution }))));
    // The agent may return entries in any order. Source order wins.
    const result = resolveScan(task, {
      profile: { name: "", email: "", phone: "", location: "", authorization: "" }, links: [], custom: [],
      summary: task.summary, skills: task.skills, experience: experience.toReversed(), education: task.education, sections: task.sections,
    });
    expect(result?.pairsComplete).toBe(true);
    expect(result?.stories.map(({ item }) => item.contribution)).toEqual(experience.map(row => row.contribution));
    const { task: check, omitted } = checkSelection({ ...fields, revision: 0, receipts: [], findings: [] }, true);
    expect(omitted).toBe(false);
    expect(check.items.filter(item => item.section === "role").map(item => item.stories!.length))
      .toEqual(career.roles.map(row => row[3]));
    expect(check.items.filter(item => item.section === "sections")).toHaveLength(fields.template.sections.length);
  });

  test(`exported ${language} text imports again with the same structure`, () => {
    const { fields } = normalizeImport(career.text);
    const again = normalizeImport(versionText(version(fields)).replace(/^Profile\n/, "")).fields;
    expect(roles(again)).toEqual(career.roles);
    expect(bullets(again)).toEqual(bullets(fields));
    expect(headings(versionText(version(again)), career)).toEqual(career.order);
  });

  for (const type of ["pdf", "docx"] as const)
    test(`a ${language} ${type} upload survives review, save and download`, async ({ page }) => {
      const buffer = type === "pdf" ? await longPdf(career) : await wordList(career.text);
      if (type === "pdf") {
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        expect((await getDocument({ data: new Uint8Array(buffer) }).promise).numPages).toBeGreaterThan(1);
      }
      await page.goto("/experience");
      await page.locator("input[type=file]").setInputFiles({ name: "career." + type, mimeType: "application/octet-stream", buffer });
      const nav = page.getByRole("navigation", { name: "Resume sections" });
      await expect(nav.getByRole("link")).toHaveText(career.cards);
      await expect(page.locator("section > details.review-section h2")).toHaveText(career.cards);
      await expect(page.getByText(/Needs review/)).toHaveCount(0);
      const [draft] = await drafts(page);
      expect(roles(draft)).toEqual(career.roles);
      expect(bullets(draft)).toEqual(bullets(normalizeImport(career.text).fields));
      await nav.getByRole("link").last().click();
      await expect(page.locator("section > details.review-section").last()).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByText("Save resume", { exact: true }).click();
      await page.getByText("Open resume", { exact: true }).click();
      await expect(nav.getByRole("link")).toHaveText(career.cards);
      await page.getByRole("button", { name: "Resume tools", exact: true }).click();
      await page.getByRole("button", { name: /^Version 1 ·/ }).click();
      async function save(name: string) {
        const file = page.waitForEvent("download");
        await page.locator(".snapshot").getByRole("button", { name }).click();
        return readFile(await (await file).path());
      }
      const text = String(await save("Download full resume"));
      expect(headings(text, career)).toEqual(career.order);
      // One marker per bullet, with no line break left over from the page.
      expect(text.split("\n").filter(line => line.startsWith("• "))).toHaveLength(career.roles.reduce((n, row) => n + Number(row[3]), 0));
      expect(text).toContain(language === "zh" ? "发布周期从 3 周缩短到 2 天" : "cutting release cycles from 3 weeks to 2 days");
      let copies = 1;
      for (const [button, extension] of [["Download PDF", "pdf"], ["Download Word", "docx"]]) {
        const copy = await save(button);
        await page.goto("/experience");
        await page.getByText("Import resume", { exact: true }).click();
        await page.locator("input[type=file]").setInputFiles({ name: "copy." + extension, mimeType: "application/octet-stream", buffer: copy });
        await expect(page.getByRole("heading", { name: "copy." + extension })).toBeVisible();
        // Each stored copy keeps the structure of the first import.
        copies++;
        await expect.poll(async () => (await drafts(page)).map(roles)).toEqual(Array(copies).fill(career.roles));
        for (const copied of await drafts(page)) expect(bullets(copied)).toEqual(bullets(draft));
        if (extension === "docx") break;
        await page.getByRole("button", { name: "Saved resumes", exact: true }).click();
        await page.getByText("Open resume", { exact: true }).click();
        await page.getByRole("button", { name: "Resume tools", exact: true }).click();
        await page.getByRole("button", { name: /^Version 1 ·/ }).click();
      }
    });
}

for (const [language, career] of Object.entries(careers))
  test(`a connected scan of a long ${language} career keeps source order when the agent does not`, async ({ page }) => {
    const { fields } = normalizeImport(career.text);
    await page.goto("/experience");
    await connectSyntheticAgents(page);
    await page.reload();
    await expect(page.locator(".intake-disclosure")).toContainText("Profile stays local");
    const calls: string[] = [];
    await page.route("**/local-resume", route => {
      const body = route.request().postData()!;
      calls.push(body);
      const { task } = JSON.parse(body);
      const experience = fields.companies.flatMap(({ employer, roles }) => roles.flatMap(({ title, team, dates, stories }) =>
        stories.map(({ contribution }) => ({ employer, title, team, dates, contribution }))));
      const feedback = {
        profile: { name: "", email: "", phone: "", location: "", authorization: "" }, links: [], custom: [],
        skills: task.skills, summary: task.summary, education: task.education, sections: task.sections, experience: experience.toReversed(),
      };
      return route.fulfill({ contentType: "application/x-ndjson", body: [{ type: "started" }, { type: "complete", data: { feedback, usage: {} } }]
        .map(event => JSON.stringify(event) + "\n").join("") });
    });
    await page.locator("input[type=file]").setInputFiles({ name: "career.md", mimeType: "text/markdown", buffer: Buffer.from(career.text) });
    await expect.poll(async () => (await drafts(page))[0]?.receipts[0]?.outcome).toBe("Completed");
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain(fields.template.email);
    expect(calls[0]).not.toContain(career.name);
    const [draft] = await drafts(page);
    expect(roles(draft)).toEqual(career.roles);
    expect(bullets(draft)).toEqual(bullets(fields));
    await expect(page.getByRole("navigation", { name: "Resume sections" }).getByRole("link")).toHaveText(career.cards);
    await expect(page.getByText(/Needs review/)).toHaveCount(0);
  });

test("common Chinese heading layouts keep company, title, team and dates", () => {
  const cases: [string, unknown[]][] = [
    ["星河科技有限公司 高级工程师 2019.03-至今\n1. 主导网关重构，延迟下降 40%\n2、编写发布规范", ["星河科技有限公司", "高级工程师", "", "2019.03-至今", 2]],
    ["2019/03 ~ 至今  星河科技有限公司  高级工程师\n• 性能优化：将接口延迟降低 40%。", ["星河科技有限公司", "高级工程师", "", "2019/03 ~ 至今", 1]],
    ["星河科技有限公司    2019年3月至今\n高级工程师\n- 主导网关重构。", ["星河科技有限公司", "高级工程师", "", "2019年3月至今", 1]],
    ["星河科技有限公司\n职位：高级工程师\n2019年3月 - 2022年6月\n- 主导网关重构。", ["星河科技有限公司", "高级工程师", "", "2019年3月 - 2022年6月", 1]],
    ["星河科技有限公司｜支付平台部｜高级工程师｜上海｜2019年3月\u20142022年6月\n主导网关重构，延迟下降 40%。\n带领 5 人小组完成迁移。",
      ["星河科技有限公司", "高级工程师", "支付平台部", "2019年3月\u20142022年6月", 2]],
    ["Northwind 科技 | Staff Engineer | 2019 - 至今\n- 与 SRE 团队合作\n  建立告警规则，覆盖 120 个服务", ["Northwind 科技", "Staff Engineer", "", "2019 - 至今", 1]],
    ["2019.03-至今 腾云 高级 Java 开发工程师\n- 主导网关重构。", ["腾云", "高级 Java 开发工程师", "", "2019.03-至今", 1]],
    ["星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n工作职责：\n- 主导网关重构。\n工作业绩：\n- 指导 6 名高级工程师，其中 3 人晋升为技术负责人。",
      ["星河科技有限公司", "高级工程师", "", "2019年3月 - 至今", 2]],
  ];
  for (const heading of ["工作经历", "【工作经历】", "一、工作经验：", "## 工作经历"])
    for (const [block, expected] of cases) {
      const { fields, matches } = normalizeImport(heading + "\n" + block);
      expect(fields.companies.flatMap(c => c.roles.map(r => [c.employer, r.title, r.team, r.dates, r.stories.length]))).toEqual([expected]);
      expect(matches.filter(row => row.label === "Unassigned")).toEqual([]);
    }
});

test("a page break inside a role never joins the next company to its last bullet", () => {
  for (const [text, expected] of [
    ["工作经历\n北辰软件有限公司\n研发部经理 · 2007年5月 - 2011年3月\n• 主持年度技术谈判\n\n• 编写技术文档\n远山网络技术有限公司\n高级软件工程师 · 2004年8月 - 2007年4月\n• 开发短信网关",
      [["北辰软件有限公司", "研发部经理", "2007年5月 - 2011年3月", 2], ["远山网络技术有限公司", "高级软件工程师", "2004年8月 - 2007年4月", 1]]],
    ["EXPERIENCE\nCedar Telecom\nEngineering Manager · May 2007 - March 2011\n• Led the yearly negotiation\n\n• Wrote technical documents\nJuniper Networks Lab\nSenior Software Engineer · August 2004 - April 2007\n• Built the SMS gateway",
      [["Cedar Telecom", "Engineering Manager", "May 2007 - March 2011", 2], ["Juniper Networks Lab", "Senior Software Engineer", "August 2004 - April 2007", 1]]],
  ] as const) expect(roles(normalizeImport(text).fields)).toEqual(expected);
});

test("Chinese role descriptions and tool lists stay with their role", () => {
  const { fields } = normalizeImport("工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n公司简介：面向商户的支付平台。\n- 主导网关重构。\n技术栈：Java、Kafka");
  expect(fields.companies[0].roles[0]).toMatchObject({
    summary: "面向商户的支付平台。", skills: ["Java", "Kafka"], stories: [{ contribution: "主导网关重构。" }],
  });
});

test("common English heading layouts keep company, title and dates", () => {
  for (const [block, stories] of [
    ["Harbor Payments    March 2019 - Present\nPrincipal Engineer\n- Led the split.", 1],
    ["Principal Engineer\nHarbor Payments, March 2019 - Present\n- Led the split.", 1],
    ["Harbor Payments | Principal Engineer | March 2019 - Present\nKey achievements:\n- Reliability: Cut incidents by 40%.\n- Led the split.", 2],
  ] as const) {
    const { fields } = normalizeImport("EXPERIENCE\n" + block);
    expect(roles(fields)).toEqual([["Harbor Payments", "Principal Engineer", "March 2019 - Present", stories]]);
  }
});

test("an unrecognized job stays visible and never joins its neighbors", () => {
  const duty = "- Reviewed code.";
  const text = ["EXPERIENCE", "Acme | Engineer | 2019 - 2022", duty, "Pine | Wrangler of Bits | 2015 - 2019", duty, "Oak | Developer | 2012 - 2015", duty].join("\n");
  const { fields, matches } = normalizeImport(text);
  expect(roles(fields)).toEqual([["Acme", "Engineer", "2019 - 2022", 1], ["Oak", "Developer", "2012 - 2015", 1]]);
  const { rows } = reviewDocument({ text, matches }, fields);
  // The same duty also appears in recognized roles. This copy still needs review.
  expect(rows.filter(row => row.label === "Unassigned").map(row => row.text)).toEqual(["Pine | Wrangler of Bits | 2015 - 2019", duty]);
});

test("Chinese contact and identity details stay local", () => {
  const role = "星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。";
  const secret = /王某|1380|example|微信号|浦东|1980/;
  const text = `李明远\n手机：13800001111 | 邮箱：ming@example.com\n微信：微信号abc\n\n个人优势\n关注支付可靠性。\n联系地址：浦东新区示例路 1 号\n\n技能\n语言：Java\n微信：微信号abc\n\n工作经历\n${role}\n证明人：王某 13800002222\n\n证书\n出生年月：1980年1月\n`;
  const { fields } = normalizeImport(text);
  expect(fields.template).toMatchObject({ name: "李明远", phone: "13800001111", email: "ming@example.com" });
  const { task } = prepare(text, destination, fields.template, true).approval!.input;
  expect(JSON.stringify(task)).not.toMatch(secret);
  // As in English, a role that also holds a private line is not shared at all.
  expect(task.experience).toEqual([]);
  expect(prepare(text.replace(/证明人.*\n/, ""), destination, fields.template, true).approval!.input.task.experience).toEqual([role]);
  expect(maskContacts("负责网关。微信：微信号abc。联系电话：13800002222，继续优化。")).toBe("负责网关。█。█，继续优化。");
  // Product work that mentions a contact channel is not a contact detail.
  for (const work of ["对接微信支付与邮件通知，覆盖 30 万用户。", "优化地址解析服务，准确率提升 8%。"]) {
    expect(maskContacts(work)).toBe(work);
    const block = "星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- " + work;
    expect(prepare("工作经历\n" + block, destination).approval?.input.task.experience).toEqual([block]);
  }
});

test("Chinese contact and identity label variants never leave the device", () => {
  const labels = ["联系邮箱", "个人邮箱", "联系微信", "个人微信", "家庭电话", "办公电话", "移动电话", "紧急联系电话", "真实姓名", "推荐人姓名",
    "户籍所在地", "户口所在地", "现居住地", "国籍", "联系人", "紧急联系人", "英文名", "通信地址", "微信号码", "现居城市", "居住城市",
    "姓 名", "性 别", "电 话", "年 龄", "联系 电话", "电话（微信同号）"];
  for (const line of [...labels.map(label => label + "：甲乙丙"), "性别 男", "证明人 王某", "微信 abc123", "电话 8765 4321",
    "联系地址：上海市浦东新区，示例路 1 号", "推荐人：王某，李某"]) {
    expect(safeLine(line), line).toBe(false);
    expect(safeLine("- " + line), line).toBe(false);
    expect(maskContacts(line), line).toBe("█");
  }
  expect(maskContacts("姓名：\n甲乙丙")).toBe("█");
  for (const work of ["微信 SDK 接入与维护", "接入支付宝、微信", "负责校验用户邮箱", "重构用户 地址 解析"]) {
    expect(safeLine("- " + work), work).toBe(true);
    expect(maskContacts(work)).toBe(work);
  }
  for (const line of ["户籍所在地：湖南长沙", "姓 名：甲乙丙", "紧急联系人：王某", "现居住地：上海浦东新区"]) {
    const text = "个人优势\n关注支付可靠性。\n" + line + "\n\n工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。";
    const { task } = prepare(text, destination).approval!.input;
    expect(task.experience).toHaveLength(1);
    expect(JSON.stringify(task)).not.toContain(line);
  }
});

test("a private Chinese label is recognized whatever comes before it", () => {
  const lines = ["微信ID：abc123", "公司地址：上海浦东示例路1号", "证明人及电话：王某 8765 4321", "前主管电话：8765 4321", "姓名及电话：王某",
    "電話：87654321", "现居上海浦东", "出生于1980年1月",
    ...["邮寄地址", "学校邮箱", "父母电话", "我的微信", "手机及微信", "座机号", "电话号", "钉钉", "QQ群", "邮编", "WeChat",
      "紧急联络人", "配偶", "直属上级", "婚否", "身高", "健康状况", "薪水"].map(label => label + "：甲乙丙"),
    "微信号abc123", "籍贯湖南", "家住上海", "年龄30", "十年经验，现居上海浦东",
    "对接人微信：abc123", "对接人电话：8765 4321", "集成商联系人：王某", "实现人姓名：王某", "对接微信：abc123", "对接微信：王某",
    "微信同号：abc123", "WeChat: abc123", "WeChat ID mingyuan", "WeChat abc123", "飞书 abc123", "钉钉 abc123",
    "生日1980年1月", "地址上海市浦东新区示例路1号", "公司地址上海浦东", "居住上海浦东", "目前居住上海浦东",
    "姓名王某", "证明人王某", "民族汉族", "身高180", "QQ12345678",
    "微信mingyuan", "个人微信mingyuan_li", "微信是abc123", "加微信abc123", "领英 mingyuan", "个人主页 mingyuan.dev", "邮编 200000", "邮编200000",
    "联系：87654321", "联系我：87654321", "VX：mingyuan", "V信：mingyuan", "wx：mingyuan", "VX mingyuan", "驾照：C1", "驾照C1", "姓名是王某",
    "对接微信：王某某某某", "对接企业微信：打通审批流程",
    "联系人王某 电话 8765 4321", "证明人王某（主管）", "英文名Ming", "护照E12345678", "签证H1B", "期望薪资面议", "昵称：小明", "昵称小明",
    "汇报对象：王某", "微信公众号：abc", "公众号 abcde", "微信是王某", "电话 | 王某", "微信号 | abc123", "电话 2019 4321", "直接领导：王某",
    // An identity word at the start keeps the line local, even in a work line.
    "居住证系统后端开发", "姓名脱敏服务与权限审计", "地址解析服务，准确率提升 8%。"];
  const role = "星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。";
  for (const line of lines) {
    expect(safeLine(line), line).toBe(false);
    expect(safeLine("- " + line), line).toBe(false);
    expect(maskContacts(line), line).toBe(line.startsWith("十年") ? "十年经验，█" : line.endsWith("。") ? "█。" : "█");
    for (const text of [`个人优势\n关注支付可靠性。\n${line}\n\n工作经历\n${role}`, `工作经历\n${role}\n- ${line}`]) {
      const { fields } = normalizeImport(text);
      expect(JSON.stringify(prepare(text, destination).approval?.input ?? ""), line).not.toContain(line);
      expect(JSON.stringify(checkSelection({ ...fields, revision: 0, receipts: [], findings: [] }, true).task), line).not.toContain(line);
    }
  }
  expect(maskContacts("30岁，联系人王某，已婚")).toBe("30岁，█");
  expect(maskContacts("王某 男 年龄30 现居 上海")).toBe("王某 男 █");
  // The value of a combined label can hold several people.
  expect(maskContacts("证明人及电话：王某，李某")).toBe("█");
  for (const work of ["对接微信支付与邮件通知，覆盖 30 万用户。", "优化地址解析服务，准确率提升 8%。", "微信 SDK", "微信小程序", "VxWorks 驱动开发",
    "微信小程序：支持扫码下单", "邮件系统：延迟降低 40%", "实现居家办公系统", "表现居团队前列", "接入钉钉与飞书",
    "微信支付", "公众号开发", "直接领导 12 人的平台团队", "支持字段（姓名、手机号）脱敏"]) {
    expect(safeLine("- " + work), work).toBe(true);
    expect(maskContacts(work), work).toBe(work);
  }
});

test("an employer named like a contact channel keeps its role and dates", () => {
  for (const [header, employer, title, dates] of [
    ["飞书 | 2019.03-2022.05\n高级工程师", "飞书", "高级工程师", "2019.03-2022.05"],
    ["飞书 2019 - 2022\n高级工程师", "飞书", "高级工程师", "2019 - 2022"],
    ["高级工程师 | 飞书 | 2019.03-2022.05", "飞书", "高级工程师", "2019.03-2022.05"],
    ["飞书 | Engineer | 2019 - 2022", "飞书", "Engineer", "2019 - 2022"],
    ["微信 | 高级工程师 | 2019年3月 - 至今", "微信", "高级工程师", "2019年3月 - 至今"],
    ["微信\n高级工程师\n2019年3月 - 至今", "微信", "高级工程师", "2019年3月 - 至今"],
    ["飞书\nEngineer\n2019 - 2022", "飞书", "Engineer", "2019 - 2022"],
    ["钉钉 | 薪酬经理 | 2019 - 2022", "钉钉", "薪酬经理", "2019 - 2022"]]) {
    const role = header + "\n- 主导网关重构。";
    expect(roles(normalizeImport("工作经历\n" + role).fields), header).toEqual([[employer, title, dates, 1]]);
    expect(prepare("工作经历\n" + role, destination).approval?.input.task.experience, header).toEqual([role]);
  }
});

test("a private Chinese label among the skills keeps its value local", () => {
  for (const [row, secret] of [["微信：abc123", "abc123"], ["证明人：王某", "王某"], ["紧急联系人：王某", "王某"],
    ["现居住地：上海浦东", "上海浦东"], ["姓名\n王某", "王某"], ["微信\nabc123", "abc123"], ["微信\nmingyuan", "mingyuan"], ["性别 男\n联系人 王某", "王某"]]) {
    const text = "技能\n语言：Java\n" + row + "\n\n工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。";
    const { fields } = normalizeImport(text);
    const { task, omitted } = checkSelection({ ...fields, revision: 0, receipts: [], findings: [] }, true);
    expect(task.items.find(item => item.section === "skills")?.fields, row).toEqual([{ fieldId: "skill-0", text: "Java" }]);
    expect(omitted, row).toBe(true);
    expect(JSON.stringify(task), row).not.toContain(secret);
    expect(JSON.stringify(prepare(text, destination).approval!.input), row).not.toContain(secret);
  }
});

test("a Chinese name is recognized in padded forms and found inside a sentence", () => {
  for (const line of ["姓 名：李明远", "姓名 李明远"]) {
    const { template } = normalizeImport(line + "\n电话（微信同号）：13800001111").fields;
    expect(template).toMatchObject({ name: "李明远", phone: "13800001111" });
    expect(sharingFilter(template)("本人李明远，十年经验。")).toBe(false);
    expect(sharingFilter(template)("十年经验。")).toBe(true);
  }
});

test("an undated Chinese job never joins the bullet above it", () => {
  for (const job of ["腾云科技有限公司 首席布道师", "腾云科技有限公司", "腾云科技有限公司\n首席布道师（2017年起）",
    "腾云动力 首席布道师", "首席布道师\n腾云动力", "腾云动力\n首席布道师",
    "腾云动力 · 首席布道师", "腾云动力 - 首席布道师", "腾云动力/首席布道师", "Google 腾云 首席布道师", "Google 首席腾云布道师",
    "腾云动力 Evangelist", "腾云动力 Staff Engineer", "腾云动力 首席布道师 2015年", "腾云动力 首席布道师 2015年3月起",
    "腾云动力 · 首席布道师 · 2015年", "2015年 腾云动力 布道师"]) {
    const text = "工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构\n" + job + "\n- 设计产品";
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), job).toEqual([["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 1]]);
    expect(fields.companies[0].roles[0].stories[0].contribution, job).toBe("主导网关重构");
    expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text))
      .toEqual(expect.arrayContaining(job.split("\n")));
    expect(JSON.stringify(prepare(text, destination).approval ?? "")).not.toContain("腾云");
  }
  // Ordinary wrapped prose stays in its bullet.
  for (const wrapped of ["搭建风控平台，服务\n20 家上市公司", "把日志管道迁移到\n消息队列 Kafka", "保障平台稳定，支撑\n2019 年双十一大促", "统一数据采集\nJava/Go 服务的埋点规范",
    "带领团队完成改造，团队包括\n3 名测试工程师", "主导平台重构，支持团队从\nJava/Go 工程师", "把日志管道迁移到\nKafka - Flink 架构",
    "把单体应用拆分为服务，技术选型由\nDubbo - gRPC 演进"])
    expect(roles(normalizeImport("工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- " + wrapped + "\n- 设计产品").fields), wrapped)
      .toEqual([["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 2]]);
});

test("a doubtful line below a Chinese bullet keeps the role above and invents none", () => {
  const role = "星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。\n- ";
  const kept = ["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 2];
  for (const [above, line] of [["统一各业务线的接口规范并培训", "Java 后端开发"], ["主导平台重构，支持团队", "Java/Go 工程师"],
    ["建设统一监控平台，覆盖支付", "交易 清算 三条业务线"], ["完成机房迁移，涉及北京", "上海 · 广州"],
    ["服务迁移上线，历时", "2019年3月 - 2020年2月"], ["编写规范", "技术经理"]]) {
    const text = "工作经历\n" + role + above + "\n" + line + "\n- 设计产品";
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), line).toEqual([kept]);
    expect(fields.companies[0].roles[0].stories.map(s => s.contribution), line).toEqual(["主导网关重构。", above]);
    expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text), line)
      .toEqual([line, "- 设计产品"]);
    expect(prepare(text, destination).approval?.input.task.experience, line).toEqual([role + above]);
    for (const gap of ["\n", "\n\n"]) {
      const next = normalizeImport(text + gap + "云帆物流有限公司\n技术经理\n2011年4月 - 2015年6月\n- 设计平台。\n\n教育背景\n示例大学").fields;
      expect(roles(next), line).toEqual([kept, ["云帆物流有限公司", "技术经理", "2011年4月 - 2015年6月", 1]]);
      expect(next.template.education, line).toBe("示例大学");
    }
  }
});

test("a wrapped Chinese bullet never becomes a job or a section", () => {
  const head = "工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n";
  for (const bullet of ["• 指导 6 名高级工程师，其中 3 人晋升为\n  技术负责人", "• 指导 6 名高级工程师，其中 3 人晋升为\n技术负责人",
    "• 与测试工程师和\n前端开发", "• 主持平台迁移项目\n  2019年3月 - 2020年2月", "• 建设内部培训平台，方向为\n  教育", "• 团队多次\n  获奖",
    "• 风控平台服务于\n中国工商银行", "• 风控平台服务\n  中国工商银行", "• 指导工程师，\n  其中 3 人晋升\n  技术负责人", "• 与顾问和\n字节跳动 首席布道师"]) {
    const text = head + bullet + "\n• 设计产品";
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), bullet).toEqual([["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 2]]);
    expect(fields.companies[0].roles[0].stories.map(s => s.contribution)).toEqual([bullet.slice(2), "设计产品"]);
    expect(matches.filter(row => row.label === "Unassigned"), bullet).toEqual([]);
    expect(prepare(text, destination).approval?.input.task.experience, bullet).toEqual([text.slice("工作经历\n".length)]);
  }
  for (const next of ["云帆物流有限公司 | 技术经理 | 2011年4月 - 2015年6月", "云帆物流有限公司\n技术经理\n2011年4月 - 2015年6月", "  云帆物流有限公司\n  技术经理 2011年4月 - 2015年6月"])
    for (const last of ["• 主导网关重构", "• 主导网关重构，"])
      expect(roles(normalizeImport(head + last + "\n" + next + "\n• 设计产品").fields), next).toEqual([
        ["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 1], ["云帆物流有限公司", "技术经理", "2011年4月 - 2015年6月", 1]]);
  const centered = normalizeImport(head + "• 主导网关重构\n" + " ".repeat(20) + "教育背景\n示例大学").fields;
  expect(centered.template.education).toBe("示例大学");
});

test("a dated job or a section below a Chinese bullet is never part of it", () => {
  const head = "工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n";
  const first = ["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 1];
  const job = "字节跳动 | 首席布道师 | 2015年3月 - 2019年2月";
  for (const above of ["- 编写规范，\n", "- 编写规范。\n  ", "- 编写规范\n  ", "- 编写规范和\n"]) {
    const text = head + above + job + "\n- 设计产品";
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), above).toEqual([first]);
    expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text.trim()), above)
      .toEqual([job, "- 设计产品"]);
  }
  for (const next of ["字节跳动 首席布道师 2015年3月 - 2019年2月", "2015年3月 - 2019年2月 字节跳动 首席布道师",
    "字节跳动\n  首席布道师\n  2015年3月 - 2019年2月", "首席布道师，字节跳动，2015年3月 - 2019年2月"]) {
    const text = head + "- 编写规范\n  " + next + "\n- 设计产品";
    const { fields, matches } = normalizeImport(text);
    expect(JSON.stringify(fields.companies), next).not.toContain("字节跳动");
    expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text).join("\n"), next).toContain("字节跳动");
    expect(JSON.stringify(prepare(text, destination).approval ?? ""), next).not.toContain("字节跳动");
  }
  for (const undated of ["字节跳动 首席布道师", "字节跳动 · 首席布道师", "字节跳动 首席布道师 2015年"])
    expect(JSON.stringify(normalizeImport(head + "- 编写规范。\n  " + undated + "\n- 设计产品").fields.companies), undated).not.toContain("字节跳动");
  for (const above of ["- 编写规范，\n", "- 编写规范。\n  ", "- 编写规范\n  "]) {
    const { fields } = normalizeImport(head + above + "教育背景\n示例大学");
    expect(roles(fields), above).toEqual([first]);
    expect(fields.template.education, above).toBe("示例大学");
  }
});

test("work history in a table keeps its section position and heading", () => {
  const { fields } = normalizeImport("EDUCATION\nState University\n\nWORK HISTORY\n| Company | Title | Period | Contribution |\n| --- | --- | --- | --- |\n| Acme | Engineer | 2019 - 2022 | Built tools. |\n\nPROJECTS\nTest helper");
  expect(roles(fields)).toEqual([["Acme", "Engineer", "2019 - 2022", 1]]);
  expect(versionText(version(fields)).split("\n").filter(line => /^(?:EDUCATION|WORK HISTORY|Experience|PROJECTS)$/.test(line)))
    .toEqual(["EDUCATION", "WORK HISTORY", "PROJECTS"]);
});

test("a repeated standard section keeps its source heading and its sharing rule", () => {
  const role = "星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。";
  const text = `李明远\n\n个人简介\n十年经验。\n\n工作经历\n${role}\n\n推荐人\n王某\n\n自我评价\n关注可靠性。`;
  const { fields } = normalizeImport(text);
  expect(fields.template.sections).toEqual([{ label: "推荐人", value: "王某" }, { label: "自我评价", value: "关注可靠性。" }]);
  expect(versionText(version(fields)).split("\n").filter(line => /^(?:个人简介|工作经历|推荐人|自我评价|Summary|References)$/.test(line)))
    .toEqual(["个人简介", "工作经历", "推荐人", "自我评价"]);
  const { task } = prepare(text, destination, fields.template).approval!.input;
  expect(task.sections).toEqual([]);
  expect(JSON.stringify(task)).not.toContain("王某");
  const check = checkSelection({ ...fields, revision: 0, receipts: [], findings: [] }, true);
  expect(JSON.stringify(check.task)).not.toContain("王某");
});

test("a Chinese document title opens the profile", () => {
  for (const title of ["简历", "个人简历", "求职简历", "# 个 人 简 历"]) {
    const { template, companies } = normalizeImport(title + "\n李明远\n电话：13800001111\n现居北京\n\n工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。").fields;
    expect(template).toMatchObject({ name: "李明远", phone: "13800001111", sections: [] });
    expect(companies).toHaveLength(1);
  }
});

test("numbered Word headings are not read as bullets", async () => {
  const { default: mammoth } = await import("mammoth");
  async function read(rows: [string, number?][]) {
    const buffer = await Packer.toBuffer(new Document({ sections: [{ children: rows.map(([text, level]) =>
      new Paragraph({ text, bullet: level === undefined ? undefined : { level } })) }] }));
    let text = "";
    await mammoth.convertToHtml({ buffer }, { transformDocument: (document: Parameters<typeof wordText>[0]) => { text = wordText(document); return document; } });
    return normalizeImport(text).fields;
  }
  const english = await read([["EXPERIENCE", 0], ["Acme | Engineer | 2019 - 2022"], ["Built tools.", 0], ["EDUCATION", 0], ["State University"]]);
  expect(roles(english)).toEqual([["Acme", "Engineer", "2019 - 2022", 1]]);
  expect(english.template.education).toBe("State University");
  const chinese = await read([["工作经历", 0], ["星河科技有限公司 | 高级工程师 | 2019年3月 - 至今"], ["主导网关重构", 0], ["教育背景", 0], ["示例大学"]]);
  expect(roles(chinese)).toEqual([["星河科技有限公司", "高级工程师", "2019年3月 - 至今", 1]]);
  expect(chinese.template.education).toBe("示例大学");
  const nested = await read([["EXPERIENCE"], ["Acme | Engineer | 2019 - 2022", 0], ["Built tools.", 1], ["Oak | Developer", 0], ["Reviewed code.", 1]]);
  expect(roles(nested)).toEqual([["Acme", "Engineer", "2019 - 2022", 1], ["Oak", "Developer", "", 1]]);
});

test("resumes saved without an order keep the standard one and can still change", () => {
  const { fields } = normalizeImport(careers.en.text);
  const layout = fields.template.layout!;
  delete fields.template.layout;
  expect(versionText(version(fields)).split("\n").filter(line => /^(?:Profile|Summary|Skills|Experience|Education|[A-Z]{6,})$/.test(line)))
    .toEqual(["Profile", "Summary", "Experience", "Education", "CERTIFICATIONS", "PROJECTS", "LANGUAGES"]);
  // Repeated parts and entries beyond the saved sections are ignored.
  expect(placements({ layout: [...layout, ...layout], sections: [{ label: "A", value: "" }] }).map(row => row.part))
    .toEqual(["summary", "skills", "sections", "experience", "education"]);
  const template = { ...fields.template, layout: structuredClone(layout) };
  removeSection(template, 0);
  expect(placements(template).map(({ part, index }) => part === "sections" ? template.sections[index].label : part))
    .toEqual(["summary", "skills", "experience", "PROJECTS", "education", "LANGUAGES"]);
  expect(hasResumeContent({ companies: [], template: { ...emptyTemplate(), layout } })).toBe(false);
});

test("a backup keeps the section order", () => {
  const { template, companies } = normalizeImport(careers.zh.text).fields;
  const row = JSON.parse(JSON.stringify({ resumeId: "synthetic", template, companies, revision: 0, versions: [] }));
  expect(savedDraft.parse(row)).toEqual(row);
  delete row.template.layout;
  expect(savedDraft.parse(row)).toEqual(row);
});

test("exports join only untouched line breaks from the source page", () => {
  expect(storyText({ wording: "把周期缩短\n到 2 天", excerpt: "• 把周期缩短\n到 2 天" })).toBe("把周期缩短到 2 天");
  expect(storyText({ wording: "Cut cycles\n  to 2 days", excerpt: "- Cut cycles\n  to 2 days" })).toBe("Cut cycles to 2 days");
  expect(storyText({ wording: "Brought AI-\nassisted testing", excerpt: "- Brought AI-\nassisted testing" })).toBe("Brought AI-assisted testing");
  expect(storyText({ wording: "Ran it 2019 -\n2020", excerpt: "- Ran it 2019 -\n2020" })).toBe("Ran it 2019 - 2020");
  expect(storyText({ wording: "Cut cycles\nin half", excerpt: "- Cut cycles\n  to 2 days" })).toBe("Cut cycles\nin half");
});

test("every role description is kept and exported", () => {
  const { fields } = normalizeImport("工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n公司简介：支付平台。\n岗位描述：负责网关团队的架构与交付。\n- 主导网关重构。");
  expect(fields.companies[0].roles[0].summary).toBe("支付平台。\n负责网关团队的架构与交付。");
  const text = versionText(version(fields));
  expect(text).toContain("支付平台。");
  expect(text).toContain("负责网关团队的架构与交付。");
});

test("dates in brackets leave no trace in the company or title", () => {
  const company = "星河科技有限公司", job = "高级工程师", now = "2019年3月 - 至今", past = "2019.03-2022.06";
  for (const [header, ...expected] of [
    [`${company}（${past}） ${job}`, company, job, past], [`${company}(${past})${job}`, company, job, past],
    [`${company}（${now}）\n${job}`, company, job, now], [`【${now}】${company} ${job}`, company, job, now],
    [`[${past}] ${company} ${job}`, company, job, past], [`${company} | ${job}（${now}）`, company, job, now],
    [`${company} ${job}（${now}）`, company, job, now], [`${company}\n${job}（${now}）`, company, job, now],
    [`${company}\n${job}\n（${now}）`, company, job, now],
    ["Acme (2019 - 2022) Engineer", "Acme", "Engineer", "2019 - 2022"], ["Acme (2019 - 2022)\nEngineer", "Acme", "Engineer", "2019 - 2022"],
    ["Acme\nEngineer (2019 - 2022)", "Acme", "Engineer", "2019 - 2022"],
  ]) {
    const text = (/[A-Z]/.test(header) ? "EXPERIENCE\n" : "工作经历\n") + header + "\n- 主导网关重构。";
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), header).toEqual([[...expected, 1]]);
    expect(matches.filter(row => row.label === "Unassigned"), header).toEqual([]);
  }
});

test("work kept from sharing still places its section and heading", () => {
  for (const [text, order] of [
    ["EDUCATION\nState University\n\nWORK HISTORY\nAcme | Engineer | 2019 - 2022\n- Built email delivery for 3 teams\n- Improved contact page speed\n\nPROJECTS\nHelper", ["EDUCATION", "WORK HISTORY", "PROJECTS"]],
    ["教育背景\n示例大学\n\n工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 地址解析服务，准确率提升 8%。\n\n项目经历\n测试工具", ["教育背景", "工作经历", "项目经历"]],
    ["WORK HISTORY\nAcme | Engineer | 2019 - 2022\n- Built email delivery for 3 teams\n\nEDUCATION\nState University\n\nEMPLOYMENT\nOak | Developer | 2015 - 2019\n- Built tools.", ["WORK HISTORY", "EDUCATION"]],
  ] as const) {
    const { fields } = normalizeImport(text);
    expect(fields.companies.length).toBeGreaterThan(0);
    expect(versionText(version(fields)).split("\n").filter(line => /^(?:EDUCATION|WORK HISTORY|EMPLOYMENT|Experience|PROJECTS|教育背景|工作经历|项目经历)$/.test(line))).toEqual(order);
  }
  expect(prepare("WORK HISTORY\nAcme | Engineer | 2019 - 2022\n- Built email delivery for 3 teams", destination).approval?.input.task.experience ?? []).toEqual([]);
});

test("a wrapped English bullet never becomes a leadership role", () => {
  const head = "EXPERIENCE\nAcme | Engineer | 2019 - 2022\n";
  for (const wrapped of ["Worked closely with our\nHead of Product", "Reported weekly status to legal, finance\nDirector of Engineering"]) {
    const text = head + "- " + wrapped + "\n- Built tools.";
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), wrapped).toEqual([["Acme", "Engineer", "2019 - 2022", 2]]);
    expect(fields.companies[0].roles[0].stories.map(s => s.contribution)).toEqual([wrapped, "Built tools."]);
    expect(matches.filter(row => row.label === "Unassigned")).toEqual([]);
    expect(prepare(text, destination).approval?.input.task.experience).toEqual([text.slice("EXPERIENCE\n".length)]);
  }
  for (const [next, employer, title, dates] of [
    ["Director of Billing Engineering | May 2007 - March 2011", "Acme", "Director of Billing Engineering", "May 2007 - March 2011"],
    ["Head of Product\nMay 2007 - March 2011", "Acme", "Head of Product", "May 2007 - March 2011"],
    ["Pine | Head of Product", "Pine", "Head of Product", ""],
  ])
    expect(roles(normalizeImport(head + "- Built the tools\n" + next + "\n- Led the team.").fields), next)
      .toEqual([["Acme", "Engineer", "2019 - 2022", 1], [employer, title, dates, 1]]);
  // A bullet withheld from the scan must not turn its tail into a role.
  expect(JSON.stringify(prepare(head + "- Built email reports for our\nHead of Product\n- Built tools.", destination).approval ?? "")).not.toContain("Head of Product");
});

test("dates above the company or between company and title stay with the role", () => {
  for (const [heading, [a, x, p, da], [b, y, q, db], [z, dc]] of [
    ["工作经历", ["星河科技有限公司", "高级工程师", "- 主导重构", "2019年3月 - 2022年6月"], ["云帆物流有限公司", "技术经理", "- 设计平台", "2015年1月 - 2019年2月"], ["软件工程师", "2012年1月 - 2014年12月"]],
    ["EXPERIENCE", ["Acme", "Engineer", "- Built tools", "2019 - 2022"], ["Pine Labs", "Engineering Manager", "- Led teams", "2015 - 2019"], ["Developer", "2012 - 2015"]],
  ]) {
    const two = [[a, x, da, 1], [b, y, db, 1]];
    for (const [rows, expected] of [
      [[a, da, x, p, b, db, y, q], two],
      [[da, a, x, p, db, b, y, q], two],
      [[a, da, x, p, "", b, db, y, q], two],
      [[da, a, x, p, "", db, b, y, q], two],
      [[a, x, da, p, b, y, db, q], two],
      [[x, a, da, p, y, b, db, q], two],
      [[a, x, da, p, z, dc, q], [[a, x, da, 1], [a, z, dc, 1]]],
      [[a, da, x, p, z, dc, q], [[a, x, da, 1], [a, z, dc, 1]]],
      [[da, a, x, p, dc, z, q], [[a, x, da, 1], [a, z, dc, 1]]],
      // The role above has no dates, so these may be its own.
      [[a, x, p, da, b, y, q], [[a, x, "", 1], [b, y, "", 1]]],
      [[a, x, p, "", da, b, y, q], [[a, x, "", 1], [b, y, "", 1]]],
      [[a, x, da, b, y, q], [[b, y, "", 1]]],
    ] as [string[], unknown[][]][]) {
      const text = [heading, ...rows].join("\n");
      const { fields, matches } = normalizeImport(text);
      expect(roles(fields), text).toEqual(expected);
      if (expected.every(row => row[2])) {
        expect(matches.filter(row => row.label === "Unassigned"), text).toEqual([]);
        expect(prepare(text, destination).approval?.input.task.experience, text).toHaveLength(2);
      } else expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text).join("\n"), text).toContain(da);
    }
  }
});

test("a wrapped tool list or role description keeps its role", () => {
  const zh = "工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n", en = "EXPERIENCE\nAcme | Engineer | 2019 - 2022\n";
  for (const [text, expected, count] of [
    [zh + "- 主导网关重构。\n技术栈：Java、Kafka\nRedis、MySQL\n- 编写规范。", { skills: ["Java", "Kafka", "Redis", "MySQL"] }, 2],
    [zh + "公司简介：面向商户的支付平台，服务全国\n多个城市的商户。\n- 主导网关重构。", { summary: "面向商户的支付平台，服务全国多个城市的商户。" }, 1],
    [en + "Tools: Go, Java,\nRust, Kafka\n- Built tools.", { skills: ["Go", "Java", "Rust", "Kafka"] }, 1],
    [en + "- Built tools.\nTools: Go, Java,\nRust, Kafka", { skills: ["Go", "Java", "Rust", "Kafka"] }, 1],
  ] as const) {
    const { fields, matches } = normalizeImport(text);
    expect(fields.companies, text).toHaveLength(1);
    expect(fields.companies[0].roles, text).toMatchObject([expected]);
    expect(fields.companies[0].roles[0].stories, text).toHaveLength(count);
    expect(matches.filter(row => row.label === "Unassigned"), text).toEqual([]);
    expect(prepare(text, destination).approval?.input.task.experience, text).toEqual([text.slice(text.indexOf("\n") + 1)]);
  }
  // Another job or section is never part of the list above it.
  for (const [text, next] of [
    [zh + "- 主导网关重构。\n技术栈：Java、Kafka\n", "腾云动力 首席布道师"], [zh + "- 主导网关重构。\n技术栈：Java、Kafka\n", "腾云动力\n首席布道师"],
    [en + "- Built tools.\nTools: Go, Java\n", "Pine | Wrangler of Bits | 2015 - 2019"], [en + "- Built tools.\nTools: Go, Java\n", "Pine\nWrangler of Bits"],
  ]) {
    const source = text + next + "\n- 设计产品";
    const { fields, matches } = normalizeImport(source);
    expect(JSON.stringify(fields.companies.flatMap(c => c.roles.map(r => r.skills))), next).not.toMatch(/腾云|Pine/);
    expect(reviewDocument({ text: source, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text).join("\n"), next).toContain(next);
  }
  const { fields } = normalizeImport(zh + "- 主导网关重构。\n技术栈：Java、Kafka\n教育背景\n示例大学");
  expect(roles(fields)).toHaveLength(1);
  expect(fields.template.education).toBe("示例大学");
});

test("work lines and other jobs never join a tool list or role description", () => {
  const zh = "工作经历\n星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n", en = "EXPERIENCE\nAcme | Engineer | 2019 - 2022\n";
  for (const [head, detail, lines, after] of [
    [en, "Tools: Go, Java", "Reduced latency by 40%.", "- Built tools."],
    [en, "- Built tools.\nTools: Go, Java", "Reduced latency by 40%.", ""],
    [en, "- Built tools.\nTools: Go, Java,", "Latency fell 40%, errors fell 10%", ""],
    [en, "Role summary: Owned the gateway", "Reduced latency by 40%.", "- Built tools."],
    [en, "Role summary: Owned the gateway", "Latency fell by 40%.", "- Built tools."],
    [en, "- Built tools.\nTools: Go, Java", "Pine, Principal Engineer", "- Led teams."],
    [zh, "技术栈：Java、Kafka", "主导网关重构\n负责发布平台", "- 设计产品"],
    [zh, "技术栈：Java、Kafka", "主导网关重构，延迟下降 40%。", "- 设计产品"],
    [zh, "技术栈：Java、Kafka", "字节跳动，首席布道师", "- 其他工作"],
    [zh, "- 设计产品\n技术栈：Java、Kafka、", "字节跳动，首席布道师", "- 其他工作"],
    [zh, "- 设计产品\n技术栈：Java、Kafka", "主导网关重构\n负责发布平台", ""],
    [zh, "- 设计产品\n技术栈：Java、Kafka\nRedis、MySQL", "统一发布平台", "- 其他工作"],
    [zh, "公司简介：支付平台", "主导网关重构，延迟下降 40%。", "- 设计产品"],
    [zh, "公司简介：支付平台", "延迟下降 40%。", "- 设计产品"],
    [zh, "公司简介：支付平台", "字节跳动，首席布道师", "- 其他工作"],
    [zh, "公司简介：支付平台", "腾云动力\n首席布道师", "- 其他工作"],
  ]) {
    const text = [head + detail, lines, after].filter(Boolean).join("\n");
    const { fields, matches } = normalizeImport(text);
    const saved = JSON.stringify(fields.companies.flatMap(c => c.roles.map(({ skills, summary, stories }) => [skills, summary, stories])));
    for (const line of lines.split("\n")) for (const field of line.split(/[，,]/)) expect(saved, text).not.toContain(field.trim());
    const review = reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text);
    expect(review, text).toEqual(expect.arrayContaining(lines.split("\n")));
    if (after === "- 其他工作") expect(saved, text).not.toContain("其他工作");
  }
});

test("a team line between company and title is the team, never the employer", () => {
  for (const [heading, company, team, title, dates, duty] of [
    ["工作经历", "星河科技有限公司", "支付平台部", "高级工程师", "2019年3月 - 至今", "- 主导重构。"],
    ["EXPERIENCE", "Acme", "Payments Team", "Engineer", "2019 - 2022", "- Built tools."],
  ]) {
    for (const rows of [[company, team, title, dates], [dates, company, team, title], [company, dates, team, title], [company, team, dates, title]]) {
      const text = [heading, ...rows, duty].join("\n");
      const { fields, matches } = normalizeImport(text);
      expect(fields.companies, text).toMatchObject([{ employer: company, roles: [{ title, team, dates, stories: [{}] }] }]);
      expect(matches.filter(row => row.label === "Unassigned"), text).toEqual([]);
      expect(prepare(text, destination).approval?.input.task.experience, text).toEqual([[...rows, duty].join("\n")]);
    }
    const tenure = normalizeImport([heading, company, "2015 - 2023", team, title, dates, duty].join("\n")).fields;
    expect(tenure.companies.map(c => c.employer)).toEqual([""]);
  }
});

test("a place in the same brackets as the dates becomes the location", () => {
  for (const [header, employer, title, location, dates] of [
    ["Acme (Remote, 2019 - 2022)\nEngineer", "Acme", "Engineer", "Remote", "2019 - 2022"],
    ["Acme (2019 - 2022, Remote)\nEngineer", "Acme", "Engineer", "Remote", "2019 - 2022"],
    ["Acme\nEngineer (Remote, 2019 - 2022)", "Acme", "Engineer", "Remote", "2019 - 2022"],
    ["Acme\nEngineer (Contract, 2019 - 2022)", "Acme", "Engineer (Contract)", "", "2019 - 2022"],
    ["星河科技有限公司（上海，2019.03-至今）\n高级工程师", "星河科技有限公司", "高级工程师", "上海", "2019.03-至今"],
    ["星河科技有限公司 高级工程师（2019.03-至今，上海）", "星河科技有限公司", "高级工程师", "上海", "2019.03-至今"],
    ["星河科技有限公司\n高级工程师\n（上海，2019.03-至今）", "星河科技有限公司", "高级工程师", "上海", "2019.03-至今"],
  ]) {
    const { fields, matches } = normalizeImport((/^[A-Z]/.test(header) ? "EXPERIENCE\n" : "工作经历\n") + header + "\n- 主导重构。");
    expect(fields.companies, header).toMatchObject([{ employer, roles: [{ title, location, dates }] }]);
    expect(matches.filter(row => row.label === "Unassigned"), header).toEqual([]);
  }
});

test("dates above a title do not hide the company and place below it", () => {
  for (const [heading, dates, title, company, place, duty] of [
    ["EXPERIENCE", "2019 - 2022", "Engineer", "Acme", "Portland, OR", "- Built tools."],
    ["工作经历", "2019年3月 - 至今", "高级工程师", "星河科技有限公司", "上海", "- 主导重构。"],
  ]) {
    const text = [heading, dates, title, company, place, duty].join("\n");
    const { fields, matches } = normalizeImport(text);
    expect(fields.companies).toMatchObject([{ employer: company, roles: [{ title, location: place, stories: [{}] }] }]);
    expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text)).toEqual([dates]);
    for (const [first, kept] of [["Pine | Developer | 2022 - 2024", ["Pine", "Developer", "2022 - 2024", 1]], ["云帆物流有限公司 | 技术经理 | 2022年3月 - 2024年2月", ["云帆物流有限公司", "技术经理", "2022年3月 - 2024年2月", 1]]] as const) {
      const both = [heading, first, duty, dates, title, company, place, duty].join("\n");
      const next = normalizeImport(both);
      expect(roles(next.fields), both).toEqual([kept, [company, title, "", 1]]);
      expect(reviewDocument({ text: both, matches: next.matches }, next.fields).rows.filter(row => row.label === "Unassigned").map(row => row.text)).toEqual([dates]);
      const checks = sourceChecks({ text: both });
      for (const { employer, roles } of next.fields.companies) for (const role of roles)
        expect(checks.supports(role.stories[0], { employer, ...role }), both).toBe(true);
    }
  }
});

test("a private Chinese label in brackets or after any symbol stays local", () => {
  const role = "星河科技有限公司 | 高级工程师 | 2019年3月 - 至今\n- 主导网关重构。";
  for (const [line, secret] of [
    ["【姓名】王某", "王某"], ["【联系人】王某", "王某"], ["【微信】abc123", "abc123"], ["【地址】上海市浦东新区示例路", "示例路"], ["【籍贯】湖南", "湖南"],
    ["【电话】8765 4321", "4321"], ["[微信] abc123", "abc123"], ["[联系人] 王某", "王某"], ["「微信」abc123", "abc123"], ["（联系人）王某", "王某"], ["【姓名】：王某", "王某"],
    ["★ 联系人 王某", "王某"], ["➢ 联系人 王某", "王某"], ["① 联系人 王某", "王某"], ["◆ 联系人 王某", "王某"], ["✔ 【联系人】 王某", "王某"],
    ["（1）联系人 王某", "王某"], ["一、联系人 王某", "王某"], ["“微信” mingyuan", "mingyuan"], ["（微信 abc123）", "abc123"], ["【微信 abc123】", "abc123"],
    ["【电话】（微信同号）8765 4321", "4321"], ["【WeChat】abc123", "abc123"], ["十年经验 【微信】abc123", "abc123"], ["十年经验 【籍贯】湖南", "湖南"], ["十年经验 【年龄】 47岁", "47岁"],
  ]) {
    expect(safeLine(line), line).toBe(false);
    expect(safeLine("- " + line), line).toBe(false);
    expect(maskContacts(line), line).not.toContain(secret);
    for (const text of [`个人优势\n关注支付可靠性。\n${line}\n\n工作经历\n${role}`, `工作经历\n${role}\n- ${line}`, `技能\n语言：Java\n${line}\n\n工作经历\n${role}`]) {
      const { fields } = normalizeImport(text);
      expect(JSON.stringify(prepare(text, destination, fields.template).approval?.input ?? ""), text).not.toContain(secret);
      expect(JSON.stringify(checkSelection({ ...fields, revision: 0, receipts: [], findings: [] }, true).task), text).not.toContain(secret);
    }
  }
  for (const row of ["【姓名】\n王某", "【微信】\nmingyuan"]) {
    const text = "技能\n语言：Java\n" + row + "\n\n工作经历\n" + role;
    const { fields } = normalizeImport(text);
    expect(JSON.stringify(checkSelection({ ...fields, revision: 0, receipts: [], findings: [] }, true).task), row).not.toMatch(/王某|mingyuan/);
    expect(JSON.stringify(prepare(text, destination, fields.template).approval!.input), row).not.toMatch(/王某|mingyuan/);
  }
  for (const work of ["支持字段（姓名、手机号）脱敏", "微信 SDK", "【微信】小程序开发", "微信小程序", "对接微信支付与邮件通知，覆盖 30 万用户。", "★ 接入钉钉与飞书", "飞书 | 2019.03-2022.05", "飞书（2019.03-2022.05）", "[飞书]2019.03-2022.05"]) {
    expect(safeLine(work), work).toBe(true);
    expect(maskContacts(work), work).toBe(work);
  }
});

test("dates above a title never cost the undated role above them", () => {
  const first = "Acme\nEngineer\n- Built tools.\n2015 - 2019\nDeveloper\nPine\nPortland, OR\n- Led releases.";
  const repeated = ["2019 - 2022\nEngineer\nAcme\nPortland, OR\n- Built tools.", "2015 - 2019\nDeveloper\nPine\nSalem, OR\n- Led releases.", "2012 - 2015\nAnalyst\nOak\nBend, OR\n- Wrote reports."].join("\n");
  const chinese = ["2019年3月 - 至今\n高级工程师\n星河科技有限公司\n上海\n- 主导重构。", "2015年3月 - 2019年2月\n技术经理\n云帆物流有限公司\n北京\n- 设计平台。"].join("\n");
  for (const [text, expected, dates] of [
    ["EXPERIENCE\n" + first, [["Acme", "Engineer", "", 1], ["Pine", "Developer", "", 1]], ["2015 - 2019"]],
    ["EXPERIENCE\n" + repeated, [["Acme", "Engineer", "", 1], ["Pine", "Developer", "", 1], ["Oak", "Analyst", "", 1]], ["2019 - 2022", "2015 - 2019", "2012 - 2015"]],
    ["工作经历\n" + chinese, [["星河科技有限公司", "高级工程师", "", 1], ["云帆物流有限公司", "技术经理", "", 1]], ["2019年3月 - 至今", "2015年3月 - 2019年2月"]],
  ] as const) {
    const { fields, matches } = normalizeImport(text);
    expect(roles(fields), text).toEqual(expected);
    expect(reviewDocument({ text, matches }, fields).rows.filter(row => row.label === "Unassigned").map(row => row.text), text).toEqual(dates);
    expect(prepare(text, destination).approval?.input.task.experience, text).toHaveLength(expected.length);
    const checks = sourceChecks({ text });
    for (const { employer, roles } of fields.companies) for (const role of roles)
      expect(checks.supports(role.stories[0], { employer, ...role }), text).toBe(true);
  }
});

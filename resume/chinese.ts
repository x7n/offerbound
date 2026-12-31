// Chinese resume vocabulary. Every rule here needs Han text, so English
// recognition and its sharing checks keep their own patterns.
const han = String.raw`\p{Script=Han}`;
export const present = /\p{Script=Han}/u;

export const ongoing = ["至今", "今", "现在", "目前"];

const headings: [RegExp, string | undefined][] = [
  [/^(?:工作|职业|任职|从业|主要工作|实习|工作与实习|工作及项目)(?:经历|经验|履历|背景)$/, "experience"],
  [/^(?:(?:个人|职业|工作|自我)(?:简介|摘要|概述|总结|评价|优势|概况)|个人亮点|核心优势|简介|摘要)$/, "Summary"],
  [/^(?:(?:专业|技术|核心|职业|个人|主要|掌握|IT)?技能(?:清单|特长|专长|标签|与工具)?|技术栈|技能与工具|专业能力|核心能力|技术能力)$/i, "Skills"],
  [/^(?:教育|学习|学历|教育与培训)(?:背景|经历|信息|程度)?$/, "Education"],
  // A document title such as 个人简历 opens the contact area.
  [/^(?:(?:个人|基本|联系)(?:信息|资料|方式)|(?:个人|求职)?简历)$/, "contact"],
  [/^(?:推荐人|证明人)(?:信息)?$/, "References"],
];
// Supporting sections keep the candidate's own label and share one kind with
// their English equivalent.
const supporting: [RegExp, string][] = [
  [/^(?:项目|重点项目|主要项目|代表项目|个人项目|开源项目|开源)(?:经历|经验|背景|贡献)?$/, "projects"],
  [/^(?:专业|职业|资格|技能)?(?:资格)?(?:证书|认证|资质)(?:与认证|及认证|与资质)?$/, "certifications"],
  [/^(?:(?:获奖|荣誉|所获)(?:情况|经历|奖项|荣誉)?|荣誉(?:与|及)?奖项|奖项(?:与|及)?荣誉|奖项)$/, "awards"],
  [/^(?:语言|外语)(?:能力|水平|技能)?$/, "languages"],
  [/^(?:发表论文|论文(?:与|及)?专利|专利(?:与|及)?论文|论文|专利|出版物|著作)$/, "publications"],
  [/^(?:志愿(?:者)?(?:经历|服务|活动)|公益(?:经历|活动))$/, "volunteering"],
];
const otherHeading = /^(?:求职意向|期望职位|培训经历|社会活动|校园经历|兴趣爱好|个人爱好|其他(?:信息)?|附加信息)$/;

const padding = new RegExp(String.raw`(?<=${han})\s+(?=${han})`, "gu");
function joined(value: string) {
  return value.replace(padding, "");
}
function headingText(line: string) {
  return joined(line
    .replace(/^[【〖[《]\s*(.+?)\s*[】〗\]》]$/u, "$1")
    .replace(/^(?:[一二三四五六七八九十]{1,2}|\d{1,2})\s*[、.．]\s*/u, "")
    .replace(/[:：]\s*$/, "")
    .trim());
}

export function heading(line: string) {
  const value = headingText(line);
  if (value.length > 14) return;
  const known = headings.find(([pattern]) => pattern.test(value));
  if (known) return known[1];
  if (otherHeading.test(value) || supporting.some(([pattern]) => pattern.test(value))) return value;
}

export function sectionKind(label: string) {
  return supporting.find(([pattern]) => pattern.test(headingText(label)))?.[1];
}

export const profileKeys: [string, "name" | "email" | "phone" | "location" | "authorization"][] = [
  ["姓名", "name"], ["真实姓名", "name"],
  ["邮箱", "email"], ["电子邮箱", "email"], ["电子邮件", "email"], ["邮件", "email"], ["联系邮箱", "email"], ["个人邮箱", "email"],
  ["电话", "phone"], ["手机", "phone"], ["手机号", "phone"], ["手机号码", "phone"], ["联系电话", "phone"], ["移动电话", "phone"], ["电话号码", "phone"],
  ["现居地", "location"], ["现居", "location"], ["所在地", "location"], ["所在城市", "location"], ["居住地", "location"],
  ["现居住地", "location"], ["现居城市", "location"], ["居住城市", "location"],
  ["工作许可", "authorization"], ["签证状态", "authorization"],
];

// Labels are often padded to align: 姓 名. Allow a gap between characters.
function padded(source: string) {
  return source.replace(new RegExp(String.raw`(?<=${han}|\)[?*]?)(?=${han}|\((?!\?:\[))`, "gu"), String.raw`[^\S\n]*`);
}
const qualifier = String.raw`(?:\s*[(（][^\n)）]{1,40}[)）])?`;
export function labelKey(label: string) {
  return joined(label.replace(/\s*[(（][^)）]*[)）]$/, ""));
}
export const spacedProfile = new RegExp(`^(${padded(`(?:${profileKeys.map(([key]) => key).join("|")})`)})\\s+(\\S.*)$`, "u");

const cities = "北京|上海|天津|重庆|香港|澳门|台北|广州|深圳|杭州|南京|苏州|无锡|宁波|温州|成都|武汉|西安|长沙|郑州|合肥|济南|青岛|大连|沈阳|哈尔滨|长春|厦门|福州|泉州|南昌|昆明|贵阳|南宁|海口|珠海|佛山|东莞|石家庄|太原|兰州|乌鲁木齐|呼和浩特";
// Contact and identity labels never travel, wherever the line appears.
const owner = "(?:请|添加|加|我的|我|本人|个人|私人|真实|候选人|推荐人|证明人|联系人|父亲|母亲|父母|配偶|家属|紧急|联系|家庭|办公|工作|公司|单位|移动|固定|备用|常用|现|当前|目前|期望)*";
const channel = "(?:(?:电子|電子)?(?:邮箱|邮件|信箱|郵箱|郵件|電郵)|电话|電話|手机|手機|座机|座機|固话|传真|傳真|(?:联系|联络|聯繫|聯絡)方式|微信|QQ)";
const identity = "(?:姓名|名字|(?:英文|中文|曾用|常用)名|性别|性別|年龄|年齡|民族|国籍|國籍|籍贯|籍貫|生日|出生(?:日期|年月日|年月|地)?|身份证|身份證|护照|護照|证件|證件|(?:户口|户籍|戶口|戶籍)(?:所在地|地)?|驾照|駕照|驾驶证|駕駛證|婚姻|婚育|婚否|政治面貌|宗教信仰|健康状况|健康狀況|身高|体重|體重|血型|工作许可|工作許可|签证|簽證|联系人|联络人|聯繫人|聯絡人|证明人|證明人|推荐人|推薦人|介绍人|配偶|直属上级|离职原因|離職原因|薪资|薪資|薪酬|薪水|工资|年薪|月薪|(?:办公|通讯|通信|邮寄|居住)?(?:住址|地址)|居?住地|居地|现居|現居|居住城市|所在地|所在城市|父亲|母亲|父母|家属|子女|上级|(?:直属|直接|前|原)(?:主管|领导|经理)|(?:个人|基本)(?:信息|资料))";
const suffix = String.raw`(?:[^\S\n]*(?:ID|同号|同號|号码|號碼|号|號|账号|帐号|账户|賬號|帳號|地址|群号|群|名称|名|信息|资料|状况|狀況|状态|類型|类型|要求|期望|城市))?`;
// The product names among these can also be an employer or a team.
const accounts = String.raw`(?:${channel}|钉钉|釘釘|飞书|飛書|微博|领英|博客|个人主页|个人网站|邮编|邮政编码|联系我?|聯繫我?|(?<![a-z\d])(?:VX|WX|V信)(?![a-z]))`;
const known = padded(owner + `(?:${channel}|${identity})` + suffix);
const account = padded(owner + accounts + suffix);
// Any short label that ends in one of these words is private, whatever comes
// before it.
const label = String.raw`(?:${han}[^\S\n]*){0,20}` + padded(`(?:${accounts}|${identity})` + suffix) + String.raw`(?:[^\S\n]*\d{1,2})?`;
const fieldStart = String.raw`(?=\S)(?<=(?:^|[\n|｜·•▪●◦;；。！？\t]|[^\S\n]{2})\s*(?:[-+*–]\s+|\d{1,2}[.)、．]\s*)?[*_~\x60]*)`;
const fieldEnd = String.raw`(?=[^\S\n]*(?:$|[\n|｜·•▪●◦;；，。]))`;
const marks = String.raw`${qualifier}[*_~\x60]*`;
const link = String.raw`\s*(?:(?:是|为|爲)\s*)?(?:\p{Pd}\s*)?`;
const weChat = String.raw`\b(?:WeChat|Weixin)(?:(?:\s*(?:ID|号))?${marks}\s*[:：]|\s*(?:ID|号)\s*(?=[!-~]{5,}${fieldEnd})|\s+(?=[!-~]*\d)(?=[!-~]*[a-z])(?=[!-~]{5,}${fieldEnd}))`;
// Some details need no separator: 现居上海, 年龄30, 地址上海市浦东新区, 姓名王某.
const statement = [
  String.raw`(?:(?<!${han})(?:本人|我|目前|当前|候选人)*(?:现住|家住|居住[于在]?|籍贯|籍貫)|(?<![表实出体发呈])[现現]居住?|出生[于於])(?=[^\S\n]*[${han}\d])(?![民家证权区房宅院户])`,
  String.raw`(?<!${han})(?:性别|性別)(?=[男女])`,
  String.raw`(?<!${han})${account}${marks}${link}(?=\d{5}|(?=[!-~]*\d)[!-~]{5,}${fieldEnd})`,
  String.raw`(?<!${han})` + padded(owner + "(?:生日|出生(?:日期|年月日|年月)?|年龄|年齡|身高|体重|體重|薪资|薪資|薪酬|薪水|工资|年薪|月薪|身份证|身份證|护照|護照|证件|證件)" + suffix) + String.raw`(?:是|为|爲)?(?=\d)`,
  String.raw`(?<!${han})` + padded(owner + "(?:(?:办公|通讯|通信|邮寄|居住)?(?:住址|地址)|所在地|所在城市|居住城市|户口|户籍|戶口|戶籍)" + suffix) + String.raw`(?:是|为|爲)?(?=[^\n，。；：:]{0,12}(?:${cities}|[省市区縣县路街镇乡村弄]|\d\s*号))`,
  fieldStart + padded(owner + "(?:姓名|民族|国籍|國籍|政治面貌|婚姻状况|婚育状况|健康状况|宗教信仰|血型|驾照|驾驶证|联系人|联络人|证明人|推荐人|介绍人|配偶|直属上级)") + String.raw`(?!大学|学院)(?=(?:[${han}·]{1,7}|[!-~][ -~]{0,20})${fieldEnd})`,
].join("|");
// A colon marks a label anywhere. Without one the label has to open a line or
// field, and a contact channel also needs an account or number after it, so
// product work such as 微信 SDK stays shareable.
export const privateLabel = new RegExp(
  String.raw`(?=\S)(?:(?:(?<!${han})${label}${marks}\s*[:：=＝]|${weChat})\s*[*_~\x60]*|${statement}` +
  String.raw`|${fieldStart}(?:${known}${marks}\s*(?:[|｜]\s*|$)|${padded(owner + identity + suffix)}${marks}\s+(?=\S)` +
  String.raw`|${account}${marks}(?:\s*[|｜])?${link}(?=(?:[!-~]{5,}|\d[\d ()+-]{4,})${fieldEnd})))`, "iu");
export const channelLabel = new RegExp(padded(channel), "iu");

export const metadataKeys = new Map([
  ["职位", "title"], ["职务", "title"], ["岗位", "title"], ["担任职位", "title"],
  ["部门", "team"], ["所在部门", "team"], ["团队", "team"],
  ["地点", "location"], ["工作地点", "location"],
  ["时间", "dates"], ["任职时间", "dates"], ["在职时间", "dates"], ["工作时间", "dates"],
]);
export const metadataLabels = [...metadataKeys.keys()];

const titleEnd = String.raw`(?:工程师|程序员|架构师|设计师|分析师|科学家|研究员|咨询师|培训师|管理师|讲师|教师|会计师?|律师|编辑|技术员|管理员|经理|总监|主管|主任|负责人|带头人|专家|顾问|专员|助理|实习生|管培生|组长|队长|部长|处长|院长|校长|总裁|总工|董事长?|合伙人|创始人|(?:前端|后端|服务端|客户端|软件|测试|全栈|移动|嵌入式|安卓|游戏|数据|平台)开发)`;
const title = new RegExp(String.raw`^[${han}A-Za-z0-9+#./&（）() -]{0,24}${titleEnd}(?:\s*[（(][^（）()\n]{1,30}[)）]|\s*[A-Z]{0,2}\d{1,2}|\s*[IV]{1,3})?$`, "u");
export const company = new RegExp(String.raw`(?:公司|集团|银行|研究院|研究所|设计院|大学|学院|医院|事务所|工作室|科技|网络|软件)(?:[（(][^（）()\n]{1,20}[)）])?$`, "u");
const team = new RegExp(String.raw`^[${han}A-Za-z0-9&/ -]{1,20}(?:部|部门|组|团队|中心|实验室)$`, "u");

// Some verbs also begin a title or a company name: 测试工程师, 设计院.
const plainVerb = /^(?:主导|带领|领导|指导|推动|推进|组建|搭建|建立|构建|重构|优化|改造|改进|制定|编写|撰写|完成|实现|参与|协助|协调|组织|主持|引入|引进|提升|提高|降低|减少|缩短|节省|增加|解决|修复|排查|处理|迁移|部署|上线|交付|发布|落地|统筹|规划|牵头|独立|成功|使用|利用|采用|通过|基于|针对|将|把|为|从|对|在|与|负责(?!人)|担任|培养|招聘|晋升|获得|荣获|累计|编制|梳理|整理|监控|保障|确保|支撑|配合|承担|升级|封装|接入|打造|孵化|创建|创办|覆盖|其中)/;
const sharedVerb = /^(?:设计|开发|测试|管理|运营|维护|研发|实施|支持|分析|研究|集成|培训|咨询|销售|规划)/;

export function isTitle(value: string) {
  return title.test(value) && !plainVerb.test(value);
}

export function isAction(value: string) {
  if (!plainVerb.test(value) && !sharedVerb.test(value)) return false;
  if (/[，。；！？]/u.test(value)) return true;
  return !isTitle(value) && !company.test(value) && !team.test(value) && value.length > 4;
}

export function isTeam(value: string) {
  return team.test(value) && !isAction(value) && !company.test(value);
}

const place = new RegExp(String.raw`^(?:中国\s*)?(?:${cities}|远程|${han}{2,4}省${han}{2,6}市|${han}{2,4}市)(?:市)?(?:\s*${han}{2,4}区)?$`, "u");
export function isPlace(value: string) {
  return place.test(value.trim());
}

export function isPersonName(value: string) {
  return /^\p{Script=Han}(?:\s*[\p{Script=Han}·]){1,4}$/u.test(value) && !heading(value) &&
    !isPlace(value) && !isTitle(value) && !company.test(value) && !team.test(value) && !isAction(value);
}

// Chinese text has no word spaces, so one space can separate heading fields.
// The first field has to read as a name, so a title such as
// 高级 Java 开发工程师 stays whole.
const titlePrefix = /^(?:高级|资深|中级|初级|首席|主任|助理|数据|后端|前端|全栈|测试|软件|硬件|算法|运维|产品|项目|技术|研发|平台|安全)/;
const shortName = new RegExp(String.raw`^${han}{2,8}$`, "u");
function isField(value: string) {
  return isTitle(value) || isPlace(value) || isTeam(value) || (company.test(value) && value.length > 3);
}
function splitFields(words: string[]): string[] | undefined {
  const whole = words.join(" ");
  if (isField(whole) && (words.length === 1 || titlePrefix.test(whole))) return [whole];
  for (let i = 1; i < words.length; i++) {
    const first = words.slice(0, i).join(" ");
    if (!isField(first) && !company.test(first) && (!shortName.test(first) || titlePrefix.test(first))) continue;
    const rest = splitFields(words.slice(i));
    if (rest) return [first, ...rest];
  }
}
export function spacedFields(value: string) {
  const words = value.split(/\s+/);
  if (words.length < 2 || words.length > 6 || !present.test(value) || /[，。；：:]/.test(value)) return [value];
  const fields = splitFields(words);
  return fields?.some(field => isTitle(field) || company.test(field)) ? fields : [value];
}

// A label above or before a role's list. Alone it is only context.
export const dutyLabel = /^(?:(?:主要|岗位|工作|个人)?(?:职责|内容|业绩|成果|成就|贡献)(?:描述|概述)?|(?:职责|业绩|工作)描述)$/;
export const toolLabel = /^(?:技术栈|使用技术|所用技术|相关技术|主要技术|开发环境|技术环境)$/;
export const roleSummaryLabel = /^(?:公司(?:简介|介绍|描述)|(?:岗位|职位|角色)(?:简介|描述|概述))$/;

// A line or field that reads as an employer, not as prose about companies.
const companyProse = /^(?:[并与及或等给让]|合作|多家|各|上市|[子分]公司|第三方)|的|[\d几多余]\s*[家个]/;
function namesCompany(line: string) {
  const value = line.trim();
  if (/[，。；：！？、]/.test(value) || companyProse.test(value)) return false;
  return [value, value.split(/\s+/)[0]].some(name => name.length > 3 && company.test(name) && !isAction(name));
}

// A short line shaped like a job heading, even if its title is not known:
// 字节跳动 首席布道师.
const seniorTitle = new RegExp(String.raw`^(?:首席|高级|资深|中级|初级|执行|联合)[${han}A-Za-z ]{0,12}[师官员长](?:\s*[（(][^（）()]{1,20}[)）])?$`, "u");
export function titleShape(value: string) {
  return seniorTitle.test(value) || isTitle(value);
}
function headingShape(line: string) {
  const value = line.trim();
  if (value.length > 30 || /[，。；：！？、]/.test(value) || companyProse.test(value) || isAction(value)) return false;
  const words = value.split(/\s+/);
  return seniorTitle.test(value) || (words.length > 1 && words.every(word => /^\p{Script=Han}{2}/u.test(word)));
}

// The text above clearly needs more: 晋升为, 团队多次.
export function openPhrase(passage: string) {
  return /(?:(?<!行)为|多次|[和与及于或并的])\s*$/.test(passage);
}
const finished = /[。！？；.!?;]\s*$/;

// A hanging indent or an unfinished phrase above keeps a line in its bullet,
// even when the line alone reads as a title. After a finished sentence an
// indented job heading is a new job. A centered heading sits further in than a
// hanging indent.
export function wraps(passage: string, line: string, heading: boolean) {
  if (!line.trim()) return false;
  if (openPhrase(passage) || /[、，,]\s*$/.test(passage)) return true;
  const depth = line.search(/\S/) - passage.search(/\S/);
  return depth > 0 && depth <= 8 &&
    !(finished.test(passage) && (heading || namesCompany(line) || headingShape(line)));
}

// Without either sign, only an unfinished passage continues. An employer or a
// job heading can start a job that was not recognized.
export function continues(previous: string, line: string) {
  return present.test(previous) && !!line.trim() && !finished.test(previous) &&
    !namesCompany(line) && !headingShape(line);
}

// A list heading can hold another job. Prose about people or titles cannot.
export function possibleJob(value: string, parts: (value: string) => string[]) {
  return !/[，。；！？、：:]/.test(value) && !isAction(value) && parts(value).some(isTitle);
}

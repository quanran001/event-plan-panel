/**
 * 活动方案面板 · 接口 mock 层
 *
 * 工单要求「接口用 mock，数据全部虚构」。本文件模拟后端，
 * 函数签名与真实接口一致，接真实接口时只替换本文件的实现，页面代码不用改。
 *
 * 依赖的 S5-GW（模型网关与 AI 复核队列）尚未就绪，这里按工单允许的方式用桩。
 */
import type {
  EventPlanDraft,
  EventPlanForm,
  FormField,
  PlanBriefResponse,
  PlanJob,
  PlanSection,
  RewriteRequest,
} from "../types/eventPlan";

/** 模拟网络延迟 */
const LATENCY = 400;

/**
 * 演示场景开关（仅开发态生效）：
 *   ?scenario=timeout   生成任务一直不完成，用来演示 45 次轮询后的超时提示
 *   ?scenario=failed    生成任务直接失败，展示接口返回的中文提示
 */
type Scenario = "normal" | "timeout" | "failed";

function readScenario(): Scenario {
  if (!import.meta.env.DEV) return "normal";
  if (typeof window === "undefined") return "normal";
  const v = new URLSearchParams(window.location.search).get("scenario");
  if (v === "timeout" || v === "failed") return v;
  return "normal";
}

export const SCENARIO: Scenario = readScenario();

function delay<T>(value: T, ms = LATENCY): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

/** 虚构的已存在活动 */
export const EXISTING_EVENTS = [
  {
    id: "ev-1001",
    title: "秋季会员交流日",
    type: "会员活动",
    startsAt: "2026-12-20 14:00",
    venue: "一层多功能厅",
  },
  {
    id: "ev-1002",
    title: "产业资源对接专场",
    type: "对接会",
    startsAt: "2027-01-08 09:30",
    venue: "三层路演厅",
  },
  {
    id: "ev-1003",
    title: "新会员欢迎会",
    type: "会员活动",
    startsAt: "2027-01-15 15:00",
    venue: "二层洽谈区",
  },
];

/** 活动类型候选 */
export const EVENT_TYPES = ["会员活动", "对接会", "培训讲座", "路演", "答谢宴"];

/** 空表单 */
export const EMPTY_FORM: EventPlanForm = {
  source: "manual",
  eventId: "",
  topic: "",
  type: "",
  goal: "",
  audience: "",
  headcount: null,
  startsAt: "",
  venue: "",
  guests: "",
  constraints: "",
};

/**
 * 提交需求表单，返回缺失的必填字段
 * 真实接口：POST /api/ops/event-plan/brief
 */
export function submitBrief(form: EventPlanForm): Promise<PlanBriefResponse> {
  const missing: FormField[] = [];
  if (!form.topic.trim()) missing.push("topic");
  if (!form.type.trim()) missing.push("type");
  if (!form.goal.trim()) missing.push("goal");
  if (!form.audience.trim()) missing.push("audience");
  if (form.headcount === null || form.headcount <= 0) missing.push("headcount");
  if (!form.startsAt.trim()) missing.push("startsAt");
  if (!form.venue.trim()) missing.push("venue");
  return delay({ missing_fields: missing });
}

/** 单个任务的模拟进度状态机 */
const startedAt = new Map<string, number>();
let jobSeed = 0;

/**
 * 发起方案生成
 * 真实接口：POST /api/ops/event-plan/jobs
 */
export function createPlanJob(): Promise<{ jobId: string }> {
  jobSeed += 1;
  const jobId = `job-${Date.now().toString(36)}-${jobSeed}`;
  startedAt.set(jobId, Date.now());
  return delay({ jobId });
}

/**
 * 查询生成任务
 * 真实接口：GET /api/ops/jobs/{job_id}
 *
 * mock 行为：第 3 次以后返回成功；?scenario=failed 第 2 次返回失败。
 */
export function fetchJobStatus(jobId: string, pollIndex: number): Promise<PlanJob> {
  if (SCENARIO === "timeout") {
    return delay({ jobId, status: "running" as const });
  }
  if (SCENARIO === "failed" && pollIndex >= 1) {
    return delay({
      jobId,
      status: "failed" as const,
      errorMessage: "模型网关返回错误：输入内容过长，请精简目标描述后重试",
    });
  }
  if (pollIndex >= 2) {
    return delay({ jobId, status: "succeeded" as const, draft: buildDraft() });
  }
  return delay({ jobId, status: "running" as const });
}

/**
 * 分节重写
 * 真实接口：POST /api/ops/event-plan/drafts/{draft_id}/rewrite
 */
export function rewriteSection(req: RewriteRequest): Promise<PlanSection> {
  const draft = buildDraft();
  const target = draft.sections.find((s) => s.kind === req.section);
  if (!target) {
    return Promise.reject(new Error("找不到对应章节"));
  }
  return delay(target, 600);
}

/** 构造一份虚构的方案草稿 */
export function buildDraft(): EventPlanDraft {
  const sections: PlanSection[] = [
    {
      kind: "agenda",
      title: "议程",
      payload: {
        kind: "agenda",
        rows: [
          { time: "14:00", duration: "15 分钟", item: "签到与自由交流", owner: "接待组" },
          { time: "14:15", duration: "10 分钟", item: "主办方开场致辞", owner: "运营负责人" },
          { time: "14:25", duration: "40 分钟", item: "主题分享", owner: "特邀嘉宾" },
          { time: "15:05", duration: "30 分钟", item: "圆桌对话", owner: "主持人" },
          { time: "15:35", duration: "20 分钟", item: "自由洽谈", owner: "全员" },
          { time: "15:55", duration: "5 分钟", item: "收尾与合影", owner: "接待组" },
        ],
      },
    },
    {
      kind: "division",
      title: "分工",
      payload: {
        kind: "division",
        items: [
          { role: "总协调", person: "待指派", duty: "统筹全流程、对内外沟通" },
          { role: "接待组", person: "待指派", duty: "签到、引位、物料发放" },
          { role: "场务组", person: "待指派", duty: "设备调试、场地布置、撤场" },
          { role: "宣传组", person: "待指派", duty: "拍照记录、会后成稿" },
        ],
      },
    },
    {
      kind: "materials",
      title: "物料清单",
      payload: {
        kind: "materials",
        items: [
          { name: "签到表与笔", quantity: "2 套", note: "含备用" },
          { name: "桌牌", quantity: "按人数", note: "开场前摆放到位" },
          { name: "易拉宝", quantity: "2 个", note: "入口与主厅各一" },
          { name: "饮用水", quantity: "按人数", note: "常温与常温各半" },
          { name: "投影转接头", quantity: "1 个", note: "备用件" },
        ],
      },
    },
    {
      kind: "promotion",
      title: "宣传节奏",
      payload: {
        kind: "promotion",
        items: [
          { when: "T-7 天", channel: "社群公告", content: "活动预告与报名入口" },
          { when: "T-3 天", channel: "公众号推文", content: "议程与嘉宾介绍" },
          { when: "T-1 天", channel: "短信提醒", content: "时间地点与到场提示" },
          { when: "T+1 天", channel: "公众号推文", content: "活动回顾与图片" },
        ],
      },
    },
    {
      kind: "risk",
      title: "风险预案",
      payload: {
        kind: "risk",
        items: [
          { risk: "嘉宾临时缺席", impact: "议程空档", plan: "预备替补议题与圆桌延时" },
          { risk: "到场人数超预期", impact: "座位与物料不足", plan: "预留加座与备用物料" },
          { risk: "设备故障", impact: "分享中断", plan: "自备笔记本与转接头，提前 1 小时调试" },
        ],
      },
    },
  ];

  return {
    draftId: "draft-8f3d21",
    title: "秋季会员交流日 · 执行方案",
    sections,
    generatedAt: "2026-12-08 11:20:00",
    checks: [
      {
        section: "division",
        field: "person",
        level: "error",
        message: "分工未指派具体人员，需在复核前补齐",
      },
      {
        section: "materials",
        field: "quantity",
        level: "warn",
        message: "部分物料数量按人数估算，需确认最终到场人数",
      },
      {
        section: "risk",
        field: "plan",
        level: "warn",
        message: "风险预案未覆盖极端天气情形",
      },
    ],
  };
}

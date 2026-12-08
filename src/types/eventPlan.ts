/**
 * 活动方案面板 · 数据模型
 * 工单 #2415 【S5-OPS-012】
 *
 * 与真实接口的字段一一对应，接真实接口时只需替换 mock 层实现。
 */

/** 哪类来源的活动 */
export type EventSource = 'existing' | 'manual';

/** 方案生成任务状态 */
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

/** 检查器问题级别：error 红标、warn 黄标 */
export type CheckLevel = 'error' | 'warn';

/** 方案章节种类：固定 5 节 */
export type SectionKind = 'agenda' | 'division' | 'materials' | 'promotion' | 'risk';

/** 已存在的活动（下拉选择用） */
export interface ExistingEvent {
  id: string;
  title: string;
  type: string;
  startsAt: string;
  venue: string;
}

/** 手动/选择活动后的需求表单 */
export interface EventPlanForm {
  source: EventSource;
  eventId: string;
  topic: string;
  type: string;
  goal: string;
  audience: string;
  headcount: number | null;
  startsAt: string;
  venue: string;
  guests: string;
  constraints: string;
}

/** 表单必填字段名，与 missing_fields 返回的键一致 */
export type FormField = Exclude<keyof EventPlanForm, 'source' | 'eventId'>;

/** 检查器在某个字段上挂的问题 */
export interface FieldCheck {
  /** 该问题归属的章节 */
  section: SectionKind;
  /** 具体字段路径，用于在表单控件旁标红 */
  field: string;
  level: CheckLevel;
  message: string;
}

/** 议程表格行 */
export interface AgendaRow {
  time: string;
  duration: string;
  item: string;
  owner: string;
}

/** 分工列表项 */
export interface DivisionItem {
  role: string;
  person: string;
  duty: string;
}

/** 物料清单项 */
export interface MaterialItem {
  name: string;
  quantity: string;
  note: string;
}

/** 宣传节奏时间轴项 */
export interface PromotionItem {
  when: string;
  channel: string;
  content: string;
}

/** 风险预案项 */
export interface RiskItem {
  risk: string;
  impact: string;
  plan: string;
}

/** 方案章节（只读展示） */
export interface PlanSection {
  kind: SectionKind;
  title: string;
  /** 各章节内容结构不同，统一用可判别的载荷 */
  payload:
    | { kind: 'agenda'; rows: AgendaRow[] }
    | { kind: 'division'; items: DivisionItem[] }
    | { kind: 'materials'; items: MaterialItem[] }
    | { kind: 'promotion'; items: PromotionItem[] }
    | { kind: 'risk'; items: RiskItem[] };
}

/** 生成好的方案草稿 */
export interface EventPlanDraft {
  draftId: string;
  title: string;
  sections: PlanSection[];
  checks: FieldCheck[];
  generatedAt: string;
}

/** 生成任务 */
export interface PlanJob {
  jobId: string;
  status: JobStatus;
  /** 已轮询次数，接口不返回时由前端累计 */
  polls?: number;
  draft?: EventPlanDraft;
  /** failed 时返回的中文提示，直接展示 */
  errorMessage?: string;
}

/** 分节重写请求 */
export interface RewriteRequest {
  draftId: string;
  section: SectionKind;
  instruction: string;
}

/** 表单校验结果 */
export interface PlanBriefResponse {
  missing_fields: FormField[];
}

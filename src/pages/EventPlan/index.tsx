/**
 * 工作台 · 活动方案面板
 * 路由：/workbench/ops/event-plan
 * 工单：#2415 【S5-OPS-012】
 *
 * 需求对照：
 *  - 左侧表单：选择已有活动或手动填写；missing_fields 返回后在对应控件旁显示「待确认」
 *  - 点「生成方案」后每 2 秒轮询 GET /api/ops/jobs/{job_id}，最多 45 次，超时停止并提示
 *  - 右侧预览：5 个章节卡片只读展示，检查器问题以红/黄标记挂在对应字段
 *  - 每章节「重写本节」按钮，打开指令输入框调用分节重写接口
 *  - 底部「去复核」跳转 /workbench/ai-review/:draft_id
 *  - 顶部固定提示：AI 草稿，需复核确认后才能使用，系统不会自动对外发送
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  Card,
  Dialog,
  Input,
  InputNumber,
  MessagePlugin,
  Radio,
  Select,
  Space,
  Tag,
  Textarea,
} from 'tdesign-react';
import type {
  EventPlanDraft,
  EventPlanForm,
  FieldCheck,
  FormField,
  PlanSection,
  SectionKind,
} from '../../types/eventPlan';
import {
  EMPTY_FORM,
  EVENT_TYPES,
  EXISTING_EVENTS,
  createPlanJob,
  fetchJobStatus,
  rewriteSection,
  submitBrief,
} from '../../mock/opsApi';
import { MAX_POLLS, POLL_INTERVAL_MS, POLL_TIMEOUT_MESSAGE, startPolling } from '../../utils/polling';
import './style.css';

/** 页面顶部固定提示，工单原文 */
export const DRAFT_NOTICE = 'AI 草稿，需复核确认后才能使用，系统不会自动对外发送';

/** 表单字段中文名，用于「待确认」提示与错误定位 */
const FIELD_LABEL: Record<FormField, string> = {
  topic: '主题',
  type: '类型',
  goal: '目标',
  audience: '目标人群',
  headcount: '预计人数',
  startsAt: '时间',
  venue: '场地',
  guests: '嘉宾',
  constraints: '约束',
};

/** 页面四种状态 */
export type PageState = 'form' | 'generating' | 'result' | 'failed';

/** 检查级别 → 标签主题 */
const LEVEL_THEME = { error: 'danger', warn: 'warning' } as const;
const LEVEL_TEXT = { error: '错误', warn: '提醒' } as const;

interface Props {
  /** 便于测试注入跳转实现；默认走 react-router */
  onNavigate?: (path: string) => void;
  /** 便于测试注入轮询定时器 */
  setTimer?: (cb: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export default function EventPlanPage({ onNavigate, setTimer, clearTimer }: Props) {
  const navigate = useNavigate();

  const [form, setForm] = useState<EventPlanForm>(EMPTY_FORM);
  const [missing, setMissing] = useState<FormField[]>([]);
  const [state, setState] = useState<PageState>('form');
  const [draft, setDraft] = useState<EventPlanDraft | null>(null);
  const [failureText, setFailureText] = useState('');
  const [timeoutText, setTimeoutText] = useState('');
  const [pollCount, setPollCount] = useState(0);

  // 分节重写
  const [rewriteSectionKind, setRewriteSectionKind] = useState<SectionKind | null>(null);
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [rewriting, setRewriting] = useState(false);

  const controllerRef = useRef<{ stop: () => void } | null>(null);

  // 关闭页面时停掉轮询，避免背后空转
  useEffect(() => () => controllerRef.current?.stop(), []);

  const setField = useCallback(<K extends keyof EventPlanForm>(key: K, value: EventPlanForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    // 用户一旦填了某个字段，就撤掉它的「待确认」提示
    setMissing((prev) => prev.filter((f) => f !== key));
  }, []);

  /** 选已有活动时，把它的信息填进表单，减少手填 */
  const applyExistingEvent = useCallback((eventId: string) => {
    const ev = EXISTING_EVENTS.find((e) => e.id === eventId);
    if (!ev) {
      setForm((prev) => ({ ...prev, eventId, source: 'existing' }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      source: 'existing',
      eventId,
      topic: prev.topic || ev.title,
      type: prev.type || ev.type,
      startsAt: prev.startsAt || ev.startsAt,
      venue: prev.venue || ev.venue,
    }));
    setMissing([]);
  }, []);

  const goReview = useCallback(
    (draftId: string) => {
      const path = `/workbench/ai-review/${draftId}`;
      if (onNavigate) {
        onNavigate(path);
        return;
      }
      navigate(path);
    },
    [navigate, onNavigate],
  );

  const startGeneration = useCallback(async () => {
    setFailureText('');
    setTimeoutText('');
    setPollCount(0);
    setDraft(null);

    const brief = await submitBrief(form);
    if (brief.missing_fields.length > 0) {
      setMissing(brief.missing_fields);
      setState('form');
      MessagePlugin.warning('还有必填项未填写，已在对应字段旁提示');
      return;
    }
    setMissing([]);
    setState('generating');

    const created = await createPlanJob();
    const controller = startPolling<EventPlanDraft>({
      setTimer,
      clearTimer,
      fetchStatus: async (pollIndex) => {
        setPollCount(pollIndex + 1);
        // 接口返回 PlanJob，这里转成轮询器要的 PollResult（草稿放在 data 上）
        const job = await fetchJobStatus(created.jobId, pollIndex);
        return {
          status: job.status,
          data: job.draft,
          errorMessage: job.errorMessage,
        };
      },
      onDone: (jobDraft) => {
        setDraft(jobDraft);
        setState('result');
      },
      onFailed: (message) => {
        setFailureText(message);
        setState('failed');
      },
      onTimeout: () => {
        setTimeoutText(POLL_TIMEOUT_MESSAGE);
        setState('failed');
      },
      onError: (message) => {
        setFailureText(message);
        setState('failed');
      },
    });
    controllerRef.current = controller;
  }, [form, setTimer, clearTimer]);

  const submitRewrite = useCallback(async () => {
    if (!draft || !rewriteSectionKind) return;
    if (!rewriteInstruction.trim()) {
      MessagePlugin.warning('请填写重写指令');
      return;
    }
    setRewriting(true);
    try {
      const next = await rewriteSection({
        draftId: draft.draftId,
        section: rewriteSectionKind,
        instruction: rewriteInstruction,
      });
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              sections: prev.sections.map((s) => (s.kind === next.kind ? next : s)),
            }
          : prev,
      );
      setRewriteSectionKind(null);
      setRewriteInstruction('');
      MessagePlugin.success('本节已重写');
    } catch (e) {
      MessagePlugin.error(e instanceof Error ? e.message : '重写失败');
    } finally {
      setRewriting(false);
    }
  }, [draft, rewriteSectionKind, rewriteInstruction]);

  /** 某章节上的检查问题 */
  const checksBySection = useMemo(() => {
    const map = new Map<SectionKind, FieldCheck[]>();
    for (const c of draft?.checks ?? []) {
      const list = map.get(c.section) ?? [];
      list.push(c);
      map.set(c.section, list);
    }
    return map;
  }, [draft]);

  const hasError = useMemo(
    () => (draft?.checks ?? []).some((c) => c.level === 'error'),
    [draft],
  );

  /** 某个字段是否被标为 error / warn */
  const fieldLevel = useCallback(
    (section: SectionKind, field: string): FieldCheck | null => {
      const found = (draft?.checks ?? []).find((c) => c.section === section && c.field === field);
      return found ?? null;
    },
    [draft],
  );

  const renderPendingTag = (field: FormField) =>
    missing.includes(field) ? (
      <Tag theme="warning" variant="light" className="plan-pending" data-testid={`pending-${field}`}>
        待确认
      </Tag>
    ) : null;

  return (
    <div className="plan-page" data-testid="plan-page">
      {/* 顶部固定提示 */}
      <div className="plan-notice" data-testid="plan-notice" role="alert">
        {DRAFT_NOTICE}
      </div>

      <div className="plan-layout">
        {/* ---------------- 左侧：需求表单 ---------------- */}
        <Card title="活动需求" className="plan-form">
          <Radio.Group
            value={form.source}
            onChange={(v) => setForm((prev) => ({ ...prev, source: v as 'existing' | 'manual' }))}
          >
            <Radio.Button value="existing">选择已有活动</Radio.Button>
            <Radio.Button value="manual">手动填写</Radio.Button>
          </Radio.Group>

          {form.source === 'existing' && (
            <div className="plan-field">
              <label>已有活动</label>
              <Select
                placeholder="选择一场活动"
                options={EXISTING_EVENTS.map((e) => ({ label: e.title, value: e.id }))}
                value={form.eventId}
                onChange={(v) => applyExistingEvent(v as string)}
              />
            </div>
          )}

          <div className="plan-field">
            <label>
              主题 {renderPendingTag('topic')}
            </label>
            <Input
              placeholder="例如：秋季会员交流日"
              value={form.topic}
              onChange={(v) => setField('topic', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              类型 {renderPendingTag('type')}
            </label>
            <Select
              placeholder="选择活动类型"
              options={EVENT_TYPES.map((t) => ({ label: t, value: t }))}
              value={form.type}
              onChange={(v) => setField('type', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              目标 {renderPendingTag('goal')}
            </label>
            <Textarea
              placeholder="这次活动想达成什么"
              value={form.goal}
              onChange={(v) => setField('goal', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              目标人群 {renderPendingTag('audience')}
            </label>
            <Input
              placeholder="例如：A 类会员企业负责人"
              value={form.audience}
              onChange={(v) => setField('audience', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              预计人数 {renderPendingTag('headcount')}
            </label>
            <InputNumber
              min={1}
              placeholder="预计到场人数"
              value={form.headcount ?? undefined}
              onChange={(v) => setField('headcount', typeof v === 'number' ? v : null)}
            />
          </div>

          <div className="plan-field">
            <label>
              时间 {renderPendingTag('startsAt')}
            </label>
            <Input
              placeholder="例如：2026-12-20 14:00"
              value={form.startsAt}
              onChange={(v) => setField('startsAt', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              场地 {renderPendingTag('venue')}
            </label>
            <Input
              placeholder="例如：一层多功能厅"
              value={form.venue}
              onChange={(v) => setField('venue', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              嘉宾 {renderPendingTag('guests')}
            </label>
            <Input
              placeholder="嘉宾姓名，多个用顿号分隔"
              value={form.guests}
              onChange={(v) => setField('guests', v as string)}
            />
          </div>

          <div className="plan-field">
            <label>
              约束 {renderPendingTag('constraints')}
            </label>
            <Textarea
              placeholder="预算、时长、不可用时段等限制"
              value={form.constraints}
              onChange={(v) => setField('constraints', v as string)}
            />
          </div>

          {missing.length > 0 && (
            <div className="plan-missing" data-testid="plan-missing">
              还需确认：{missing.map((m) => FIELD_LABEL[m]).join('、')}
            </div>
          )}

          <Space>
            <Button
              theme="primary"
              onClick={() => void startGeneration()}
              disabled={state === 'generating'}
            >
              生成方案
            </Button>
            <Button onClick={() => { setForm(EMPTY_FORM); setMissing([]); setDraft(null); setState('form'); }}>
              重置
            </Button>
          </Space>
        </Card>

        {/* ---------------- 右侧：预览区 ---------------- */}
        <div className="plan-preview" data-testid="plan-preview">
          {state === 'form' && (
            <div data-testid="state-form">
              <Card title="方案预览">
                <p className="plan-hint">填写左侧需求后点击「生成方案」，这里会显示生成的章节。</p>
              </Card>
            </div>
          )}

          {state === 'generating' && (
            <div data-testid="state-generating">
              <Card title="方案生成中">
              <div className="plan-progress">
                <span className="plan-spinner" />
                <span>正在生成方案…</span>
              </div>
                <p className="plan-hint" data-testid="poll-count">
                  已查询 {pollCount} / {MAX_POLLS} 次，每 {POLL_INTERVAL_MS / 1000} 秒一次
                </p>
              </Card>
            </div>
          )}

          {state === 'failed' && (
            <div data-testid="state-failed">
              <Card title="生成失败">
              <p className="plan-failure" data-testid="failure-text">
                {timeoutText || failureText}
              </p>
                <Button theme="primary" variant="outline" onClick={() => void startGeneration()}>
                  重新生成
                </Button>
              </Card>
            </div>
          )}

          {state === 'result' && draft && (
            <div data-testid="state-result">
              {hasError && (
                <div className="plan-error-banner" data-testid="error-banner">
                  预览中存在错误级问题，必须复核修正后才能使用。
                </div>
              )}
              {draft.sections.map((section) => {
                const checks = checksBySection.get(section.kind) ?? [];
                return (
                  <div key={section.kind} data-testid={`section-${section.kind}`}>
                  <Card
                    title={section.title}
                    className="plan-section"
                    actions={
                      <Button
                        variant="text"
                        theme="primary"
                        data-testid={`rewrite-${section.kind}`}
                        onClick={() => {
                          setRewriteSectionKind(section.kind);
                          setRewriteInstruction('');
                        }}
                      >
                        重写本节
                      </Button>
                    }
                  >
                    {checks.length > 0 && (
                      <div className="plan-checks">
                        {checks.map((c) => {
                          const hit = fieldLevel(section.kind, c.field);
                          return (
                            <div
                              key={`${c.section}-${c.field}-${c.message}`}
                              className={`plan-check plan-check--${c.level}`}
                              data-testid={`check-${section.kind}-${c.field}`}
                              title={c.message}
                            >
                              <Tag theme={LEVEL_THEME[c.level]} variant="light">
                                {LEVEL_TEXT[c.level]}
                              </Tag>
                              <span className="plan-check-field">{c.field}</span>
                              <span className="plan-check-msg">{c.message}</span>
                              {hit && (
                                <span
                                  className={`plan-check-dot plan-check-dot--${hit.level}`}
                                  data-testid={`check-dot-${section.kind}-${c.field}`}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <SectionBody section={section} />
                  </Card>
                  </div>
                );
              })}
              <div className="plan-actions">
                <Button
                  theme="primary"
                  data-testid="go-review"
                  onClick={() => goReview(draft.draftId)}
                >
                  去复核
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <Dialog
        visible={rewriteSectionKind !== null}
        header="重写本节"
        onClose={() => setRewriteSectionKind(null)}
        onConfirm={() => void submitRewrite()}
        confirmBtn={{ loading: rewriting }}
        attach="body"
      >
        <p>说明这一节要改成什么，例如「议程压缩到 60 分钟以内」。</p>
        <Textarea
          placeholder="重写指令"
          value={rewriteInstruction}
          onChange={(v) => setRewriteInstruction(v as string)}
          data-testid="rewrite-instruction"
        />
      </Dialog>
    </div>
  );
}

/** 章节只读内容 */
function SectionBody({ section }: { section: PlanSection }) {
  const { payload } = section;
  if (payload.kind === 'agenda') {
    return (
      <table className="plan-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>时长</th>
            <th>环节</th>
            <th>负责人</th>
          </tr>
        </thead>
        <tbody>
          {payload.rows.map((r) => (
            <tr key={`${r.time}-${r.item}`}>
              <td>{r.time}</td>
              <td>{r.duration}</td>
              <td>{r.item}</td>
              <td>{r.owner}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (payload.kind === 'division') {
    return (
      <ul className="plan-list">
        {payload.items.map((r) => (
          <li key={r.role}>
            <strong>{r.role}</strong>
            <span className="plan-list-person">{r.person}</span>
            <span>{r.duty}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (payload.kind === 'materials') {
    return (
      <ul className="plan-list">
        {payload.items.map((r) => (
          <li key={r.name}>
            <strong>{r.name}</strong>
            <span className="plan-list-qty">{r.quantity}</span>
            <span>{r.note}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (payload.kind === 'promotion') {
    return (
      <ol className="plan-timeline">
        {payload.items.map((r) => (
          <li key={r.when}>
            <span className="plan-when">{r.when}</span>
            <span className="plan-channel">{r.channel}</span>
            <span>{r.content}</span>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ul className="plan-list">
      {payload.items.map((r) => (
        <li key={r.risk}>
          <strong>{r.risk}</strong>
          <span className="plan-list-impact">影响：{r.impact}</span>
          <span>预案：{r.plan}</span>
        </li>
      ))}
    </ul>
  );
}

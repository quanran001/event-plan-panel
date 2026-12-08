/**
 * 活动方案面板 · 组件测试
 *
 * 覆盖工单验收点：
 *  2. 轮询达到 45 次后停止并显示超时提示（使用假定时器）
 *  4. 「去复核」按钮跳转地址包含 draft_id
 * 另覆盖：必填校验与「待确认」提示、error 级红标、整体失败态提示。
 *
 * 全程使用假定时器，因此不用 waitFor（它靠真实计时器推进），
 * 改为 act 显式推进虚拟时间后再断言。
 *
 * mock 说明：页面按名字 import 了 mock 层的函数，vi.spyOn 改不动已绑定的引用，
 * 所以这里用 vi.mock 工厂整体替换该模块，再由 eachMock.jobStatus 控制行为。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPlanPage, { DRAFT_NOTICE } from './index';
import { MAX_POLLS, POLL_TIMEOUT_MESSAGE } from '../../utils/polling';
import { buildDraft } from '../../mock/opsApi';

/** 每个用例可改写的 mock 行为 */
const eachMock = {
  jobStatus: 'succeeded' as 'running' | 'succeeded' | 'failed',
  jobStatusCalls: 0,
  /** 模拟接口返回的缺失字段；默认空表示表单已填全 */
  missingFields: [] as string[],
};

vi.mock('../../mock/opsApi', async () => {
  const actual = await vi.importActual<typeof import('../../mock/opsApi')>('../../mock/opsApi');
  return {
    ...actual,
    submitBrief: () => Promise.resolve({ missing_fields: eachMock.missingFields }),
    createPlanJob: () => Promise.resolve({ jobId: 'job-test' }),
    fetchJobStatus: (_jobId: string) => {
      eachMock.jobStatusCalls += 1;
      // 接口契约与真实实现一致：返回 PlanJob（草稿放在 draft 上），
      // 页面内部再转成轮询器要的 { status, data }
      if (eachMock.jobStatus === 'running') {
        return Promise.resolve({ jobId: 'job-test', status: 'running' as const });
      }
      if (eachMock.jobStatus === 'failed') {
        return Promise.resolve({
          jobId: 'job-test',
          status: 'failed' as const,
          errorMessage: '模型网关返回错误：输入内容过长',
        });
      }
      return Promise.resolve({ jobId: 'job-test', status: 'succeeded' as const, draft: buildDraft() });
    },
    rewriteSection: () => Promise.resolve(buildDraft().sections[0]),
  };
});

/** 填一个文本/多行输入框 */
function setInput(placeholder: string, value: string) {
  const el = screen.getByPlaceholderText(placeholder) as HTMLInputElement;
  fireEvent.change(el, { target: { value } });
}

/** 选「类型」下拉：TDesign Select 需要点开再点选项 */
function chooseType(label: string) {
  const selects = Array.from(document.querySelectorAll('.plan-form .t-select'));
  const box = selects[0] as HTMLElement | undefined;
  if (!box) throw new Error('找不到类型下拉');
  fireEvent.click(box.querySelector('.t-input') as HTMLElement);
  const option = Array.from(document.querySelectorAll('.t-select__dropdown li')).find(
    (li) => li.textContent === label,
  );
  if (!option) throw new Error('下拉里找不到选项：' + label);
  fireEvent.click(option);
}

/** 填满所有必填项 */
function fillRequired() {
  setInput('例如：秋季会员交流日', '秋季会员交流日');
  chooseType('会员活动');
  setInput('这次活动想达成什么', '促成 20 家会员企业资源对接');
  setInput('例如：A 类会员企业负责人', 'A 类会员企业负责人');
  setInput('例如：2026-12-20 14:00', '2026-12-20 14:00');
  setInput('例如：一层多功能厅', '一层多功能厅');
  const num = document.querySelector('.t-input-number input') as HTMLInputElement;
  fireEvent.change(num, { target: { value: '30' } });
}

function renderPage(onNavigate = vi.fn()) {
  render(
    <MemoryRouter>
      <EventPlanPage onNavigate={onNavigate} />
    </MemoryRouter>,
  );
  return onNavigate;
}

/** 点「生成方案」并把表单提交的模拟延迟走完 */
async function clickGenerate(ms = 800) {
  await act(async () => {
    screen.getByRole('button', { name: '生成方案' }).click();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('活动方案面板', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eachMock.jobStatus = 'succeeded';
    eachMock.jobStatusCalls = 0;
    eachMock.missingFields = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('顶部固定提示始终可见', () => {
    renderPage();
    expect(screen.getByTestId('plan-notice')).toHaveTextContent(DRAFT_NOTICE);
  });

  it('必填项缺失时在对应字段旁显示「待确认」，且不进入生成态', async () => {
    eachMock.missingFields = ['topic', 'headcount'];
    renderPage();
    await act(async () => {
      screen.getByRole('button', { name: '生成方案' }).click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(screen.getByTestId('pending-topic')).toHaveTextContent('待确认');
    expect(screen.getByTestId('pending-headcount')).toHaveTextContent('待确认');
    expect(screen.getByTestId('plan-missing')).toHaveTextContent('主题');
    expect(screen.queryByTestId('state-generating')).not.toBeInTheDocument();
  });

  it('轮询达到 45 次后停止并显示超时提示', async () => {
    eachMock.jobStatus = 'running';
    renderPage();
    fillRequired();
    await clickGenerate();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000 * (MAX_POLLS + 10));
    });

    expect(screen.getByTestId('state-failed')).toBeInTheDocument();
    expect(screen.getByTestId('failure-text')).toHaveTextContent(POLL_TIMEOUT_MESSAGE);

    const callsAtTimeout = eachMock.jobStatusCalls;
    expect(callsAtTimeout).toBe(MAX_POLLS);

    // 再推进很久，查询次数不再增长，说明轮询确实停了
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000 * 200);
    });
    expect(eachMock.jobStatusCalls).toBe(callsAtTimeout);
    expect(screen.getByTestId('failure-text')).toHaveTextContent(POLL_TIMEOUT_MESSAGE);
  });

  it('任务失败时展示接口返回的中文提示', async () => {
    eachMock.jobStatus = 'failed';
    renderPage();
    fillRequired();
    await clickGenerate();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000 * 2);
    });

    expect(screen.getByTestId('state-failed')).toBeInTheDocument();
    expect(screen.getByTestId('failure-text')).toHaveTextContent('模型网关返回错误');
  });

  it('「去复核」跳转地址包含 draft_id', async () => {
    const onNavigate = renderPage();
    fillRequired();
    await clickGenerate();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000 * 6);
    });

    expect(screen.getByTestId('state-result')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('go-review'));
    expect(onNavigate).toHaveBeenCalledWith('/workbench/ai-review/draft-8f3d21');
  });

  it('结果态显示 5 个章节卡片与 error / warn 标记', async () => {
    renderPage();
    fillRequired();
    await clickGenerate();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000 * 6);
    });

    expect(screen.getByTestId('state-result')).toBeInTheDocument();
    for (const kind of ['agenda', 'division', 'materials', 'promotion', 'risk']) {
      expect(screen.getByTestId(`section-${kind}`)).toBeInTheDocument();
    }

    expect(screen.getByTestId('check-division-person').className).toContain('plan-check--error');
    expect(screen.getByTestId('check-materials-quantity').className).toContain('plan-check--warn');
    expect(screen.getByTestId('error-banner')).toBeInTheDocument();
  });
});

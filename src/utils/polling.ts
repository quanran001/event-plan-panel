/**
 * 生成进度轮询
 *
 * 工单要求：每 2 秒一次，最多 45 次（约 90 秒）；达到上限即停止，
 * 并显示「生成较慢，可稍后在生成历史中查看」。
 *
 * 单独抽出来是为了能被假定时器直接驱动测试（验收第 2 条）。
 */
import type { JobStatus } from '../types/eventPlan';

/** 轮询间隔：2 秒 */
export const POLL_INTERVAL_MS = 2000;

/** 最多轮询次数：45 次 */
export const MAX_POLLS = 45;

/** 超时提示文案，与工单要求一致 */
export const POLL_TIMEOUT_MESSAGE = '生成较慢，可稍后在生成历史中查看';

/** 一次查询的结果 */
export interface PollResult<T> {
  status: JobStatus;
  data?: T;
  /** failed 时的中文提示 */
  errorMessage?: string;
}

export interface PollOptions<T> {
  /** 查询一次任务状态 */
  fetchStatus: (pollIndex: number) => Promise<PollResult<T>>;
  /** 拿到结果 */
  onDone: (data: T) => void;
  /** 任务失败 */
  onFailed: (message: string) => void;
  /** 超过最大次数 */
  onTimeout: () => void;
  onError: (message: string) => void;
  /** 便于测试注入假定时器 */
  setTimer?: (cb: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface PollController {
  /** 主动停止，用于组件卸载或用户取消 */
  stop: () => void;
  /** 当前已轮询次数 */
  count: () => number;
}

/**
 * 启动轮询。
 *
 * 第一次查询立即执行（用户点完按钮立刻能看到进度），之后每 2 秒一次。
 * 一旦 status 变成 succeeded / failed，或累计达到 MAX_POLLS，立即停止。
 */
export function startPolling<T>(options: PollOptions<T>): PollController {
  const setTimer = options.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  /** 已完成查询的次数 */
  let polls = 0;
  let stopped = false;
  let handle: unknown = null;

  const stop = () => {
    stopped = true;
    if (handle !== null) {
      clearTimer(handle);
      handle = null;
    }
  };

  const tick = async () => {
    if (stopped) return;

    const index = polls;
    polls += 1;

    let result: PollResult<T>;
    try {
      result = await options.fetchStatus(index);
    } catch (e) {
      if (stopped) return;
      stop();
      options.onError(e instanceof Error ? e.message : "查询生成进度失败");
      return;
    }

    if (stopped) return;

    if (result.status === "succeeded" && result.data !== undefined) {
      stop();
      options.onDone(result.data);
      return;
    }

    if (result.status === "failed") {
      stop();
      options.onFailed(result.errorMessage ?? "方案生成失败");
      return;
    }

    // 仍是进行中：已查满 45 次就停并提示超时，否则排下一次
    if (polls >= MAX_POLLS) {
      stop();
      options.onTimeout();
      return;
    }

    handle = setTimer(tick, POLL_INTERVAL_MS);
  };

  // 第一次查询立即发出，用户点完按钮立刻能看到进度
  void tick();

  return {
    stop,
    count: () => polls,
  };
}

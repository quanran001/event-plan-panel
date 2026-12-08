# 工作台活动方案面板

对应工单：**【S5-OPS-012】会员空间平台 · 工作台活动方案面板：需求表单、生成进度与草稿预览**（clawhunt #2415）

路由 `/workbench/ops/event-plan`。技术栈：React 18 + TypeScript + Vite + TDesign React。
接口按工单要求先用 mock；依赖的 S5-GW（模型网关与 AI 复核队列）尚未就绪，按工单允许的方式用桩，对接点见下文。

截图见 [`screenshots/`](./screenshots)，与工单四条验收逐条对应。

---

## 一、怎么跑

```bash
npm install
npm run dev          # 打开 http://localhost:5273/workbench/ops/event-plan
npm run typecheck    # tsc --noEmit
npm run build        # 类型检查 + 生产构建
npm test             # 组件测试（Vitest + Testing Library，全程假定时器）
```

截图脚本（需要 Python 与 Playwright；先另开窗口跑着 `npm run dev`）：

```bash
python shoot.py      # 连 dev server，输出 screenshots/*.png
```

脚本逐项点击并断言后打印结论，任一交互没达到验收就直接报错退出，不会产出"有图但没验证"的截图。
它不自己起静态服务器——mock 的演示场景只在开发态生效，走 `dist` 截不出超时态与失败态。

### 演示参数

| 参数 | 作用 | 生效范围 |
| --- | --- | --- |
| `?scenario=timeout` | 生成任务永不完成，用于演示 45 次轮询后的超时提示 | 仅开发态 |
| `?scenario=failed` | 生成任务失败，展示接口返回的中文提示 | 仅开发态 |

`scenario` 开关在 `import.meta.env.DEV` 为假时整体失效，生产构建里传这些参数不会改变页面行为。

---

## 二、页面结构

```
src/
├── main.tsx                      开发入口（生产环境由宿主路由接管）
├── types/eventPlan.ts            数据模型
├── mock/opsApi.ts                接口 mock 层（含场景开关）
├── utils/polling.ts              轮询控制（2 秒一次、最多 45 次）
└── pages/EventPlan/
    ├── index.tsx                 页面主体
    ├── index.test.tsx            组件测试
    └── style.css                 样式
```

页面布局：

- **顶部固定提示**（`position: sticky`）：`AI 草稿，需复核确认后才能使用，系统不会自动对外发送`。
- **左侧表单**：可切换「选择已有活动 / 手动填写」；字段为主题、类型、目标、目标人群、预计人数、时间、场地、嘉宾、约束。提交后若 `missing_fields` 非空，在对应控件旁显示「待确认」标签，并在底部列出待补字段。
- **右侧预览**：5 个章节卡片（议程表格、分工列表、物料清单、宣传节奏时间轴、风险预案）只读展示；检查器问题按级别挂在对应字段上，error 红色、warn 黄色；每章节有「重写本节」按钮，打开指令输入框调用分节重写接口；底部「去复核」跳转 `/workbench/ai-review/:draft_id`。
- **四种状态**：表单态、生成中、结果态、失败态。

---

## 三、接口约定（当前为 mock）

| 函数 | 真实接口 | 说明 |
| --- | --- | --- |
| `submitBrief(form)` | `POST /api/ops/event-plan/brief` | 校验需求表单，返回 `missing_fields` |
| `createPlanJob()` | `POST /api/ops/event-plan/jobs` | 发起生成，返回 `job_id` |
| `fetchJobStatus(jobId, pollIndex)` | `GET /api/ops/jobs/{job_id}` | 查询进度，返回 `PlanJob`（`status` + `draft` / `errorMessage`） |
| `rewriteSection(req)` | `POST /api/ops/event-plan/drafts/{draft_id}/rewrite` | 分节重写，返回新的章节 |

接真实接口时只替换 `src/mock/opsApi.ts` 里四个函数的实现，类型、页面、轮询逻辑都不用动。

**与 S5-GW 的对接点**：`createPlanJob` 与 `fetchJobStatus` 就是模型网关的任务接口，返回结构按 `PlanJob` 对齐；网关就绪后把这两个函数的实现换成真实 HTTP 调用即可。

---

## 四、验收对照

### 验收 1：4 种状态各一张截图，结果截图中可见 5 个章节卡片与顶部提示

| 状态 | 截图 | 验证 |
| --- | --- | --- |
| 表单态 | `01-表单态.png` | 空表单 + 顶部固定提示；脚本断言提示含「系统不会自动对外发送」 |
| 生成中 | `03-生成中.png` | 轮询进度「已查询 N / 45 次」；脚本断言含 `/ 45` |
| 结果态 | `04-结果态.png` | 5 个章节卡片齐全；脚本逐个断言 `section-agenda/division/materials/promotion/risk` 都存在，并断言顶部提示此时仍可见 |
| 失败态 | `06-失败态.png` | 接口返回的中文提示；脚本断言文案含「模型网关返回错误」 |

另有 `02-待确认提示.png`（`missing_fields` 的「待确认」标注）与 `07-超时态.png`（45 次轮询后的超时提示）、`08-分节重写.png`（重写本节弹窗）。

### 验收 2：轮询达到 45 次后停止并显示超时提示（组件测试，使用假定时器）

`src/pages/EventPlan/index.test.tsx` → 用例「轮询达到 45 次后停止并显示超时提示」：

- 全程 `vi.useFakeTimers()`，用 `vi.advanceTimersByTimeAsync` 推进虚拟时间，不依赖真实等待。
- 让任务永远返回 `running`，推进远超 45 次的时间后断言：出现失败态、文案等于 `生成较慢，可稍后在生成历史中查看`。
- 进一步断言 `fetchJobStatus` 的调用次数**恰好等于 45**；再推进 200 次的时间量后调用次数不再增长，证明轮询确实停止。

### 验收 3：error 级检查问题在预览中以红色标记显示在对应字段（截图）

`05-错误级红标.png`。脚本不只断言 class，还读取实际渲染色值：

```
borderLeftColor = rgb(213, 73, 65)
```

并断言该值满足红色判定（R > 150 且显著高于 G、B），确认视觉上确实是红色而非仅挂了类名。对应的 warn 级问题（`materials.quantity`）为黄色，同一用例中一并断言。

### 验收 4：「去复核」按钮跳转地址包含 draft_id（组件测试）

`src/pages/EventPlan/index.test.tsx` → 用例「「去复核」跳转地址包含 draft_id」：

注入 `onNavigate` 捕获跳转地址，断言等于 `/workbench/ai-review/draft-8f3d21`，即路径包含 `draft_id`。

---

## 五、自检结果

- `npm run typecheck`（`tsc --noEmit`）通过。
- `npm run build` 通过（产物 476 kB / gzip 151 kB）。
- `npm test`：**6 个用例全部通过**，覆盖验收 2、验收 4，以及顶部提示、待确认标注、失败态、结果态 5 章节与红/黄标记。
- `python shoot.py`：**8 张截图全部生成，过程中所有断言通过**。
- mock 数据全部虚构，不含任何真实个人信息或企业信息；交付物中不出现客户名称。

### 开发过程中修掉的一个真实缺陷

最初页面把 `fetchJobStatus` 的返回值直接当轮询器的 `{ status, data }` 用，而 mock 返回的是 `{ status, draft }`，导致任务成功后草稿取不到、页面一直停在生成中。这是契约不一致而非测试问题，已修正为在页面内显式转换，测试里的 mock 也同步对齐真实接口形状。

## 六、已知边界

- 「去复核」的目标页 `/workbench/ai-review/:draftId` 属于 S5-GW 工单，本单只负责带上 `draft_id` 跳转；开发入口里放了一个显示 draft_id 的占位落点，仅用于验证跳转。
- 分节重写目前用 mock 返回同构章节，未接真实模型；重写后的差异对比属于复核环节，不在本单范围。
- 生成历史入口（超时提示里提到的「生成历史」）由别的工单提供，本单只给提示文案。
- 表单没有做字段级即时校验，校验发生在提交后按接口返回的 `missing_fields` 回填，与工单描述一致。

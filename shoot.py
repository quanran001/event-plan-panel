"""
活动方案面板 · 交付截图脚本
工单 #2415 【S5-OPS-012】

用法（先另开窗口跑着 npm run dev）：
    python shoot.py

连接 Vite dev server 逐项点击并断言，输出 screenshots/*.png。
mock 的场景开关只在开发态生效，所以不能用 dist 静态托管。

截图清单（对应工单验收）：
  01 表单态          —— 空表单 + 顶部固定提示
  02 待确认提示      —— missing_fields 返回后在对应控件旁显示「待确认」
  03 生成中          —— 轮询进度
  04 结果态          —— 5 个章节卡片 + 顶部提示（验收 1）
  05 错误级红标      —— error 级问题在对应字段标红（验收 3）
  06 失败态          —— 接口返回的中文提示
  07 超时态          —— 45 次轮询后停止并提示
  08 分节重写        —— 重写本节弹窗
"""

import json
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "screenshots"
PORT = 5273


class DevServer:
    """确认 dev server 在跑；没跑直接报错，不悄悄改用 dist。"""

    def __init__(self, port):
        self.port = port

    def wait_ready(self, timeout=60.0):
        deadline = time.time() + timeout
        url = "http://localhost:%d/workbench/ops/event-plan" % self.port
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(url, timeout=2) as resp:
                    if resp.status == 200:
                        return
            except Exception:
                pass
            time.sleep(0.5)
        raise SystemExit("Vite dev server 未就绪（%s）。请先在 delivery/event-plan 下执行 npm run dev" % url)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    DevServer(PORT).wait_ready()

    base = "http://localhost:%d/workbench/ops/event-plan" % PORT
    results = []

    def shot(page, name, note):
        path = OUT / ("%s.png" % name)
        page.screenshot(path=str(path), full_page=True)
        results.append((name, note, path.stat().st_size))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 1440, "height": 1000},
            locale="zh-CN",
            timezone_id="Asia/Shanghai",
            device_scale_factor=1,
        )
        page = ctx.new_page()
        page.set_default_timeout(20000)

        def go(query=""):
            page.goto(base + query, wait_until="networkidle")
            page.wait_for_selector('[data-testid="plan-page"]')

        def fill_form():
            """按占位符依次填表"""
            page.get_by_placeholder("例如：秋季会员交流日").fill("秋季会员交流日")
            # 类型下拉
            page.locator(".plan-form .t-select").first.click()
            page.wait_for_timeout(300)
            page.locator('.t-select__dropdown li:has-text("会员活动")').first.click()
            page.wait_for_timeout(300)
            page.get_by_placeholder("这次活动想达成什么").fill("促成 20 家会员企业资源对接，沉淀 5 个可跟进的合作线索")
            page.get_by_placeholder("例如：A 类会员企业负责人").fill("A 类会员企业负责人、招商顾问")
            page.get_by_placeholder("预计到场人数").fill("40")
            page.get_by_placeholder("例如：2026-12-20 14:00").fill("2026-12-20 14:00")
            page.get_by_placeholder("例如：一层多功能厅").fill("一层多功能厅")
            page.get_by_placeholder("嘉宾姓名，多个用顿号分隔").fill("特邀讲师甲、会员企业代表乙")

        # ---------- 01 表单态 ----------
        go()
        shot(page, "01-表单态", "空表单与顶部固定提示（AI 草稿，需复核确认后才能使用）")
        notice = page.locator('[data-testid="plan-notice"]').inner_text()
        assert "系统不会自动对外发送" in notice, "顶部固定提示缺失"

        # ---------- 02 待确认提示 ----------
        page.get_by_role("button", name="生成方案").click()
        page.wait_for_selector('[data-testid="plan-missing"]')
        page.wait_for_timeout(400)
        shot(page, "02-待确认提示", "缺必填项时在对应控件旁显示「待确认」，并列出待补字段")
        assert page.locator('[data-testid="pending-topic"]').count() > 0, "主题未显示待确认"

        # ---------- 03 生成中 ----------
        go()
        fill_form()
        page.get_by_role("button", name="生成方案").click()
        page.wait_for_selector('[data-testid="state-generating"]')
        page.wait_for_timeout(300)
        shot(page, "03-生成中", "提交后进入轮询，显示已查询次数 / 45")
        poll_text = page.locator('[data-testid="poll-count"]').inner_text()
        assert "/ 45" in poll_text, "轮询次数提示缺失"

        # ---------- 04 结果态 ----------
        page.wait_for_selector('[data-testid="state-result"]', timeout=20000)
        page.wait_for_timeout(500)
        shot(page, "04-结果态", "生成完成：5 个章节卡片 + 顶部固定提示")
        for kind in ("agenda", "division", "materials", "promotion", "risk"):
            assert page.locator('[data-testid="section-%s"]' % kind).count() > 0, "缺少章节 " + kind
        assert page.locator('[data-testid="plan-notice"]').is_visible(), "结果态顶部提示应按工单要求固定可见"

        # ---------- 05 错误级红标 ----------
        err_box = page.locator('[data-testid="check-division-person"]')
        assert err_box.count() > 0, "未找到 error 级问题"
        cls = err_box.get_attribute("class") or ""
        assert "plan-check--error" in cls, "error 级问题没有红色样式"
        color = page.evaluate(
            """() => {
                const el = document.querySelector('[data-testid="check-division-person"]');
                return getComputedStyle(el).borderLeftColor;
            }"""
        )
        # 红标的实际渲染色值，确认真的是红色系
        shot(page, "05-错误级红标", "error 级检查问题以红色标记挂在对应字段（%s）" % color)
        rgb = [int(x) for x in color.replace("rgb(", "").replace(")", "").split(",")[:3]]
        assert rgb[0] > 150 and rgb[0] > rgb[1] + 40 and rgb[0] > rgb[2] + 40, "红标颜色不是红色系：" + color

        # ---------- 06 失败态 ----------
        go("?scenario=failed")
        fill_form()
        page.get_by_role("button", name="生成方案").click()
        page.wait_for_selector('[data-testid="state-failed"]', timeout=20000)
        page.wait_for_timeout(400)
        shot(page, "06-失败态", "接口返回失败时展示其中文提示")
        fail_text = page.locator('[data-testid="failure-text"]').inner_text()
        assert "模型网关返回错误" in fail_text, "失败态未展示接口返回的中文提示"

        # ---------- 07 超时态 ----------
        # 场景：任务永不完成，前端应轮询 45 次后停止
        go("?scenario=timeout")
        fill_form()
        page.get_by_role("button", name="生成方案").click()
        page.wait_for_selector('[data-testid="state-generating"]')
        # 45 次 × 2 秒 ≈ 90 秒，给足余量
        page.wait_for_selector('[data-testid="state-failed"]', timeout=140000)
        page.wait_for_timeout(300)
        shot(page, "07-超时态", "轮询达到 45 次后停止并显示超时提示")
        timeout_text = page.locator('[data-testid="failure-text"]').inner_text()
        assert "生成较慢" in timeout_text, "超时提示文案不对：" + timeout_text

        # ---------- 08 分节重写 ----------
        go()
        fill_form()
        page.get_by_role("button", name="生成方案").click()
        page.wait_for_selector('[data-testid="state-result"]', timeout=20000)
        page.locator('[data-testid="rewrite-agenda"]').first.click()
        page.wait_for_selector(".t-dialog", timeout=8000)
        page.wait_for_timeout(500)
        page.get_by_placeholder("重写指令").fill("议程压缩到 60 分钟以内，保留圆桌对话")
        page.wait_for_timeout(300)
        shot(page, "08-分节重写", "章节上的「重写本节」打开指令输入框")

        browser.close()

    print("%-16s%10s  %s" % ("截图", "字节", "说明"))
    for name, note, size in results:
        print("%-16s%10d  %s" % (name, size, note))
    print("\n共 %d 张，输出目录：%s" % (len(results), OUT))
    return 0


if __name__ == "__main__":
    sys.exit(main())

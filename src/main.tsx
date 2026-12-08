import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import 'tdesign-react/es/style/index.css';
import EventPlanPage from './pages/EventPlan';
import './pages/EventPlan/style.css';

/**
 * 开发用入口
 *
 * 生产环境中本页面挂在会员空间平台工作台的 /workbench/ops/event-plan 路由下，
 * 由平台布局与路由表接管，不需要这个文件。
 */

/** 去复核的目标页：本单只负责跳转，复核页本身属于别的工单 */
function AiReviewStub() {
  const { draftId } = useParams();
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h2>AI 复核</h2>
      <p data-testid="review-draft-id">draft_id = {draftId}</p>
      <p style={{ color: '#6b7280', fontSize: 13 }}>
        本页由 S5-GW 工单实现，这里只是跳转落点，用于验证「去复核」带上了 draft_id。
      </p>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/workbench/ops/event-plan" element={<EventPlanPage />} />
        <Route path="/workbench/ai-review/:draftId" element={<AiReviewStub />} />
        <Route path="*" element={<Navigate to="/workbench/ops/event-plan" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);

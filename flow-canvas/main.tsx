import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { FlowCanvasApp } from './FlowCanvasApp';

const rootEl = document.getElementById('flow-canvas-root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <FlowCanvasApp />
    </StrictMode>
  );
}

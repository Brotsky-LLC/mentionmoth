import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { ToastProvider } from './components/ui';
import { PromptThisSpot } from './components/PromptThisSpot';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <PromptThisSpot>
        <App />
      </PromptThisSpot>
    </ToastProvider>
  </StrictMode>,
);

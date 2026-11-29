'use client';
// The signed-in app (dashboard). Mounted at /app by app/app/[[...slug]]/page.tsx; screens inside it use the URL hash (#/p/1/actions).
import { App } from './App';
import { ToastProvider } from './components/ui';
import { PromptThisSpot } from './components/PromptThisSpot';

export default function AppRoot() {
  return (
    <ToastProvider>
      <PromptThisSpot>
        <App />
      </PromptThisSpot>
    </ToastProvider>
  );
}

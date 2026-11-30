'use client';
// The signed-in app (dashboard). Mounted at /app by app/app/[[...slug]]/page.tsx; screens inside it use the URL hash (#/p/1/actions).
import { App } from './App';
import { ToastProvider } from './components/ui';
import { PromptThisSpot } from './components/PromptThisSpot';

/** `admin` comes from the server (lib/access.js); it only decides which internal tools are shown. The API enforces it too. */
export default function AppRoot({ admin = false }: { admin?: boolean }) {
  return (
    <ToastProvider>
      <PromptThisSpot admin={admin}>
        <App admin={admin} />
      </PromptThisSpot>
    </ToastProvider>
  );
}

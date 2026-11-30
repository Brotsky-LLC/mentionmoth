import {
  createLinearIssueSubmitter,
  createScreenshotUploader,
  FloatingLauncherStackProvider,
  InspectPromptPreferencesProvider,
  InspectPromptToolGate,
  type PromptThisSpotConfig,
  PromptThisSpotProvider,
} from '@brotskyllc/prompt-this-spot';
import { useMemo, type ReactNode } from 'react';
import { useToast } from './ui';

// "Prompt this spot" (point at UI → AI-agent prompt / Linear ticket), backed by this app's own endpoints:
// screenshots go to Vercel Blob when hosted (data/screenshots locally). The "Send feedback" tool is turned off.
// Prompt this spot is an admin tool (owners in MM_ADMIN_EMAILS and admins flagged at /admin).
export function PromptThisSpot({ children, admin }: { children: ReactNode; admin: boolean }) {
  const toast = useToast();
  const config = useMemo<PromptThisSpotConfig>(() => ({
    notify: (t: any) => toast({ title: t.title, description: t.description, variant: t.variant === 'destructive' ? 'destructive' : 'default' }),
    repoSlug: 'Brotsky-LLC/mentionmoth',
    uploadPromptScreenshot: createScreenshotUploader('/api/spot/screenshot'),
    promptScreenshotRetentionDays: 30,
    promptScreenshotsToggle: true,
    createLinearIssue: createLinearIssueSubmitter('/api/spot/linear-issue'),
  }), [toast]);

  return (
    <PromptThisSpotProvider config={config}>
      <InspectPromptPreferencesProvider>
        <FloatingLauncherStackProvider>
          <div data-app-push-root className="min-h-svh">{children}</div>
          <InspectPromptToolGate eligible={admin} />
        </FloatingLauncherStackProvider>
      </InspectPromptPreferencesProvider>
    </PromptThisSpotProvider>
  );
}

import {
  createLinearIssueSubmitter,
  createScreenshotUploader,
  FloatingLauncherStackProvider,
  InspectPromptPreferencesProvider,
  InspectPromptToolGate,
  type PromptThisSpotConfig,
  PromptThisSpotProvider,
  UserFeedbackToolGate,
} from '@brotskyllc/prompt-this-spot';
import { useMemo, type ReactNode } from 'react';
import { useToast } from './ui';

// "Prompt this spot" (point at UI → AI-agent prompt / Linear ticket) and "Send feedback",
// backed by this app's own endpoints: screenshots go to Vercel Blob when hosted (data/screenshots locally), feedback to Postgres.
// Prompt this spot is an admin tool (MM_ADMIN_EMAILS); Send feedback is for everyone.
export function PromptThisSpot({ children, admin }: { children: ReactNode; admin: boolean }) {
  const toast = useToast();
  const config = useMemo<PromptThisSpotConfig>(() => ({
    notify: (t: any) => toast({ title: t.title, description: t.description, variant: t.variant === 'destructive' ? 'destructive' : 'default' }),
    repoSlug: 'Brotsky-LLC/mentionmoth',
    uploadPromptScreenshot: createScreenshotUploader('/api/spot/screenshot'),
    uploadFeedbackScreenshot: createScreenshotUploader('/api/spot/screenshot'),
    promptScreenshotRetentionDays: 30,
    promptScreenshotsToggle: true,
    createLinearIssue: createLinearIssueSubmitter('/api/spot/linear-issue'),
    submitFeedback: async (submission) => {
      const res = await fetch('/api/spot/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(submission) });
      if (!res.ok) throw new Error("Couldn't save your feedback.");
    },
    feedbackCategories: [
      { value: 'bug', label: 'Broken' },
      { value: 'idea', label: 'Idea' },
      { value: 'data', label: 'Data looks wrong' },
      { value: 'confusing', label: 'Confusing' },
      { value: 'other', label: 'Other' },
    ],
  }), [toast]);

  return (
    <PromptThisSpotProvider config={config}>
      <InspectPromptPreferencesProvider>
        <FloatingLauncherStackProvider>
          <div data-app-push-root className="min-h-svh">{children}</div>
          <InspectPromptToolGate eligible={admin} />
          <UserFeedbackToolGate eligible />
        </FloatingLauncherStackProvider>
      </InspectPromptPreferencesProvider>
    </PromptThisSpotProvider>
  );
}

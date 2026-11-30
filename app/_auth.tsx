import type { ComponentProps } from 'react';
import type { SignUp } from '@clerk/nextjs';
import './_auth.css';
import { MothLogo } from '../src/components/MothLogo';

export const clerkAppearance = {
  options: { logoPlacement: 'none' },
  variables: {
    colorPrimary: 'var(--auth-accent)',
    colorPrimaryForeground: 'var(--auth-on-accent)',
    colorForeground: 'var(--auth-text)',
    colorMutedForeground: 'var(--auth-secondary)',
    colorBackground: 'var(--auth-surface)',
    colorInput: 'var(--auth-input)',
    colorInputForeground: 'var(--auth-text)',
    colorNeutral: 'var(--auth-neutral)',
    colorDanger: 'var(--auth-danger)',
    colorRing: 'var(--auth-ring)',
    borderRadius: '8px',
    fontFamily: '"Avenir Next", Avenir, system-ui, -apple-system, "Segoe UI", sans-serif',
  },
} satisfies NonNullable<ComponentProps<typeof SignUp>['appearance']>;

/** Night background with the flapping logo above Clerk's card. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mm-auth flex min-h-dvh flex-col items-center justify-center gap-8 bg-[#151220] px-4 py-12">
      <a href="https://mentionmoth.com" className="mm-flap-host" aria-label="MentionMoth home"><MothLogo tone="dark" height={40} title={null} /></a>
      {children}
    </main>
  );
}

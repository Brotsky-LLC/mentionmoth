import { MothLogo } from '../src/components/MothLogo';

export const clerkAppearance = {
  variables: {
    colorPrimary: '#6246CE',
    colorText: '#1B1729',
    colorBackground: '#FFFFFF',
    borderRadius: '8px',
    fontFamily: '"Avenir Next", Avenir, system-ui, -apple-system, "Segoe UI", sans-serif',
  },
};

/** Night background with the flapping logo above Clerk's card. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-[#151220] px-4 py-12">
      <a href="https://mentionmoth.com" className="mm-flap-host" aria-label="MentionMoth home"><MothLogo tone="dark" height={40} title={null} /></a>
      {children}
    </main>
  );
}

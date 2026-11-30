import type { Metadata, Viewport } from 'next';
import { ClerkProvider } from '@clerk/nextjs';
import '../src/styles.css';

const clerkOn = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://app.mentionmoth.com'),
  robots: { index: false, follow: false }, // the public site is mentionmoth.com
  title: { default: 'MentionMoth: know when AI recommends you', template: '%s · MentionMoth' },
  description: 'MentionMoth asks ChatGPT, Claude, Gemini, Perplexity and more the questions your buyers ask, then shows how often each answer mentions your brand, recommends it, or cites your site.',
  icons: { icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/brand/04-App-Badge.svg', type: 'image/svg+xml' }], apple: '/apple-touch-icon.png' },
  openGraph: {
    type: 'website', siteName: 'MentionMoth', title: 'MentionMoth: know when AI recommends you',
    description: 'Track the questions your buyers ask. See how often AI answers mention your brand, recommend it, or cite your site.',
    // images: app/opengraph-image.tsx (and app/r/[token]/opengraph-image.tsx for shared reports)
  },
  twitter: { card: 'summary_large_image' },
};
export const viewport: Viewport = { themeColor: '#151220' };

const THEME_SCRIPT = `try{var t=localStorage.getItem('mm-theme');var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Apply the saved theme before first paint (src/components/ThemeToggle.tsx). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{clerkOn ? <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up">{children}</ClerkProvider> : children}</body>
    </html>
  );
}

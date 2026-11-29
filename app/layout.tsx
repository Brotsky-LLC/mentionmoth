import type { Metadata, Viewport } from 'next';
import '../src/styles.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://mentionmoth.com'),
  title: { default: 'MentionMoth: know when AI recommends you', template: '%s · MentionMoth' },
  description: 'MentionMoth asks ChatGPT, Claude, Gemini, Perplexity and more the questions your buyers ask, then shows how often each answer mentions your brand, recommends it, or cites your site.',
  icons: { icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/brand/04-App-Badge.svg', type: 'image/svg+xml' }], apple: '/apple-touch-icon.png' },
  openGraph: {
    type: 'website', siteName: 'MentionMoth', title: 'MentionMoth: know when AI recommends you',
    description: 'Track the questions your buyers ask. See how often AI answers mention your brand, recommend it, or cite your site.',
    images: [{ url: '/brand/og.png', width: 1200, height: 630 }],
  },
  twitter: { card: 'summary_large_image' },
};
export const viewport: Viewport = { themeColor: '#151220' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}

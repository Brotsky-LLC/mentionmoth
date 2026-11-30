// Next.js 16 proxy (formerly middleware): every page and API call needs a Clerk session, except the sign-in pages.
// Without Clerk keys (your localhost) the app runs in local mode and nothing is gated.
import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';

const clerkOn = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
// Pages and API routes also check access themselves (lib/currentAccess.ts); this only sends signed-out visitors to sign-in.
const isPublic = (path: string) => /^\/(sign-in|sign-up)(\/|$)/.test(path) || path === '/api/health';

const gated = clerkMiddleware(async (auth, req) => {
  if (isPublic(req.nextUrl.pathname)) return;
  const { userId, redirectToSignIn } = await auth();
  if (userId) return;
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'Sign in to use MentionMoth.' }, { status: 401 });
  return redirectToSignIn({ returnBackUrl: req.url });
}, { signInUrl: '/sign-in', signUpUrl: '/sign-up' }); // our branded pages, not Clerk's hosted accounts.* portal

export default clerkOn ? gated : () => NextResponse.next();

export const config = {
  matcher: [
    // everything except Next internals and static files
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|txt)).*)',
    '/(api|trpc)(.*)',
  ],
};

import { redirect } from 'next/navigation';

// app.mentionmoth.com opens straight into the app (sign-in first, via proxy.ts). The marketing site is mentionmoth.com.
export default function Root() {
  redirect('/app');
}

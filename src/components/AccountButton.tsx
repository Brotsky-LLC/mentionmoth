'use client';
// Signed-in user menu (Clerk). Hidden in local mode (no Clerk keys).
import { UserButton } from '@clerk/nextjs';

export function AccountButton() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) return null;
  return (
    <div className="flex items-center gap-2 px-2 pt-2 text-sm group-data-[collapsible=icon]:px-0">
      <UserButton showName appearance={{ variables: { colorPrimary: '#6246CE' }, elements: { userButtonBox: 'flex-row-reverse' } }} />
    </div>
  );
}

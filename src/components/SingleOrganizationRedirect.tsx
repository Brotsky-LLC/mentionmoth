'use client';

import { useEffect, useState, type ReactNode } from 'react';

/**
 * Someone in exactly one organization has nothing to choose on the main dashboard,
 * so send them straight to that organization. A hash route (#/settings, an old
 * #/p/… alert link) is a deep link the server can't see: keep the app for those.
 */
export function SingleOrganizationRedirect({ href, children }: { href: string; children: ReactNode }) {
  const [stay, setStay] = useState(false);
  useEffect(() => {
    if (location.hash.length > 1) setStay(true);
    else location.replace(href);
  }, [href]);
  return stay ? <>{children}</> : null;
}

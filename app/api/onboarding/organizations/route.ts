import { organizationSession } from '../../../../lib/organizationSession';
import { handleOnboardingOrganization } from '../../../../lib/onboardingOrganization';

export const dynamic = 'force-dynamic';

export function POST(req: Request) {
  return handleOnboardingOrganization(req, () => organizationSession({ fresh: true }));
}

import type { ResolvedProviderRetryPolicy } from '../provider/retryPolicy.js';
import { contributionRetryPolicyKey } from '../contrib/contributionServices.js';
import type {
  ContributionApplyContext,
  HadamardRuntimeContribution,
} from '../contrib/contributionHost.js';

export function createRequestRetryPolicyContribution(
  policy: ResolvedProviderRetryPolicy | undefined,
): HadamardRuntimeContribution {
  return {
    id: 'hadamard.request-retry-policy',
    async apply(ctx: ContributionApplyContext) {
      ctx.services.register(contributionRetryPolicyKey, policy);
      return () => { ctx.services.unregister(contributionRetryPolicyKey); };
    },
  };
}

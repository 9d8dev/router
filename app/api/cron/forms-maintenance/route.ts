import { configuredCronSecret, cronAuthorizationMatches } from "@/lib/cron/authorize";
import { pruneFormRateBuckets } from "@/lib/forms/rate-limit";
import { retryPendingUsageNotifications } from "@/lib/forms/usage-notifications";
import { retryPendingPublishedFormInvalidations } from "@/lib/forms/cache";

export async function GET(request: Request) {
  const cronSecret = configuredCronSecret(process.env.CRON_SECRET);
  if (!cronSecret) {
    return new Response("Maintenance is not configured", { status: 503 });
  }
  if (!cronAuthorizationMatches(request.headers.get("authorization"), cronSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const [prunedRateBuckets, usageNotifications, cacheInvalidations] = await Promise.all([
    pruneFormRateBuckets(),
    retryPendingUsageNotifications(),
    retryPendingPublishedFormInvalidations(),
  ]);
  return Response.json({
    success: true,
    prunedRateBuckets,
    usageNotifications,
    cacheInvalidations,
  });
}

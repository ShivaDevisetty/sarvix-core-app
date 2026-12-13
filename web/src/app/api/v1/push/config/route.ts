import { authedRoute } from "@/modules/auth/server/route";
import { fcmConfig, webPushConfig } from "@/modules/notifications/server/push";

export const GET = authedRoute(async () => ({
  webPushPublicKey: webPushConfig()?.publicKey ?? null,
  fcmEnabled: Boolean(fcmConfig()),
}));

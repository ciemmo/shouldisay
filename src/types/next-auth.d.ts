import type { SubscriptionStatus } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      subscriptionStatus: SubscriptionStatus;
      emailVerified: boolean;
    } & DefaultSession["user"];
    deviceFingerprint?: string;
    deviceBrowser?: string;
    deviceOs?: string;
    deviceType?: string;
    deviceIp?: string;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    id?: string;
    subscriptionStatus?: SubscriptionStatus;
    emailVerified?: boolean;
    email?: string;
    name?: string;
    image?: string;
    accessToken?: string;
    provider?: string;
    deviceFingerprint?: string;
    deviceBrowser?: string;
    deviceOs?: string;
    deviceType?: string;
    deviceIp?: string;
  }
}

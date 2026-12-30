// sentry.client.config.ts
import * as Sentry from "@sentry/nextjs";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;

const sentryOptions = {
  dsn: SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
  enabled: !!SENTRY_DSN,
  // Send default PII (e.g., IP address, user ID, etc.)
  sendDefaultPii: true,
  // Before sending an event, you can scrub sensitive data
  beforeSend(event: unknown, hint: unknown) {
    // Remove sensitive data from breadcrumbs and events
    const evt = event as { request?: { headers?: Record<string, string> } };
    if (evt.request) {
      evt.request.headers = evt.request.headers || {};
      delete evt.request.headers.cookie;
      delete evt.request.headers.authorization;
    }
    return event;
  },
} as unknown as Parameters<typeof Sentry.init>[0];

export default Sentry.init(sentryOptions);

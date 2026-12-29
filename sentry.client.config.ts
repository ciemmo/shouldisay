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
  beforeSend(event: any, hint: any) {
    // Remove sensitive data from breadcrumbs and events
    if (event.request) {
      event.request.headers = event.request.headers || {};
      delete event.request.headers.cookie;
      delete event.request.headers.authorization;
    }
    return event;
  },
} as any;

export default Sentry.init(sentryOptions);

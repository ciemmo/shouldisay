export const locales = ["en", "es", "fr", "de", "ja", "zh"] as const;
export const defaultLocale = "en" as const;

export const i18n = {
  locales,
  defaultLocale,
  localeDetection: true,
  pathnames: {
    "/": "/",
    "/login": "/login",
    "/register": "/register",
    "/verify-email": "/verify-email",
    "/dashboard": "/dashboard",
    "/dashboard/analyze": "/dashboard/analyze",
    "/dashboard/history": "/dashboard/history",
    "/dashboard/billing": "/dashboard/billing",
    "/dashboard/profile": "/dashboard/profile",
    "/dashboard/settings": "/dashboard/settings",
  },
};

export default i18n;

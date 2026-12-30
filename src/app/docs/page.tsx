// src/app/docs/page.tsx
// Swagger UI documentation page for the ShouldISay API

"use client";

import { useEffect, useRef } from "react";

export default function DocsPage() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof window === "undefined") return;

    // Load Swagger UI CSS
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href =
      "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.9.0/swagger-ui.css";
    document.head.appendChild(link);

    // Load Swagger UI JS
    const script = document.createElement("script");
    script.src =
      "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.9.0/swagger-ui-bundle.js";
    script.onload = () => {
      const ui = (window as unknown as { SwaggerUIBundle?: (options: Record<string, unknown>) => void }).SwaggerUIBundle;
      if (ui) {
        ui({
          dom_node: container,
          url: "/api/openapi",
          dom_id: "#swagger-ui",
          deepLinking: true,
          displayOperationId: true,
          displayRequestDuration: true,
          filter: true,
          tryItOutEnabled: true,
          requestInterceptor: (req: unknown) => {
            // Add auth token if available from localStorage or cookies
            // The browser will send session cookies automatically
            return req;
          },
          responseInterceptor: (res: unknown) => {
            return res;
          },
        });
      }
    };
    document.head.appendChild(script);

    return () => {
      document.head.removeChild(link);
      document.head.removeChild(script);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-100">
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">
            ShouldISay API Documentation
          </h1>
          <p className="text-slate-400">
            Interactive API reference for tone analysis. Use the &quot;Try it out&quot; buttons
            to test endpoints directly from your browser.
          </p>
        </div>

        <div className="bg-slate-900 rounded-xl border border-slate-700 shadow-lg h-[80vh]">
          <div ref={containerRef} id="swagger-ui" />
        </div>

        <div className="mt-6 text-slate-500 text-sm">
          <p>
            Authentication:{" "}
            <span className="text-slate-300">
              Session cookies are sent automatically. For API keys, use the &quot;Authorize&quot;
              button with `Bearer sk_live_...` or set the `X-API-Key` header.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

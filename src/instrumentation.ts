// Server startup instrumentation - runs once when Next.js server starts
// Used for preloading ML models, initializing connections, etc.

// import { preloadModels } from "@/lib/ml/models/registry";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    console.log("[Startup] Initializing server...");

    // Preload ML models in background (non-blocking)
    // This warms up the model cache so first API requests are fast
    // preloadModels()
    //   .then(() => {
    //     console.log("[Startup] ML models preloaded successfully");
    //   })
    //   .catch((error) => {
    //     console.warn("[Startup] ML model preload failed (will load on-demand):", error);
    //   });

    console.log("[Startup] Server initialization complete");
  }
}
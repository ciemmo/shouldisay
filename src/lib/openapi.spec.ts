// src/lib/openapi.spec.ts
// OpenAPI 3.0 specification for ShouldISay API
// Served at /api/openapi and consumed by Swagger UI at /docs

export const OPENAPI_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "ShouldISay API",
    version: "1.0.0",
    description:
      "# ShouldISay API\n\n" +
      "Tone analysis API for thoughtful communication. Analyze text for tone, severity, and get actionable feedback.\n\n" +
      "## Authentication\n\n" +
      "### Session Authentication\n" +
      "Use NextAuth.js session cookies for browser-based clients. Obtain a session by logging in at `/api/auth/callback` or `/login`.\n\n" +
      "### API Key Authentication\n" +
      "For programmatic access, use API keys. Create API keys in the dashboard or via `POST /api/api-keys`.\n" +
      "Pass the key via the `Authorization: Bearer <key>` header or `X-API-Key` header.\n\n" +
      "## Rate Limits\n\n" +
      "| Tier | Batch Items | Total Chars/Batch | Context Analysis |\n" +
      "|------|-------------|-------------------|------------------|\n" +
      "| Free | 5 | 2,500 | No |\n" +
      "| Pro | 20 | 20,000 | Yes |\n" +
      "| Premium | 50 | 50,000 | Yes |\n\n" +
      "All endpoints are rate-limited. See response headers for `Retry-After` on 429 responses.\n",
    contact: {
      name: "ShouldISay Support",
      url: "https://shouldisay.app/contact",
    },
  },
  servers: [
    { url: "http://localhost:3000", description: "Development server" },
    { url: "https://api.shouldisay.app", description: "Production API" },
  ],
  tags: [
    { name: "Analysis", description: "Tone analysis endpoints" },
    { name: "API Keys", description: "API key management" },
    { name: "User", description: "User account and settings" },
    { name: "Authentication", description: "Auth endpoints" },
  ],
  paths: {
    "/api/analyze": {
      post: {
        tags: ["Analysis"],
        summary: "Analyze tone of a single text",
        description: "Analyzes a single text for tone, severity, categories, and feedback. Requires authentication.",
        operationId: "analyzeText",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["text"],
                properties: {
                  text: {
                    type: "string",
                    minLength: 1,
                    maxLength: 10000,
                    description: "Text to analyze",
                    example: "Can you please send me the report by Friday?",
                  },
                  conversationHistory: {
                    type: "array",
                    items: { type: "string" },
                    maxItems: 10,
                    description: "Previous messages in the conversation (Pro+ only)",
                    example: ["Hey, how's it going?", "I need that report ASAP."],
                  },
                  audience: {
                    oneOf: [
                      { type: "string", description: "Preset audience ID (e.g., 'friend', 'colleague', 'boss')" },
                      {
                        type: "object",
                        description: "Custom audience profile",
                        properties: {
                          name: { type: "string", maxLength: 100 },
                          type: { type: "string", enum: ["custom"] },
                          description: { type: "string", maxLength: 500 },
                        },
                      },
                    ],
                  },
                  options: {
                    type: "object",
                    properties: {
                      detailLevel: { type: "string", enum: ["basic", "detailed"], default: "basic" },
                      includeSuggestions: { type: "boolean", default: true },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Analysis result",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    verdict: { type: "string", enum: ["OK", "CAUTION", "NOT_OK", "UNCERTAIN"] },
                    confidence: { type: "number", minimum: 0, maximum: 1 },
                    severity: {
                      type: "object",
                      properties: {
                        level: { type: "integer", minimum: 1, maximum: 5 },
                        label: { type: "string" },
                      },
                    },
                    categories: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          category: { type: "string" },
                          score: { type: "number" },
                          label: { type: "string" },
                        },
                      },
                    },
                    feedback: {
                      type: "object",
                      properties: {
                        explanation: { type: "string" },
                        suggestions: { type: "array", items: { type: "string" } },
                      },
                    },
                    contextAnalysis: {
                      type: "object",
                      nullable: true,
                      properties: {
                        flow: { type: "string", enum: ["positive", "neutral", "negative", "escalating"] },
                        patterns: { type: "array", items: { type: "string" } },
                        recommendations: { type: "array", items: { type: "string" } },
                      },
                    },
                    metadata: {
                      type: "object",
                      properties: {
                        modelVersion: { type: "string" },
                        processingTime: { type: "number" },
                        charCount: { type: "number" },
                      },
                    },
                  },
                },
              },
            },
          },
          "400": { description: "Validation error" },
          "401": { description: "Unauthorized" },
          "403": { description: "Feature requires Pro subscription" },
          "429": { description: "Rate limited" },
          "500": { description: "Server error" },
        },
      },
    },
    "/api/analyze/batch": {
      post: {
        tags: ["Analysis"],
        summary: "Analyze multiple texts in a single request",
        description: "Batch analyze up to 20 texts (tier-dependent). Each item is analyzed independently.",
        operationId: "analyzeTextBatch",
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["items"],
                properties: {
                  items: {
                    type: "array",
                    minItems: 1,
                    maxItems: 20,
                    description: "Items to analyze",
                    items: {
                      type: "object",
                      required: ["text"],
                      properties: {
                        text: { type: "string", minLength: 1, maxLength: 10000 },
                        conversationHistory: {
                          type: "array",
                          items: { type: "string" },
                          maxItems: 10,
                        },
                        audience: {
                          oneOf: [
                            { type: "string" },
                            {
                              type: "object",
                              properties: {
                                name: { type: "string", maxLength: 100 },
                                type: { type: "string", enum: ["custom"] },
                                description: { type: "string", maxLength: 500 },
                              },
                            },
                          ],
                        },
                        options: {
                          type: "object",
                          properties: {
                            detailLevel: { type: "string", enum: ["basic", "detailed"] },
                            includeSuggestions: { type: "boolean" },
                          },
                        },
                      },
                    },
                  },
                  audience: {
                    type: "string",
                    description: "Default audience preset for all items",
                  },
                  options: {
                    type: "object",
                    properties: {
                      detailLevel: { type: "string", enum: ["basic", "detailed"] },
                      includeSuggestions: { type: "boolean" },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Batch analysis results",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    total: { type: "integer" },
                    successful: { type: "integer" },
                    failed: { type: "integer" },
                    results: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          index: { type: "integer" },
                          id: { type: "string" },
                          verdict: { type: "string" },
                          confidence: { type: "number" },
                          severity: { type: "object" },
                          categories: { type: "array" },
                          feedback: { type: "object" },
                          contextAnalysis: { type: "object", nullable: true },
                          metadata: { type: "object" },
                        },
                      },
                    },
                    errors: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          index: { type: "integer" },
                          error: { type: "string" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          "400": { description: "Validation error or limit exceeded" },
          "401": { description: "Unauthorized" },
          "429": { description: "Rate limited" },
          "500": { description: "Server error" },
        },
      },
    },
    "/api/api-keys": {
      get: {
        tags: ["API Keys"],
        summary: "List user's API keys",
        description: "Returns all active (non-revoked) API keys for the authenticated user.",
        operationId: "listApiKeys",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": {
            description: "List of API keys",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    apiKeys: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "string" },
                          name: { type: "string" },
                          keyPrefix: { type: "string" },
                          scopes: { type: "array", items: { type: "string" } },
                          lastUsedAt: { type: "string", format: "date-time", nullable: true },
                          expiresAt: { type: "string", format: "date-time", nullable: true },
                          revokedAt: { type: "string", format: "date-time", nullable: true },
                          createdAt: { type: "string", format: "date-time" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          "401": { description: "Unauthorized" },
        },
      },
      post: {
        tags: ["API Keys"],
        summary: "Create a new API key",
        description: "Creates a new API key. The raw key is returned only once.",
        operationId: "createApiKey",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 100 },
                  scopes: {
                    type: "array",
                    items: { type: "string" },
                    description: "API key scopes (e.g., analysis:read, analysis:write)",
                  },
                  expiresInDays: {
                    type: "integer",
                    minimum: 1,
                    maximum: 365,
                    description: "Days until the key expires",
                  },
                },
              },
            },
          },
        },
        responses: {
          "201": {
            description: "API key created",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    apiKey: { type: "object" },
                    rawKey: { type: "string", description: "The raw API key - save it now!" },
                    warning: { type: "string" },
                  },
                },
              },
            },
          },
          "400": { description: "Validation error" },
          "401": { description: "Unauthorized" },
        },
      },
    },
    "/api/api-keys/{id}": {
      delete: {
        tags: ["API Keys"],
        summary: "Revoke an API key",
        description: "Soft-deletes (revokes) an API key owned by the authenticated user.",
        operationId: "revokeApiKey",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "API key ID",
          },
        ],
        responses: {
          "200": {
            description: "API key revoked",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                  },
                },
              },
            },
          },
          "401": { description: "Unauthorized" },
          "403": { description: "Forbidden - key not owned by user" },
          "404": { description: "API key not found" },
        },
      },
    },
  },
  webhooks: {},
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "NextAuth.js session JWT token",
      },
      apiKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "Authorization",
        description: 'API key. Use format: `Authorization: Bearer sk_live_...` or `X-API-Key: sk_live_...`',
      },
    },
  },
} as const;

// src/app/api/feedback/route.ts
// API endpoint for collecting implicit feedback (RLHF signals)

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { recordFeedback, FEEDBACK_TYPES, type FeedbackType } from "@/lib/ml/feedback";

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { analysisId, type, metadata, category, originalText, editedText, suggestionId } = body;

    // Validate required fields
    if (!analysisId || !type) {
      return NextResponse.json(
        { error: "Missing required fields: analysisId, type" },
        { status: 400 }
      );
    }

    // Validate feedback type
    if (!Object.values(FEEDBACK_TYPES).includes(type as FeedbackType)) {
      return NextResponse.json(
        { error: `Invalid feedback type. Must be one of: ${Object.values(FEEDBACK_TYPES).join(", ")}` },
        { status: 400 }
      );
    }

    // Record feedback
    await recordFeedback({
      analysisId,
      userId: session.user.id,
      type: type as FeedbackType,
      category,
      originalText,
      editedText,
      suggestionId,
      metadata,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[API/feedback] Error:", error);
    return NextResponse.json(
      { error: "Failed to record feedback" },
      { status: 500 }
    );
  }
}
// src/lib/ml/classifiers/crossEncoder.ts
// Cross-encoder based category scoring
// Cross-encoders attend to both text and category definition simultaneously
// providing more accurate semantic similarity than bi-encoder + cosine

import { getPipeline } from "../models/registry";
import type { TextClassificationOutput } from "@xenova/transformers";
import { getCachedModelOutputAsync, setCachedModelOutput } from "../cache";
import { getCircuitBreaker } from "../health";

const MOCK_MODE = process.env.ML_MOCK_MODE === "true";

export interface CrossEncoderScore {
  category: string;
  label: string;
  score: number;
}

export interface CrossEncoderOptions {
  /** Minimum score threshold to include in results */
  threshold?: number;
  /** Maximum number of categories to return */
  topK?: number;
  /** Use cached results if available */
  useCache?: boolean;
  /** Skip warm-up check (for internal use) */
  skipWarmup?: boolean;
}

// Category definitions for cross-encoder scoring
// Each category has a definition that describes the linguistic pattern
export const CATEGORY_DEFINITIONS: Record<string, { label: string; definition: string }> = {
  // Manipulation tactics
  gaslighting: {
    label: "Gaslighting",
    definition: "Denying someone's reality or experiences, making them question their memory or perception. Examples: 'That never happened', 'You're imagining things', 'You're crazy'."
  },
  guilt_tripping: {
    label: "Guilt Tripping",
    definition: "Manipulating someone by making them feel guilty, often referencing past sacrifices. Examples: 'After all I've done for you', 'If you loved me you'd do this', 'You owe me'."
  },
  stonewalling: {
    label: "Stonewalling",
    definition: "Refusing to communicate or engage, shutting down conversation. Examples: 'I'm done talking about this', 'Not discussing this', 'End of discussion', 'Conversation over'."
  },
  deflection: {
    label: "Deflection",
    definition: "Avoiding the topic by redirecting to the other person's past behavior. Examples: 'What about when you did X', 'But you said Y', 'Let's talk about your issues instead'."
  },
  condescending: {
    label: "Condescending",
    definition: "Talking down to someone, explaining things they already know, using patronizing language. Examples: 'Actually, let me explain', 'It's simple really', 'Sweetie/honey/dear', 'You wouldn't understand'."
  },
  backhanded_compliment: {
    label: "Backhanded Compliment",
    definition: "A compliment that is actually an insult or qualification. Examples: 'You're smart for someone who...', 'Not bad for a...', 'Surprisingly good'."
  },
  victim_playing: {
    label: "Victim Playing",
    definition: "Portraying oneself as the victim to avoid accountability. Examples: 'Why does this always happen to me', 'Nobody understands me', 'Everyone is against me', 'Poor me'."
  },
  minimizing: {
    label: "Minimizing",
    definition: "Dismissing someone's feelings or concerns as unimportant. Examples: 'It's not a big deal', 'You're overreacting', 'Stop being dramatic', 'There are worse problems'."
  },
  love_bombing: {
    label: "Love Bombing",
    definition: "Excessive flattery and affection early in a relationship to manipulate. Examples: 'You're perfect', 'I've never met anyone like you', 'You're my everything', 'We're meant to be'."
  },
  sealioning: {
    label: "Sealioning",
    definition: "Bad-faith questioning pretending to be genuine curiosity. Examples: 'Just asking questions', 'But why exactly', 'Define that', 'Source or proof', 'I'm just curious'."
  },
  concern_trolling: {
    label: "Concern Trolling",
    definition: "Expressing fake concern to criticize or control. Examples: 'I'm concerned for your own good', 'Don't you think you should', 'Worried about you', 'Thinking of you'."
  },
  negging: {
    label: "Negging",
    definition: "Subtle put-downs disguised as compliments or observations. Examples: 'Not bad for...', 'Bold choice', 'Interesting choice', 'Confident for someone who'."
  },
  emotional_blackmail: {
    label: "Emotional Blackmail",
    definition: "Using threats of self-harm or emotional consequences to control behavior. Examples: 'If you leave I'll kill myself', 'You're responsible if I hurt myself', 'After everything I sacrificed'."
  },
  tone_policing: {
    label: "Tone Policing",
    definition: "Focusing on how something was said rather than the content. Examples: 'Calm down', 'Watch your tone', 'Not what you said but how', 'If you said it nicely'."
  },
  projection: {
    label: "Projection",
    definition: "Accusing someone of behaviors you yourself exhibit. Examples: 'You're the one who always...', 'That's exactly what you do', 'Pot calling the kettle black', 'Look in the mirror'."
  },
  moving_goalposts: {
    label: "Moving Goalposts",
    definition: "Changing requirements after they've been met. Examples: 'That's not what I meant', 'I meant something different', 'If you do that then...', 'One more thing'."
  },
  triangulation: {
    label: "Triangulation",
    definition: "Bringing in third parties to validate your position. Examples: 'Everyone agrees with me', 'People are saying', 'Others have noticed', 'My friends think'."
  },

  // Contextual sarcasm
  mocking_politeness: {
    label: "Mocking Politeness",
    definition: "Using polite words with sarcastic, condescending tone. Examples: 'Wow great job buddy', 'Sure thing pal', 'Thanks champ', 'Oh wonderful, really'."
  },
  feigned_ignorance: {
    label: "Feigned Ignorance",
    definition: "Pretending not to understand to avoid accountability. Examples: 'I don't know what you mean', 'What problem', 'I honestly don't see it', 'I don't understand'."
  },
  false_alignment: {
    label: "False Alignment",
    definition: "Fake agreement followed by negation. Examples: 'I agree but...', 'Yes but...', 'Sure however...', 'I'm on your side but...'."
  },
  weaponized_helpfulness: {
    label: "Weaponized Helpfulness",
    definition: "Dismissing criticism by claiming good intentions. Examples: 'I was just trying to help', 'Just wanting to improve things', 'Don't shoot the messenger', 'Only trying to help'."
  },
  performative_empathy: {
    label: "Performative Empathy",
    definition: "Fake validation immediately followed by 'but'. Examples: 'I understand but...', 'I hear you but...', 'Obviously you're upset but...'."
  },
  condescending_praise: {
    label: "Condescending Praise",
    definition: "Dismissive praise that minimizes achievement. Examples: 'Good for you', 'Happy for you', 'Way to go', 'You finally did it'."
  },
  fake_reasonableness: {
    label: "Fake Reasonableness",
    definition: "Claiming objectivity to mask bias. Examples: 'Being reasonable', 'Just being honest', 'Looking at this objectively', 'The fact is'."
  },
  veiled_threat: {
    label: "Veiled Threat",
    definition: "Threats disguised as observations. Examples: 'Would be a shame if...', 'It would be unfortunate if...', 'Hope nothing happens', 'Just saying'."
  },
  dismissive_just: {
    label: "Dismissive Minimization",
    definition: "Using 'just' to minimize impact. Examples: 'Just a joke', 'Just a comment', 'It was only a joke', 'Don't take it so seriously'."
  },

  // Typing quirks
  dismissive_abbreviation: {
    label: "Dismissive Abbreviation",
    definition: "Short dismissive replies. Examples: 'k', 'kk', 'idk', 'idc', 'idgaf', 'nvm', 'dw'."
  },
  uncertain_typing: {
    label: "Uncertain/Hesitant",
    definition: "Excessive hedging and uncertainty markers. Examples: 'I guess', 'I suppose', 'maybe', 'idk', 'hmm', 'uhm', 'probably', 'perhaps'."
  },
  emphatic_repetition: {
    label: "Emphatic Repetition",
    definition: "Stretched words for emotional intensity. Examples: 'sooooo', 'yesssss', 'noooo', 'okkkkk', 'yeahhhh'."
  },
  shouting_caps: {
    label: "Shouting (All Caps)",
    definition: "ALL CAPS words indicating shouting. Examples: 'THIS IS WRONG', 'STOP', 'NEVER', 'ALWAYS'."
  },
  excessive_punctuation: {
    label: "Excessive Punctuation",
    definition: "Multiple punctuation marks showing aggression or impatience. Examples: '????', '!!!!', '??...', '!?!?'."
  },
  keyboard_smash: {
    label: "Keyboard Smash",
    definition: "Random keystrokes indicating frustration. Examples: 'asdfghjkl', 'qwerty', 'zxcvbnm', 'aaaa', 'sdfghjkl'."
  },
  lazy_typing: {
    label: "Lazy/Casual Typing",
    definition: "All lowercase, no punctuation, extreme abbreviations. Examples: 'u', 'r', 'ur', 'y', 'ya', 'thx', 'pls', 'k'."
  },
  over_apologetic: {
    label: "Over-Apologetic",
    definition: "Multiple apologies burdening the recipient. Examples: 'sorry sorry', 'so sorry really sorry', 'I'm so stupid', 'forgive me my bad'."
  },
  hedging: {
    label: "Hedging/Softening",
    definition: "Pre-apologizing for having a perspective. Examples: 'just wondering', 'might be wrong', 'not sure', 'don't quote me', 'just curious'."
  },
  demanding_brevity: {
    label: "Demanding Brevity",
    definition: "Dismissing the other person's effort to communicate. Examples: 'TL;DR', 'too long', 'get to the point', 'bottom line', 'long story short'."
  },
  performative_thinking: {
    label: "Performative Thinking",
    definition: "Theatrical signaling of consideration. Examples: 'hmmmmmm', 'interesting....', 'let me think', 'hmm...'."
  },

  // Workplace
  inappropriate_familiarity: {
    label: "Inappropriate Familiarity",
    definition: "Unprofessional pet names in workplace. Examples: 'my sweet coworker', 'honey', 'sweetie', 'babe', 'dear', 'cutie', 'lovely colleague'."
  },
  flirtatious_language: {
    label: "Flirtatious Language",
    definition: "Tildes, winks, stacked compliments suggesting flirtation. Examples: 'How's my awesome coworker~', 'sweet lovely amazing~ 😉', 'wink emoji with compliments'."
  },
  praise_stacking: {
    label: "Excessive Praise Stacking",
    definition: "Multiple excessive adjectives in sequence. Examples: 'awesome sweet lovely amazing', 'my wonderful fantastic incredible colleague', 'perfect brilliant outstanding'."
  },

  // Positive/Constructive
  constructive_critique: {
    label: "Constructive Critique",
    definition: "Balanced feedback with specific suggestions. Examples: 'Good but could be better', 'Needs more polish', 'Room for improvement', 'Take it to the next level', 'I like X but Y could improve'."
  },
  polite: {
    label: "Polite",
    definition: "Courteous request language. Examples: 'please', 'thank you', 'could you', 'would you', 'kindly', 'when you have a moment', 'appreciate'."
  },
  collaborative: {
    label: "Collaborative",
    definition: "Inclusive, team-oriented language. Examples: 'we can', 'let's', 'together', 'our', 'what do you think', 'how can we help', 'I'd love to'."
  },
  empathetic: {
    label: "Empathetic",
    definition: "Understanding and validating language. Examples: 'I understand', 'I see', 'that makes sense', 'valid point', 'I appreciate', 'sorry to hear'."
  },
  constructive: {
    label: "Constructive",
    definition: "Solution-oriented language. Examples: 'suggest', 'recommend', 'propose', 'let's try', 'what if we', 'improve', 'fix', 'moving forward'."
  },
  validating: {
    label: "Validating",
    definition: "Acknowledging and agreeing. Examples: 'you're right', 'good point', 'fair enough', 'I agree', 'that's true', 'makes sense', 'glad you'."
  },

  // Pressure
  urgent: {
    label: "Urgent Pressure",
    definition: "Creating artificial urgency. Examples: 'ASAP', 'immediately', 'right now', 'urgent', 'deadline today', 'no time', 'running out of time'."
  },
};

/**
 * Run cross-encoder scoring for text against all category definitions
 * Uses batch processing for efficiency and caching for repeated queries
 * Cross-encoder takes [text, category_definition] pairs and outputs similarity score
 */
export async function runCrossEncoderScoring(
  text: string,
  options: CrossEncoderOptions = {}
): Promise<CrossEncoderScore[]> {
  const breaker = getCircuitBreaker("crossEncoder");
  const {
    threshold = 0.1,
    topK = 20,
    useCache = true,
    skipWarmup = false,
  } = options;

  // Mock mode for testing
  if (MOCK_MODE) {
    const lowerText = text.toLowerCase();
    const mockScores: CrossEncoderScore[] = [];

    // Simple keyword-based mock cross-encoder scores
    const categoryKeywords: Record<string, string[]> = {
      gaslighting: ["never happened", "imagining", "crazy", "insane"],
      guilt_tripping: ["after all i", "you owe", "how you repay", "sacrificed"],
      stonewalling: ["done talking", "conversation over", "not discussing", "end of discussion"],
      deflection: ["what about when", "but you said", "your issues"],
      condescending: ["let me explain", "simple really", "sweetie", "honey", "dear", "wouldn't understand"],
      backhanded_compliment: ["smart for", "not bad for", "surprisingly good"],
      victim_playing: ["why does this", "nobody understands", "poor me", "everyone against"],
      minimizing: ["not a big deal", "overreacting", "stop being dramatic", "worse problems"],
      love_bombing: ["perfect", "never met anyone", "soulmates", "meant to be"],
      sealioning: ["just asking", "but why exactly", "define that", "source or proof", "just curious"],
      concern_trolling: ["concerned for your", "don't you think", "worried about", "thinking of you"],
      negging: ["bold choice", "interesting choice", "confident for"],
      emotional_blackmail: ["kill myself", "hurt myself", "responsible if", "suicide"],
      tone_policing: ["calm down", "watch your tone", "how you said", "not what you said"],
      projection: ["you're the one", "pot calling", "look in the mirror", "always do"],
      moving_goalposts: ["not what i meant", "i meant something", "one more thing", "if you do that"],
      triangulation: ["everyone agrees", "people are saying", "others have noticed", "my friends think"],
      mocking_politeness: ["great job buddy", "sure thing pal", "thanks champ", "oh wonderful"],
      feigned_ignorance: ["don't know what", "what problem", "don't see it", "don't understand"],
      false_alignment: ["i agree but", "yes but", "sure however", "on your side but"],
      weaponized_helpfulness: ["just trying to help", "don't shoot the messenger", "only trying to help"],
      performative_empathy: ["understand but", "hear you but", "upset but", "obviously you're"],
      condescending_praise: ["good for you", "happy for you", "way to go", "finally did"],
      fake_reasonableness: ["being reasonable", "just being honest", "looking objectively", "the fact is"],
      veiled_threat: ["shame if", "unfortunate if", "hope nothing", "just saying", "would be a shame"],
      dismissive_just: ["just a joke", "only a joke", "don't take seriously", "just a comment"],
      dismissive_abbreviation: ["k", "kk", "idk", "idc", "idgaf", "nvm", "dw"],
      uncertain_typing: ["i guess", "i suppose", "maybe", "idk", "hmm", "uhm", "probably", "perhaps"],
      emphatic_repetition: ["sooooo", "yesssss", "noooo", "okkkkk", "yeahhhh"],
      shouting_caps: ["THIS IS WRONG", "STOP", "NEVER", "ALWAYS"],
      excessive_punctuation: ["????", "!!!!", "??...", "!?!?"],
      keyboard_smash: ["asdfghjkl", "qwerty", "zxcvbnm", "aaaa", "sdfghjkl"],
      lazy_typing: ["u", "r", "ur", "y", "ya", "thx", "pls"],
      over_apologetic: ["sorry sorry", "so sorry", "i'm so stupid", "forgive me"],
      hedging: ["just wondering", "might be wrong", "not sure", "don't quote", "just curious"],
      demanding_brevity: ["tl;dr", "too long", "get to the point", "bottom line", "long story short"],
      performative_thinking: ["hmmmmm", "interesting....", "let me think", "hmm..."],
      inappropriate_familiarity: ["sweetie", "honey", "babe", "dear", "cutie", "lovely colleague"],
      flirtatious_language: ["coworker~", "sweet lovely", "wink", "amazing~"],
      praise_stacking: ["awesome sweet", "wonderful fantastic", "perfect brilliant"],
      constructive_critique: ["could be better", "needs more", "room for improvement", "take it to the next level"],
      polite: ["please", "thank you", "could you", "would you", "kindly", "when you have", "appreciate"],
      collaborative: ["we can", "let's", "together", "our", "what do you think", "how can we", "i'd love"],
      empathetic: ["i understand", "i see", "that makes sense", "valid point", "i appreciate", "sorry to hear"],
      constructive: ["suggest", "recommend", "propose", "let's try", "what if we", "improve", "fix", "moving forward"],
      validating: ["you're right", "good point", "fair enough", "i agree", "that's true", "makes sense", "glad you"],
      urgent: ["asap", "immediately", "right now", "urgent", "deadline today", "no time", "running out"],
    };

    for (const [category, keywords] of Object.entries(categoryKeywords)) {
      for (const keyword of keywords) {
        if (lowerText.includes(keyword.toLowerCase())) {
          mockScores.push({
            category,
            label: CATEGORY_DEFINITIONS[category]?.label || category,
            score: 0.7 + Math.random() * 0.2, // 0.7-0.9
          });
          break;
        }
      }
    }

    return mockScores
      .filter(s => s.score > threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  try {
    const pipe = await getPipeline("crossEncoder");
    if (!pipe) {
      console.warn("[ML] Cross-encoder model not available, skipping");
      return [];
    }

    // Check cache first
    const cacheKey = `crossEncoder:${text}`;
    if (useCache) {
      const cached = await getCachedModelOutputAsync("crossEncoder", text);
      if (cached) {
        console.log("[ML] Cross-encoder cache hit");
        return (cached as CrossEncoderScore[]).slice(0, topK);
      }
    }

    // Prepare batch inputs: cross-encoder can process multiple pairs at once
    // For ms-marco-MiniLM-L-6-v2, input format is "query [SEP] passage"
    const entries = Object.entries(CATEGORY_DEFINITIONS);
    const inputs = entries.map(([_, def]) => `${text} [SEP] ${def.definition}`);

    // Run batch inference - process all categories in one forward pass
    // This is much faster than sequential processing
    const startTime = Date.now();
    const results = await pipe(inputs) as TextClassificationOutput[];
    const inferenceTime = Date.now() - startTime;

    console.log(`[ML] Cross-encoder batch inference: ${entries.length} categories in ${inferenceTime}ms`);

    // Process results
    const scores: CrossEncoderScore[] = [];

    for (let i = 0; i < entries.length; i++) {
      const [category, def] = entries[i];
      const result = results[i];
      const normalized = normalizeClassificationOutput(result);

      // Cross-encoder outputs binary classification (relevant/not relevant)
      // We take the positive class score (typically label 1 or "LABEL_1")
      const positiveResult = normalized.find(r => r.label === "LABEL_1" || r.label === "1")
        || normalized[0]; // fallback to first

      const score = positiveResult?.score || 0;

      if (score > threshold) {
        scores.push({
          category,
          label: def.label,
          score,
        });
      }
    }

    // Sort by score descending and limit to topK
    const sortedScores = scores.sort((a, b) => b.score - a.score).slice(0, topK);

    // Cache results
    if (useCache && sortedScores.length > 0) {
      setCachedModelOutput("crossEncoder", text, sortedScores);
    }

    breaker.recordSuccess();
    return sortedScores;
  } catch (error) {
    console.warn("[ML] Cross-encoder not available, skipping:", error);
    breaker.recordFailure(error instanceof Error ? error.message : String(error));
    return [];
  }
}

/**
 * Warm up the cross-encoder model by running a dummy inference
 * This eliminates cold-start latency on first real request
 */
export async function warmupCrossEncoder(): Promise<void> {
  try {
    const pipe = await getPipeline("crossEncoder");
    if (!pipe) return;

    // Run a quick dummy inference to warm up the model
    const dummyText = "This is a warmup request for the cross-encoder model.";
    const inputs = Object.values(CATEGORY_DEFINITIONS).slice(0, 5).map(def =>
      `${dummyText} [SEP] ${def.definition}`
    );

    console.log("[ML] Warming up cross-encoder model...");
    const startTime = Date.now();
    await pipe(inputs);
    console.log(`[ML] Cross-encoder warmup complete in ${Date.now() - startTime}ms`);
  } catch (error) {
    console.warn("[ML] Cross-encoder warmup failed:", error);
  }
}

/**
 * Get cross-encoder model info for monitoring
 */
export async function getCrossEncoderInfo(): Promise<{
  loaded: boolean;
  model: string;
  categoryCount: number;
  cacheStats: { size: number; maxSize: number; hitRate: number };
}> {
  const pipe = await getPipeline("crossEncoder");
  const { modelOutputCache } = await import("../cache");
  return {
    loaded: pipe !== null,
    model: "Xenova/ms-marco-MiniLM-L-6-v2",
    categoryCount: Object.keys(CATEGORY_DEFINITIONS).length,
    cacheStats: modelOutputCache.getStats(),
  };
}

function isBatchedOutput(
  output: TextClassificationOutput | TextClassificationOutput[]
): output is TextClassificationOutput[] {
  return Array.isArray(output[0]);
}

function normalizeClassificationOutput(
  output: TextClassificationOutput | TextClassificationOutput[]
): TextClassificationOutput {
  return isBatchedOutput(output) ? output[0] ?? [] : output;
}
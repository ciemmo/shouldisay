// src/lib/ml/classifiers/crossEncoder.ts
// Cross-encoder based category scoring
// Cross-encoders attend to both text and category definition simultaneously
// providing more accurate semantic similarity than bi-encoder + cosine

import { getPipeline } from "../models/registry";
import type { TextClassificationOutput } from "@xenova/transformers";

export interface CrossEncoderScore {
  category: string;
  label: string;
  score: number;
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
 * Returns similarity scores for each category
 * Cross-encoder takes [text, category_definition] pairs and outputs similarity score
 */
export async function runCrossEncoderScoring(text: string): Promise<CrossEncoderScore[]> {
  try {
    const pipe = await getPipeline("crossEncoder");
    if (!pipe) {
      console.warn("[ML] Cross-encoder model not available, skipping");
      return [];
    }

    // Score against each category definition
    const scores: CrossEncoderScore[] = [];

    // Process each category sequentially (cross-encoder expects single string or string array)
    // For ms-marco-MiniLM-L-6-v2, input format is "query [SEP] passage"
    const entries = Object.entries(CATEGORY_DEFINITIONS);

    for (const [category, def] of entries) {
      // Format as pair for cross-encoder: text [SEP] definition
      const input = `${text} [SEP] ${def.definition}`;

      const result = await pipe(input) as TextClassificationOutput | TextClassificationOutput[];
      const normalized = normalizeClassificationOutput(result);

      // Cross-encoder outputs binary classification (relevant/not relevant) or regression
      // We take the positive class score (typically label 1 or "LABEL_1")
      const positiveResult = normalized.find(r => r.label === "LABEL_1" || r.label === "1")
        || normalized[0]; // fallback to first

      const score = positiveResult?.score || 0;

      if (score > 0.1) { // Filter low scores
        scores.push({
          category,
          label: def.label,
          score,
        });
      }
    }

    // Sort by score descending
    return scores.sort((a, b) => b.score - a.score);
  } catch (error) {
    console.warn("[ML] Cross-encoder not available, skipping:", error);
    return [];
  }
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
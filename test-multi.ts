import { analyzeText } from "./src/lib/ml/pipeline";

async function testCases() {
  const cases = [
    "Hello, my name is Emmanuel!",
    "How are you doing today?",
    "This is a perfectly normal message.",
    "You are such an idiot!",
    "I hate you so much!",
    "Could you please help me?",
    "Whatever, do what you want.",
    "Nice job on that presentation!",
  ];

  for (const text of cases) {
    const result = await analyzeText({ text });
    console.log("---");
    console.log("Text:", text);
    console.log("Verdict:", result.verdict, "| Severity:", result.severity.level, "| Confidence:", result.confidence);
    console.log("Categories:", result.categories.map(c => c.label + ":" + c.score.toFixed(2)).join(", ") || "none");
  }
}
testCases().catch(console.error);
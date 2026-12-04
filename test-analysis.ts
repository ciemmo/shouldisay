import { analyzeText } from "./src/lib/ml/pipeline";

async function test() {
  const text = "Hello, my name is Emmanuel!";
  const result = await analyzeText({ text });
  console.log("Verdict:", result.verdict);
  console.log("Severity:", result.severity);
  console.log("Confidence:", result.confidence);
  console.log("Categories:", JSON.stringify(result.categories, null, 2));
  console.log("Feedback:", result.feedback);
}
test().catch(console.error);

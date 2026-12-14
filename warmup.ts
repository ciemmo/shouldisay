import { analyzeText } from './src/lib/ml/pipeline.js';

async function main() {
  console.log('Warming up models...');
  await analyzeText({ text: 'Hello world', conversationHistory: [] });
  console.log('Models warmed up!');
}

main().catch(console.error);
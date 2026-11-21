#!/usr/bin/env python3
"""
Test the fine-tuned DistilBERT model for tone analysis
"""

import json
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer
import numpy as np


def load_model(model_path):
    """Load fine-tuned model and tokenizer"""
    print(f"Loading model from {model_path}...")
    tokenizer = AutoTokenizer.from_pretrained(model_path)
    model = AutoModelForSequenceClassification.from_pretrained(model_path)
    model.eval()

    # Load category mapping
    with open(f"{model_path}/categories.json", 'r') as f:
        id_to_category = json.load(f)

    return model, tokenizer, id_to_category


def predict(text, model, tokenizer, id_to_category, threshold=0.5):
    """Predict tone categories for input text"""
    inputs = tokenizer(
        text,
        return_tensors="pt",
        truncation=True,
        max_length=256,
        padding=True
    )

    with torch.no_grad():
        outputs = model(**inputs)
        logits = outputs.logits
        probs = torch.sigmoid(logits).numpy()[0]

    # Get predictions above threshold
    predictions = []
    for idx, prob in enumerate(probs):
        if prob >= threshold:
            predictions.append({
                "category": id_to_category[str(idx)],
                "score": float(prob),
                "label": id_to_category[str(idx)].replace("_", " ").title()
            })

    # Sort by score descending
    predictions.sort(key=lambda x: x["score"], reverse=True)

    return predictions


def main():
    model_path = "./models/fine-tuned-distilbert-tone"

    try:
        model, tokenizer, id_to_category = load_model(model_path)
    except Exception as e:
        print(f"Error loading model: {e}")
        print("Make sure you've run the fine-tuning script first.")
        return

    # Test examples
    test_texts = [
        "You're an idiot and this is completely stupid",
        "Please thank you, could you help when you have a moment",
        "Oh great, another wonderful meeting, yeah right",
        "That never happened, you're imagining things, you're crazy",
        "After all I've done for you, if you loved me you'd do this",
        "I'm done talking about this, conversation over, end of discussion",
        "Wow great job buddy, sure thing pal, thanks champ",
        "I don't know what you mean, what problem? I honestly don't see it",
        "I agree with you, but actually that's wrong",
        "I was just trying to help, just wanting to improve things",
        "This is good, but could be better, needs more polish",
        "Let's work together, what do you think, how can we help",
        "Hey my sweet coworker, how's my lovely colleague doing today",
        "How's my awesome sweet amazing coworker~ 😉",
        "My awesome sweet lovely wonderful amazing colleague is the best",
    ]

    print("\n" + "=" * 80)
    print("FINE-TUNED MODEL PREDICTIONS")
    print("=" * 80)

    for text in test_texts:
        predictions = predict(text, model, tokenizer, id_to_category, threshold=0.3)
        print(f"\n📝 Text: {text[:80]}{'...' if len(text) > 80 else ''}")
        if predictions:
            for pred in predictions[:3]:
                print(f"   → {pred['category']}: {pred['score']:.3f}")
        else:
            print("   → No categories above threshold")


if __name__ == "__main__":
    main()
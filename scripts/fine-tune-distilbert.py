#!/usr/bin/env python3
"""
Fine-tune DistilBERT on custom tone analysis data using LoRA/QLoRA
Exports to ONNX for Transformers.js deployment
"""

import json
import os
import torch
from pathlib import Path
from datasets import Dataset
from transformers import (
    AutoModelForSequenceClassification,
    AutoTokenizer,
    Trainer,
    TrainingArguments,
    DataCollatorWithPadding,
)
from peft import LoraConfig, get_peft_model, TaskType, prepare_model_for_kbit_training
import numpy as np
from sklearn.metrics import accuracy_score, f1_score, classification_report
from sklearn.model_selection import train_test_split


# Configuration
MODEL_NAME = "distilbert-base-uncased"
OUTPUT_DIR = "./models/fine-tuned-distilbert-tone"
DATA_PATH = "./data/fine-tune/tone_dataset.jsonl"
MAX_LENGTH = 256
BATCH_SIZE = 16
LEARNING_RATE = 2e-4
NUM_EPOCHS = 5
LORA_R = 16
LORA_ALPHA = 32
LORA_DROPOUT = 0.1
USE_QLORA = False  # Set True for 4-bit quantization (requires bitsandbytes)


def load_dataset(data_path):
    """Load and prepare the dataset from JSONL"""
    texts = []
    labels = []

    with open(data_path, 'r') as f:
        for line in f:
            item = json.loads(line.strip())
            texts.append(item['text'])
            # Multi-label: convert labels list to multi-hot encoding
            labels.append(item['labels'])

    # Get unique categories
    all_categories = set()
    for label_list in labels:
        all_categories.update(label_list)
    all_categories = sorted(list(all_categories))

    print(f"Found {len(all_categories)} categories: {all_categories}")
    print(f"Total samples: {len(texts)}")

    # Convert to multi-hot encoding
    category_to_id = {cat: idx for idx, cat in enumerate(all_categories)}
    num_labels = len(all_categories)

    def encode_labels(label_list):
        encoding = [0] * num_labels
        for label in label_list:
            if label in category_to_id:
                encoding[category_to_id[label]] = 1
        return encoding

    encoded_labels = [encode_labels(l) for l in labels]

    # Split train/val
    train_texts, val_texts, train_labels, val_labels = train_test_split(
        texts, encoded_labels, test_size=0.2, random_state=42, stratify=None
    )

    return (
        Dataset.from_dict({"text": train_texts, "labels": train_labels}),
        Dataset.from_dict({"text": val_texts, "labels": val_labels}),
        category_to_id,
        all_categories
    )


def tokenize_function(examples, tokenizer, max_length):
    """Tokenize texts and convert labels to float for BCE loss"""
    tokenized = tokenizer(
        examples["text"],
        truncation=True,
        max_length=max_length,
        padding="max_length",
        return_tensors="pt"
    )
    # Convert labels to float tensor for BCEWithLogitsLoss
    if "labels" in examples:
        tokenized["labels"] = torch.tensor(examples["labels"], dtype=torch.float)
    return tokenized


def compute_metrics(eval_pred):
    """Compute metrics for multi-label classification"""
    predictions, labels = eval_pred
    predictions = torch.sigmoid(torch.tensor(predictions)).numpy()
    predictions = (predictions > 0.5).astype(int)

    # Exact match accuracy (all labels correct)
    exact_match = np.mean(np.all(predictions == labels, axis=1))

    # Per-label F1
    f1_micro = f1_score(labels, predictions, average='micro', zero_division=0)
    f1_macro = f1_score(labels, predictions, average='macro', zero_division=0)
    f1_samples = f1_score(labels, predictions, average='samples', zero_division=0)

    return {
        "exact_match": exact_match,
        "f1_micro": f1_micro,
        "f1_macro": f1_macro,
        "f1_samples": f1_samples,
    }


def main():
    print("=" * 60)
    print("Fine-tuning DistilBERT for Tone Analysis")
    print("=" * 60)

    # Load dataset
    print("\n📂 Loading dataset...")
    train_dataset, val_dataset, category_to_id, categories = load_dataset(DATA_PATH)
    num_labels = len(categories)

    # Save category mapping
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    with open(os.path.join(OUTPUT_DIR, "categories.json"), 'w') as f:
        json.dump({v: k for k, v in category_to_id.items()}, f, indent=2)

    # Load tokenizer
    print(f"\n🔤 Loading tokenizer: {MODEL_NAME}")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_NAME)

    # Tokenize datasets
    print("🔄 Tokenizing datasets...")
    train_dataset = train_dataset.map(
        lambda x: tokenize_function(x, tokenizer, MAX_LENGTH),
        batched=True
    )
    val_dataset = val_dataset.map(
        lambda x: tokenize_function(x, tokenizer, MAX_LENGTH),
        batched=True
    )

    train_dataset.set_format("torch", columns=["input_ids", "attention_mask", "labels"])
    val_dataset.set_format("torch", columns=["input_ids", "attention_mask", "labels"])

    # Load model
    print(f"\n🤖 Loading model: {MODEL_NAME}")
    if USE_QLORA:
        # Requires bitsandbytes
        model = AutoModelForSequenceClassification.from_pretrained(
            MODEL_NAME,
            num_labels=num_labels,
            problem_type="multi_label_classification",
            load_in_4bit=True,
            device_map="auto",
        )
        model = prepare_model_for_kbit_training(model)
    else:
        model = AutoModelForSequenceClassification.from_pretrained(
            MODEL_NAME,
            num_labels=num_labels,
            problem_type="multi_label_classification",
        )

    # Configure LoRA
    print("\n⚙️  Configuring LoRA...")
    lora_config = LoraConfig(
        task_type=TaskType.SEQ_CLS,
        r=LORA_R,
        lora_alpha=LORA_ALPHA,
        lora_dropout=LORA_DROPOUT,
        target_modules=["q_lin", "v_lin", "k_lin", "out_lin", "ffn.lin1", "ffn.lin2"],
        bias="none",
    )

    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    # Training arguments
    training_args = TrainingArguments(
        output_dir=OUTPUT_DIR,
        num_train_epochs=NUM_EPOCHS,
        per_device_train_batch_size=BATCH_SIZE,
        per_device_eval_batch_size=BATCH_SIZE,
        warmup_steps=100,
        learning_rate=LEARNING_RATE,
        weight_decay=0.01,
        logging_steps=10,
        eval_strategy="epoch",
        save_strategy="epoch",
        load_best_model_at_end=True,
        metric_for_best_model="f1_macro",
        greater_is_better=True,
        fp16=torch.cuda.is_available(),
        report_to="none",
        remove_unused_columns=False,
        dataloader_pin_memory=False,
    )

    # Custom data collator that preserves float labels for multi-label BCE loss
    class MultiLabelDataCollator(DataCollatorWithPadding):
        def __call__(self, features):
            # Extract labels first to preserve their type
            labels = None
            if "labels" in features[0]:
                labels = [f.pop("labels") for f in features]

            # Call parent collator for input_ids, attention_mask, etc.
            batch = super().__call__(features)

            # Restore labels as float tensor
            if labels is not None:
                # Stack labels preserving float type
                if isinstance(labels[0], torch.Tensor):
                    batch["labels"] = torch.stack(labels).float()
                else:
                    batch["labels"] = torch.tensor(labels, dtype=torch.float)

            return batch

    # Data collator
    data_collator = MultiLabelDataCollator(tokenizer=tokenizer)

    # Trainer
    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=train_dataset,
        eval_dataset=val_dataset,
        data_collator=data_collator,
        compute_metrics=compute_metrics,
    )

    # Train
    print("\n🚀 Starting training...")
    trainer.train()

    # Evaluate
    print("\n📊 Final evaluation...")
    eval_results = trainer.evaluate()
    print(f"Evaluation results: {eval_results}")

    # Save model
    print(f"\n💾 Saving model to {OUTPUT_DIR}...")
    trainer.save_model(OUTPUT_DIR)
    tokenizer.save_pretrained(OUTPUT_DIR)

    # Export to ONNX
    print("\n📦 Exporting to ONNX...")
    export_to_onnx(model, tokenizer, OUTPUT_DIR)

    print("\n✅ Fine-tuning complete!")
    print(f"Model saved to: {OUTPUT_DIR}")
    print(f"Categories: {categories}")


def export_to_onnx(model, tokenizer, output_dir):
    """Export fine-tuned model to ONNX format for Transformers.js"""
    try:
        onnx_output = os.path.join(output_dir, "onnx")
        os.makedirs(onnx_output, exist_ok=True)

        # Export using optimum CLI (newer API)
        import subprocess
        result = subprocess.run([
            "python", "-m", "optimum.exporters.onnx",
            "--model", output_dir,
            "--output", onnx_output,
            "--task", "text-classification",
            "--opset", "14",
        ], capture_output=True, text=True, timeout=300)

        if result.returncode != 0:
            print(f"⚠️  ONNX export failed: {result.stderr}")
            print("   Trying alternative export method...")
            # Fallback: try using the Python API directly
            try:
                from optimum.exporters.onnx import main_export
                main_export(
                    model_name_or_path=output_dir,
                    output=onnx_output,
                    task="text-classification",
                    opset=14,
                )
            except Exception as e2:
                print(f"⚠️  Fallback export also failed: {e2}")
                return

        # Quantize to INT8
        print("🔧 Quantizing to INT8...")
        from optimum.onnxruntime import ORTQuantizer
        from optimum.onnxruntime.configuration import AutoQuantizationConfig

        quantizer = ORTQuantizer.from_pretrained(onnx_output)
        qconfig = AutoQuantizationConfig.avx512_vnni(is_static=False, per_channel=False)
        quantizer.quantize(save_dir=onnx_output, quantization_config=qconfig)

        print(f"✅ ONNX model exported to: {onnx_output}")

    except ImportError:
        print("⚠️  Optimum not installed. Skipping ONNX export.")
        print("   Install with: pip install optimum[onnxruntime]")
    except Exception as e:
        print(f"⚠️  ONNX export failed: {e}")


if __name__ == "__main__":
    main()
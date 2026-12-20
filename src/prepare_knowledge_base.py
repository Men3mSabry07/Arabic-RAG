import pandas as pd
import re

df = pd.read_json("Data/final_cleaned_passages.jsonl", lines=True)

def preprocess_arabic(text):
    text = re.sub(r'[\u064B-\u065F\u0670ـ]', '', text)
    text = re.sub(r'[أإآ]', 'ا', text)
    text = re.sub(r'\s+', ' ', text).strip()
    return text

df["passage_text"] = df["passage_text"].apply(preprocess_arabic)

df.to_json(
    "Data/preprocessed_knowledge_base.jsonl",
    orient="records",
    lines=True,
    force_ascii=False
)

print("Total Passages:", len(df))
print("Preprocessed Knowledge Base Saved!")

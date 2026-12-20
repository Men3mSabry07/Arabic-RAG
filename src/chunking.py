from transformers import AutoTokenizer
import pandas as pd
import math

model_name = "intfloat/multilingual-e5-base"

try:
    tokenizer = AutoTokenizer.from_pretrained(
        model_name,
        local_files_only=True
    )
    print("Tokenizer Loaded Locally!")

except OSError:
    print("Tokenizer Not Found Locally. Downloading...")

    tokenizer = AutoTokenizer.from_pretrained(model_name)

    print("Tokenizer Downloaded Successfully!")

CHUNK_LIMIT = 500
CHUNK_OVERLAP = 50

df = pd.read_json(
    "Data/preprocessed_knowledge_base.jsonl",
    lines=True
)

chunks = []

for _, row in df.iterrows():

    tokens = tokenizer.encode(
        row["passage_text"],
        add_special_tokens=False
    )

    if len(tokens) <= CHUNK_LIMIT:
        parts = [tokens]

    else:
        num_chunks = math.ceil(
            (len(tokens) - CHUNK_OVERLAP) /
            (CHUNK_LIMIT - CHUNK_OVERLAP)
        )

        chunk_length = math.ceil(
            (len(tokens) + (num_chunks - 1) * CHUNK_OVERLAP) /
            num_chunks
        )

        step = chunk_length - CHUNK_OVERLAP
        parts = []

        for i in range(num_chunks):
            start = i * step
            parts.append(tokens[start:start + chunk_length])

    for part in parts:
        chunk_text = tokenizer.decode(
            part,
            skip_special_tokens=True
        ).strip()

        if chunk_text:
            chunks.append({
                "passage_id": row["passage_id"],
                "chunk_text": chunk_text
            })

chunks_df = pd.DataFrame(chunks)

chunks_df.to_json(
    "Data/chunks.jsonl",
    orient="records",
    lines=True,
    force_ascii=False
)

print("Total Passages:", len(df))
print("Total Chunks:", len(chunks))
print("Chunks Saved Successfully!")

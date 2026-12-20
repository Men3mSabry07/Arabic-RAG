import pandas as pd
import numpy as np
from sentence_transformers import SentenceTransformer

model = SentenceTransformer("intfloat/multilingual-e5-base", device="cpu")

df = pd.read_json("Data/chunks.jsonl", lines=True)

texts = ["passage: " + text for text in df["chunk_text"]]

embeddings = model.encode(
    texts,
    normalize_embeddings=True,
    show_progress_bar=True
)

np.save("Data/embeddings.npy", embeddings)

df.to_json(
    "Data/embedded_chunks.jsonl",
    orient="records",
    lines=True,
    force_ascii=False
)

print("Total Chunks:", len(df))
print("Embeddings Shape:", embeddings.shape)
print("Embeddings Saved Successfully!")

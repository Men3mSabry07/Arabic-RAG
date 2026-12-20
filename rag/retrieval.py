import numpy as np
import pandas as pd
from sentence_transformers import SentenceTransformer

chunks_df = pd.read_json("Data/embedded_chunks.jsonl", lines=True)
embeddings = np.load("Data/embeddings.npy")

passage_ids = chunks_df["passage_id"].to_numpy()
chunk_texts = chunks_df["chunk_text"].to_numpy()

model = SentenceTransformer(
    "intfloat/multilingual-e5-base",
    device="cpu"
)


def search(query, top_k=5):
    query_embedding = model.encode(
        ["query: " + query],
        normalize_embeddings=True
    )

    scores = np.dot(query_embedding, embeddings.T)[0]
    ranked_indices = np.argsort(-scores)

    results = []
    seen_passages = set()

    for index in ranked_indices:
        passage_id = passage_ids[index]

        if passage_id in seen_passages:
            continue

        seen_passages.add(passage_id)

        results.append({
            "passage_id": passage_id,
            "chunk_text": chunk_texts[index],
            "score": float(scores[index])
        })

        if len(results) == top_k:
            break

    return results

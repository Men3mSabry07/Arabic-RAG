import pandas as pd
import numpy as np
from sentence_transformers import SentenceTransformer

queries_df = pd.read_json("Data/raw.jsonl", lines=True)
chunks_df = pd.read_json("Data/embedded_chunks.jsonl", lines=True)
embeddings = np.load("Data/embeddings.npy")

available_passages = set(chunks_df["passage_id"])

queries_df = queries_df[
    queries_df["passage_id"].isin(available_passages)
].reset_index(drop=True)

print("Valid Queries:", len(queries_df))

model = SentenceTransformer(
    "intfloat/multilingual-e5-base",
    device="cpu"
)

passage_ids = chunks_df["passage_id"].values

unique_passages, passage_indices = np.unique(
    passage_ids,
    return_inverse=True
)

queries = queries_df["query"].tolist()
ground_truths = queries_df["passage_id"].tolist()

recall_1 = 0
recall_3 = 0
recall_5 = 0
reciprocal_ranks = []

batch_size = 128

for start in range(0, len(queries), batch_size):

    batch_queries = queries[start:start + batch_size]

    query_embeddings = model.encode(
        ["query: " + q for q in batch_queries],
        normalize_embeddings=True,
        show_progress_bar=False
    )

    scores = np.dot(query_embeddings, embeddings.T)

    for i, chunk_scores in enumerate(scores):

        # A passage can have several chunks, so keep the best chunk score.
        passage_scores = np.full(
            len(unique_passages),
            -np.inf
        )

        np.maximum.at(
            passage_scores,
            passage_indices,
            chunk_scores
        )

        ranked_indices = np.argsort(-passage_scores)
        ranked_passages = unique_passages[ranked_indices]

        ground_truth = ground_truths[start + i]

        rank = np.where(ranked_passages == ground_truth)[0][0] + 1

        if rank <= 1:
            recall_1 += 1

        if rank <= 3:
            recall_3 += 1

        if rank <= 5:
            recall_5 += 1

        reciprocal_ranks.append(1 / rank)

total_queries = len(queries)

print("\n========== RETRIEVAL EVALUATION ==========")
print("Total Queries:", total_queries)
print("Total Chunks:", len(chunks_df))
print("Embeddings Shape:", embeddings.shape)
print("Recall@1:", round(recall_1 / total_queries, 4))
print("Recall@3:", round(recall_3 / total_queries, 4))
print("Recall@5:", round(recall_5 / total_queries, 4))
print("MRR:", round(np.mean(reciprocal_ranks), 4))

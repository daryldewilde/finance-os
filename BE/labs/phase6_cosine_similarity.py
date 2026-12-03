"""Phase 6 Part A: Plain-Python Cosine Similarity with Live Gemini Embeddings."""

import math
import sys
from pathlib import Path

BE_DIR = Path(__file__).resolve().parent.parent
if str(BE_DIR) not in sys.path:
    sys.path.insert(0, str(BE_DIR))

from google import genai  # noqa: E402
from google.genai import types  # noqa: E402

from config import settings  # noqa: E402

TRANSACTIONS = [
    "Blue Bottle Coffee — Dining — espresso and croissant",
    "Supermarket — Shopping — weekly groceries, vegetables, milk",
    "Monthly Apartment Rent — Housing — landlord transfer",
    "Uber Ride to Airport — Transport — taxi fare",
    "Netflix Subscription — Entertainment — monthly streaming",
    "Pharmacy — Health — headache medicine and vitamins",
]

QUERIES = [
    "morning caffeine",
    "groceries and food shopping",
]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Compute cosine similarity between two equal-length vectors in plain Python."""
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def embed_texts(client: genai.Client, texts: list[str]) -> tuple[str, list[list[float]]]:
    """Embed a batch of texts using Gemini embeddings with model fallback."""
    config = types.EmbedContentConfig(output_dimensionality=768)
    last_error: Exception | None = None
    for model_name in ("gemini-embedding-001", "text-embedding-004"):
        try:
            response = client.models.embed_content(
                model=model_name,
                contents=texts,
                config=config,
            )
            vectors = [list(emb.values) for emb in (response.embeddings or [])]
            if len(vectors) == len(texts):
                return model_name, vectors
        except Exception as exc:
            last_error = exc
    raise RuntimeError(f"Could not generate embeddings: {last_error}")


def main() -> None:
    if not settings.GOOGLE_GENERATIVE_AI_API_KEY:
        raise SystemExit(
            "GOOGLE_GENERATIVE_AI_API_KEY is not set in BE/.env or FE/.env."
        )

    client = genai.Client(api_key=settings.GOOGLE_GENERATIVE_AI_API_KEY)
    all_texts = [*TRANSACTIONS, *QUERIES]
    model_used, vectors = embed_texts(client, all_texts)

    tx_vectors = vectors[: len(TRANSACTIONS)]
    query_vectors = vectors[len(TRANSACTIONS) :]

    sample_vec = tx_vectors[0]
    preview = [round(v, 5) for v in sample_vec[:5]]
    print(f"Embedding model: {model_used}")
    print(f"Vector dimensionality: {len(sample_vec)}")
    print(f"Vector preview (tx #1 first 5 dims): {preview}")

    for query_text, q_vec in zip(QUERIES, query_vectors):
        print(f'\n=== Query: "{query_text}" ===')
        scored = [
            (cosine_similarity(q_vec, t_vec), tx_text)
            for tx_text, t_vec in zip(TRANSACTIONS, tx_vectors)
        ]
        scored.sort(key=lambda item: item[0], reverse=True)
        for rank, (score, tx_text) in enumerate(scored, start=1):
            print(f"  #{rank}  {score:.4f}  |  {tx_text}")


if __name__ == "__main__":
    main()

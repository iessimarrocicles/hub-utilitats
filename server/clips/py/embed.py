"""Vectors de significat per a la cerca semàntica de la biblioteca de clips.

Llig de l'entrada un JSON {"texts": [...]} i escriu {"model": ..., "vectors": [[...], ...]}.
El model és multilingüe (valencià, castellà, anglés...) i funciona en CPU.
"""
import json
import sys

MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"


def main() -> None:
    cache = sys.argv[1] if len(sys.argv) > 1 else None
    data = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    texts = [str(t) for t in data.get("texts", [])]
    vectors = []
    if texts:
        from fastembed import TextEmbedding

        model = TextEmbedding(MODEL, cache_dir=cache)
        for v in model.embed(texts, batch_size=32):
            norm = float((v * v).sum()) ** 0.5 or 1.0
            vectors.append([round(float(x) / norm, 6) for x in v])
    sys.stdout.write(json.dumps({"model": MODEL, "vectors": vectors}))


if __name__ == "__main__":
    main()

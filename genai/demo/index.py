class FakeIndex:
    """Stands in for the Pinecone index and keeps everything in memory."""

    def __init__(self):
        self.vectors = {}

    def upsert(self, vectors, namespace):
        self.vectors.update({id_: metadata for id_, _, metadata in vectors})

    def query(self, vector, top_k, namespace, filter, include_metadata=False):
        [(field, value)] = filter.items()
        hits = [(i, m) for i, m in self.vectors.items() if m[field] == value][:top_k]
        return {"matches": [{"id": i, "metadata": m} for i, m in hits]}

    def delete(self, ids, namespace):
        for id_ in ids:
            del self.vectors[id_]

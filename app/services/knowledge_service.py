import re

from app.data.mock_knowledge import MOCK_KNOWLEDGE
from app.schemas.knowledge import (
    KnowledgeResult,
    KnowledgeSearchData
)


def search_knowledge(
    query: str,
    audience: str,
    top_k: int
) -> KnowledgeSearchData:

    query_words = set(
        re.findall(r"\w+", query.lower())
    )

    matched_results = []

    for document in MOCK_KNOWLEDGE:

        searchable_text = " ".join([
            document["title"],
            document["content"],
            document["category"],
            document["subcategory"]
        ])

        document_words = set(
            re.findall(r"\w+", searchable_text.lower())
        )

        matching_words = query_words.intersection(
            document_words
        )

        if matching_words:

            result = KnowledgeResult(
                title=document["title"],
                content=document["content"],
                source=document["source"],
                category=document["category"],
                subcategory=document["subcategory"]
            )

            matched_results.append(
                (len(matching_words), result)
            )

    # Rank results by number of matching words
    matched_results.sort(
        key=lambda item: item[0],
        reverse=True
    )

    total_results = len(matched_results)

    # Return only the requested number of results
    results = [
        item[1]
        for item in matched_results[:top_k]
    ]

    return KnowledgeSearchData(
        query=query,
        audience=audience,
        results=results,
        total_results=total_results
    )
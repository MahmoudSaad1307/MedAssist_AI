
from fastapi import APIRouter

from app.schemas.knowledge import (
    KnowledgeSearchRequest,
    KnowledgeSearchResponse,
    KnowledgeResult
)

router = APIRouter(
    prefix="/api/knowledge",
    tags=["Cardiology Knowledge"]
)


# Temporary examples for testing the API.
# These are NOT a clinical knowledge source.
MOCK_KNOWLEDGE = [
    {
        "content": "This is a placeholder for information about heart anatomy and the structure of the cardiovascular system.",
        "source": "Temporary Test Dataset",
        "category": "Heart Anatomy and Physiology",
        "subcategory": "Heart Structure"
    },
    {
        "content": "This is a placeholder for information about coronary artery disease, including its risk factors and clinical features.",
        "source": "Temporary Test Dataset",
        "category": "Cardiovascular Diseases",
        "subcategory": "Coronary Artery Disease"
    },
    {
        "content": "This is a placeholder for information about heart failure, its types, symptoms, and management guidelines.",
        "source": "Temporary Test Dataset",
        "category": "Cardiovascular Diseases",
        "subcategory": "Heart Failure"
    },
    {
        "content": "This is a placeholder for information about electrocardiograms and their role in assessing cardiac electrical activity.",
        "source": "Temporary Test Dataset",
        "category": "Cardiac Investigations",
        "subcategory": "ECG"
    },
    {
        "content": "This is a placeholder for information about echocardiography and cardiac imaging.",
        "source": "Temporary Test Dataset",
        "category": "Cardiac Investigations",
        "subcategory": "Echocardiography"
    },
    {
        "content": "This is a placeholder for information about cardiovascular medications and treatment approaches.",
        "source": "Temporary Test Dataset",
        "category": "Treatments and Medications",
        "subcategory": "Cardiac Medication"
    },
    {
        "content": "This is a placeholder for information about cardiovascular disease prevention, exercise, nutrition, and lifestyle.",
        "source": "Temporary Test Dataset",
        "category": "Prevention and Lifestyle",
        "subcategory": "Heart Health"
    },
    {
        "content": "This is a placeholder for patient education and cardiac rehabilitation.",
        "source": "Temporary Test Dataset",
        "category": "Patient Education",
        "subcategory": "Cardiac Rehabilitation"
    }
]


@router.post(
    "/search",
    response_model=KnowledgeSearchResponse
)
def search_knowledge(request: KnowledgeSearchRequest):

    query_words = set(request.query.lower().split())

    results = []

    for document in MOCK_KNOWLEDGE:

        content_words = set(
            document["content"].lower().split()
        )

        matching_words = query_words.intersection(content_words)

        if matching_words:

            results.append(
                KnowledgeResult(
                    content=document["content"],
                    source=document["source"],
                    category=document["category"],
                    subcategory=document["subcategory"]
                )
            )

    results = results[:request.top_k]

    return KnowledgeSearchResponse(
        query=request.query,
        audience=request.audience,
        results=results,
        total_results=len(results)
    )

from app.services.comps import fetch_sold_comparables
from app.services.vision import DetectedObject


def test_detected_object_ocr_and_clarification_fields():
    obj = DetectedObject(
        name="Mid-Century Credenza",
        category="furniture",
        brand="Lane",
        model_number="1088-02",
        condition="good",
        confidence_score=0.68,
        estimated_value=450.0,
        clarification_question="Is the top surface solid walnut or veneer?",
    )
    assert obj.model_number == "1088-02"
    assert obj.clarification_question == "Is the top surface solid walnut or veneer?"
    assert obj.requires_human_review is True


def test_fetch_sold_comparables_offline_fallback():
    res = fetch_sold_comparables(query="Credenza", brand="Lane", model_number="1088-02")
    assert res["query"] == "Lane 1088-02 Credenza"
    assert res["source"] == "local_heuristic"
    assert res["sample_size"] == 0

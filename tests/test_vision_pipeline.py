from app.services.vision import DetectedObject


def test_detected_object_human_review_flagging():
    low_conf = DetectedObject(
        name="Vintage Jacket",
        category="Clothing",
        brand="Levi's",
        condition="good",
        confidence_score=0.62,
        estimated_value=90.0,
    )
    high_value = DetectedObject(
        name="Mid-Century Sofa",
        category="Furniture",
        brand="Herman Miller",
        condition="good",
        confidence_score=0.92,
        estimated_value=1200.0,
    )
    standard = DetectedObject(
        name="Table Lamp",
        category="Lighting",
        brand=None,
        condition="good",
        confidence_score=0.91,
        estimated_value=45.0,
    )

    assert low_conf.requires_human_review is True
    assert high_value.requires_human_review is True
    assert standard.requires_human_review is False

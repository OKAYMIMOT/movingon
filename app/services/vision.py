import base64
import json
import os
from dataclasses import dataclass

import httpx


@dataclass
class DetectedObject:
    name: str
    category: str
    brand: str | None
    condition: str
    confidence_score: float
    estimated_value: float | None
    model_number: str | None = None
    clarification_question: str | None = None

    @property
    def requires_human_review(self) -> bool:
        return self.confidence_score < 0.75 or (self.estimated_value or 0.0) >= 500.0


def extract_keyframes(video_path: str, max_frames: int = 8) -> list[bytes]:
    """Extract evenly spaced JPEG keyframes from a local video using OpenCV."""
    if not os.path.exists(video_path):
        return []
    try:
        import cv2
    except ImportError:
        return []

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return []

    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    step = max(1, total // max_frames)
    frames: list[bytes] = []
    idx = 0
    while len(frames) < max_frames:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if not ok:
            break
        ok_enc, buf = cv2.imencode(".jpg", frame)
        if ok_enc:
            frames.append(buf.tobytes())
        idx += step
    cap.release()
    return frames


def analyze_frames_with_ai(frames: list[bytes]) -> list[DetectedObject]:
    """Identify household items from JPEG keyframes using Gemini or OpenAI Vision."""
    if not frames:
        return []

    gemini_key = os.getenv("GEMINI_API_KEY")
    if gemini_key:
        parts: list[dict] = [
            {
                "text": (
                    "Identify distinct household items (furniture, clothing, electronics, "
                    "decor, misc) in these estate walkthrough frames. Perform close-up OCR on "
                    "any visible brand labels, maker's marks, or model/serial tags. Only describe "
                    "accessories (such as a phone case, cover, or strap) if one is unmistakably "
                    "present—do not assume a bare phone or device has a case. Return a JSON array "
                    "of objects with keys: name, category, brand (string or null), "
                    "model_number (string or null), condition (new|good|fair|poor), "
                    "confidence_score (0-1), estimated_value (number), and "
                    "clarification_question (short question for the family if confidence < 0.75, else null)."
                )
            }
        ]
        for f in frames[:4]:
            parts.append(
                {
                    "inline_data": {
                        "mime_type": "image/jpeg",
                        "data": base64.b64encode(f).decode("ascii"),
                    }
                }
            )
        resp = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_key}",
            json={"contents": [{"parts": parts}]},
            timeout=30.0,
        )
        if resp.status_code == 200:
            text = (
                resp.json()
                .get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "[]")
            )
            cleaned = text.strip().removeprefix("```json").removesuffix("```").strip()
            try:
                raw = json.loads(cleaned)
                return [
                    DetectedObject(
                        name=str(item.get("name", "Unknown Item")),
                        category=str(item.get("category", "Miscellaneous")),
                        brand=item.get("brand"),
                        condition=str(item.get("condition", "good")),
                        confidence_score=float(item.get("confidence_score", 0.7)),
                        estimated_value=(
                            float(item["estimated_value"])
                            if item.get("estimated_value") is not None
                            else None
                        ),
                    )
                    for item in raw
                    if isinstance(item, dict)
                ]
            except (json.JSONDecodeError, TypeError, ValueError):
                return []
    return []


def detect_objects_in_video(video_path: str) -> list[DetectedObject]:
    """Extract keyframes and run AI object detection."""
    frames = extract_keyframes(video_path)
    return analyze_frames_with_ai(frames)

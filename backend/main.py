from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError
import os
from dotenv import load_dotenv
from pathlib import Path
from groq import Groq
from typing import Literal
import re


load_dotenv(Path(__file__).parent / ".env")
client = Groq(api_key=os.getenv("groq_api_key"))

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

class CircleStroke(BaseModel):
    type: Literal["circle"]
    x: float
    y: float
    d: float
    stroke: str = "#000000"
    fill: str | None = None
    strokeWidth: float = 3

class LineStroke(BaseModel):
    type: Literal["line"]
    x1: float
    y1: float
    x2: float
    y2: float
    stroke: str = "#000000"
    strokeWidth: float = 3

class PathStroke(BaseModel):
    type: Literal["path"]
    points: list[tuple[float, float]]
    stroke: str = "#000000"
    fill: str | None = None
    closed: bool = False
    strokeWidth: float = 3

Stroke = CircleStroke | LineStroke | PathStroke

class DrawRequest(BaseModel):
    prompt: str
    model: str="custom model"

class DrawResponse(BaseModel):
    strokes: list[Stroke] = Field(min_length=1, max_length=60)

class GuessRequest(BaseModel):
    image_base64: str
    model: str = "custom_model"

SYSTEM_PROMPT = """
Draw the user's prompt as a clear, funny, recognizable MS Paint doodle on a 500x500 canvas.
Reply ONLY with raw JSON (no markdown, no backticks, no explanation).

Guidelines:
- Use 16 to 32 strokes of type "circle", "line", or "path".
- Layer strokes back-to-front: ground/background details first, then main bodies, then outlines, limbs, props, and finally small facial details (white eyes with black pupils, eyebrows, mouth, whiskers, buttons, etc.).
- Keep the main subject large and centered (roughly within x: 60..440, y: 60..440).
- Use distinct, flat hex colors (e.g. "#000000", "#ff8800", "#3b82f6", "#ef4444", "#22c55e", "#facc15", "#ffffff") with dark "#000000" outlines (strokeWidth 2 to 4).
- Draw recognizable shapes, NOT just 2 blobs. Add props, motion lines, and clear silhouettes.
- NO text, letters, or numbers.

Schema:
{
  "strokes": [
    {"type": "circle", "x": 250, "y": 250, "d": 80, "stroke": "#000000", "fill": "#ff8800", "strokeWidth": 3},
    {"type": "line", "x1": 100, "y1": 400, "x2": 400, "y2": 400, "stroke": "#000000", "strokeWidth": 3},
    {"type": "path", "points": [[100, 100], [150, 50], [200, 100]], "stroke": "#000000", "fill": "#ff8800", "closed": true, "strokeWidth": 3}
  ]
}
""".strip()

GUESS_PROMPT = (
    "You are playing Gartic Phone. Guess what this messy MS Paint doodle shows. "
    "Reply with ONLY a short caption (max 10 words). "
    "Do NOT say 'the image shows', 'drawing of', or 'based on the visual evidence'. "
    "Example: a nervous cat defusing a bomb"
)

def strip_response(text:str) -> str:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    return text.strip()

@app.post("/draw")
def draw(req: DrawRequest):
    last_error = None
    for _ in range(2):
        completion = client.chat.completions.create(
            model=req.model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": req.prompt},
            ],
            temperature=0.7,
        )
        raw = completion.choices[0].message.content or ""
        cleaned = strip_response(raw)
        try:
            return DrawResponse.model_validate_json(cleaned)
        except ValidationError as e:
            last_error = e.errors()
    raise HTTPException(status_code=502, detail=f"Invalid stroke JSON: {last_error}")

@app.post("/guess")
def guess(req: GuessRequest):
    img = req.image_base64
    # this is beecause how vision model expects the image
    if not img.startswith("data:image/"):
        img = f"data:image/png;base64,{img}"

    completion = client.chat.completions.create(
        model=req.model,
        messages=[
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": GUESS_PROMPT},
                    {"type": "image_url", "image_url": {"url": img}},
                ],
            }
        ],
        temperature=0.5,
    )
    answer = (completion.choices[0].message.content or "").strip()
    return {"guess": answer}
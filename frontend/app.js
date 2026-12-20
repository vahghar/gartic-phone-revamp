const API = "http://127.0.0.1:8000";
const WOBBLE = 3;

const thread = document.getElementById("thread");
const summary = document.getElementById("summary");
const statusArea = document.getElementById("status-area");
const startBtn = document.getElementById("start");
const promptInput = document.getElementById("prompt");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TILTS = ["tilt-left", "tilt-soft", "tilt-right"];

function addArrow() {
  if (!thread.children.length) return;
  const arrow = document.createElement("div");
  arrow.className = "arrow";
  arrow.textContent = "→";
  thread.appendChild(arrow);
}

function createRoundCard(pillText, modelLabel, pillClass = "") {
  addArrow();
  const card = document.createElement("div");
  const tilt = TILTS[thread.querySelectorAll(".round-card").length % TILTS.length];
  card.className = `round-card ${tilt}`;

  const pill = document.createElement("div");
  pill.className = `round-pill ${pillClass}`.trim();
  pill.textContent = pillText;
  card.appendChild(pill);

  thread.appendChild(card);

  const tag = document.createElement("div");
  tag.className = "model-tag";
  tag.textContent = modelLabel;
  return { card, tag };
}

function addTextCard(pillText, modelLabel, text, pillClass = "") {
  const { card, tag } = createRoundCard(pillText, modelLabel, pillClass);
  const p = document.createElement("p");
  p.className = "guess-text";
  p.textContent = text;
  card.appendChild(p);
  card.appendChild(tag);
}

function setStatus(text, isError = false) {
  statusArea.innerHTML = "";
  if (!text) return;
  const el = document.createElement("div");
  el.className = isError ? "status error" : "status";
  el.textContent = text;
  statusArea.appendChild(el);
}

async function drawOnCanvas(strokes, roundNum, model) {
  const { card, tag } = createRoundCard(`round ${roundNum} · draw`, model);
  const canvas = document.createElement("canvas");
  canvas.width = 500;
  canvas.height = 500;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 500, 500);
  card.appendChild(canvas);
  card.appendChild(tag);

  const rc = rough.canvas(canvas);
  for (const s of strokes) {
    const opts = {
      stroke: s.stroke || "#000000",
      strokeWidth: s.strokeWidth || 3,
      roughness: WOBBLE,
      fillStyle: "solid",
    };
    if (s.fill && (s.type === "circle" || s.closed)) opts.fill = s.fill;

    if (s.type === "circle") rc.circle(s.x, s.y, s.d, opts);
    else if (s.type === "line") rc.line(s.x1, s.y1, s.x2, s.y2, opts);
    else if (s.type === "path") {
      if (s.closed) rc.polygon(s.points, opts);
      else rc.linearPath(s.points, opts);
    }
    await sleep(100);
  }
  return canvas.toDataURL("image/png");
}

async function runRound(prompt, drawModel, guessModel, drawStep, guessStep) {
  setStatus(`${drawModel} is drawing...`);
  const drawRes = await fetch(`${API}/draw`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, model: drawModel }),
  });
  if (!drawRes.ok) {
    const errBody = await drawRes.json().catch(() => ({}));
    throw new Error(errBody.detail || `draw failed (${drawRes.status})`);
  }
  const { strokes } = await drawRes.json();

  setStatus("");
  const png = await drawOnCanvas(strokes, drawStep, drawModel);

  setStatus(`${guessModel} is guessing...`);
  const guessRes = await fetch(`${API}/guess`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image_base64: png, model: guessModel }),
  });
  if (!guessRes.ok) throw new Error(`guess failed (${guessRes.status})`);
  const { guess } = await guessRes.json();

  setStatus("");
  addTextCard(`round ${guessStep} · guess`, guessModel, guess);
  return guess;
}

function showSummary(original, finalGuess) {
  summary.innerHTML = "";
  const grid = document.createElement("div");
  grid.className = "summary-grid";

  const origBox = document.createElement("div");
  origBox.className = "summary-box";
  origBox.innerHTML = `<div class="label">original prompt</div>`;
  const origVal = document.createElement("p");
  origVal.className = "value";
  origVal.textContent = original;
  origBox.appendChild(origVal);

  const finalBox = document.createElement("div");
  finalBox.className = "summary-box";
  finalBox.innerHTML = `<div class="label">final guess</div>`;
  const finalVal = document.createElement("p");
  finalVal.className = "value";
  finalVal.textContent = finalGuess;
  finalBox.appendChild(finalVal);

  grid.appendChild(origBox);
  grid.appendChild(finalBox);
  summary.appendChild(grid);
}

async function startGame() {
  const original = promptInput.value.trim();
  if (!original) return;

  startBtn.disabled = true;
  startBtn.textContent = "playing...";
  thread.innerHTML = "";
  summary.innerHTML = "";
  setStatus("");

  try {
    const guess1 = await runRound(original, "openai/gpt-oss-120b", "qwen/qwen3.8-27b", 1, 2);
    const guess2 = await runRound(guess1, "openai/gpt-oss-20b", "qwen/qwen3.8-27b", 3, 4);
    showSummary(original, guess2);
  } catch (err) {
    setStatus(`error: ${err.message}`, true);
  } finally {
    startBtn.disabled = false;
    startBtn.textContent = "start game →";
  }
}

startBtn.addEventListener("click", startGame);
promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") startGame();
});

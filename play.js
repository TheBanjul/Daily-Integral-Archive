const DIFFICULTIES = ["Beginner", "Easy", "Medium", "Hard"];
const SUBJECT_LABELS = {
  Integrals: "Integral",
  Derivatives: "Derivative",
  Differentials: "Differential",
  Limits: "Limit",
  Engineering: "Solver"
};
const BUILTIN_PUZZLES = window.BUILTIN_PUZZLES;
const STORAGE_KEY = "my-math-archive-puzzles-v1";

const challenge = document.querySelector("#challenge");
const errorPanel = document.querySelector("#play-error");
const answerForm = document.querySelector("#answer-form");
const answerInput = document.querySelector("#answer-input");
const answerFeedback = document.querySelector("#answer-feedback");
const hintPanel = document.querySelector("#hint-panel");
const solutionPanel = document.querySelector("#solution-panel");
const hintButton = document.querySelector("#hint-button");
const solutionButton = document.querySelector("#solution-button");

function showError(message) {
  challenge.hidden = true;
  errorPanel.hidden = false;
  document.querySelector("#play-error-message").textContent = message;
}

function getPuzzle() {
  const puzzleId = new URLSearchParams(window.location.search).get("id");
  if (!puzzleId) throw new Error("Choose a saved problem from the archive first.");

  const dailyBeginner = window.BEGINNER_PUZZLES.find(item => item.id === puzzleId);
  if (dailyBeginner) return dailyBeginner;

  const stored = window.localStorage.getItem(STORAGE_KEY);
  const puzzles = stored ? JSON.parse(stored) : [];
  if (!Array.isArray(puzzles)) throw new Error("The saved archive data is invalid.");

  const savedPuzzle = puzzles.find(item => item && item.id === puzzleId);
  const builtInPuzzle = BUILTIN_PUZZLES.find(item => item.id === puzzleId);
  if (!savedPuzzle && !builtInPuzzle) {
    throw new Error("This problem is no longer in your saved archive.");
  }

  const puzzle = builtInPuzzle
    ? {
        ...(savedPuzzle || {}),
        ...builtInPuzzle,
        answer: (savedPuzzle && savedPuzzle.answer) || builtInPuzzle.answer,
        hint: (savedPuzzle && savedPuzzle.hint) || builtInPuzzle.hint,
        solution: (savedPuzzle && savedPuzzle.solution) || builtInPuzzle.solution
      }
    : savedPuzzle;
  if (!puzzle) throw new Error("This problem is no longer in your saved archive.");
  if (!puzzle.title || !puzzle.prompt) throw new Error("This problem is missing its title or prompt.");
  return puzzle;
}

function normalizedAnswer(value) {
  return value.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, "")
    .replace(/^\\\[(.*)\\\]$/, "$1");
}

function toggleReveal(panel, button, content, value, openText, closeText, emptyText) {
  const isOpening = panel.hidden;
  renderMath(content, value || emptyText);
  panel.hidden = !isOpening;
  button.textContent = isOpening ? closeText : openText;
}

function getGeneratedSolution(puzzle) {
  const generated = window.GENERATED_SOLUTIONS?.[puzzle.id];
  return generated?.prompt === puzzle.prompt ? generated : null;
}

function renderWorkedSolution(solution) {
  const answerSection = document.querySelector("#solution-answer-section");
  answerSection.hidden = !solution.answer;
  if (solution.answer) {
    document.querySelector("#solution-answer-label").textContent = solution.approximate ? "NUMERICAL ANSWER" : "ANSWER";
    renderMath(document.querySelector("#solution-answer"), solution.answer);
    const approximation = document.querySelector("#solution-approximation");
    const value = solution.value ?? numericAnswer(solution.answer)?.value;
    approximation.hidden = !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER;
    if (!approximation.hidden) {
      approximation.textContent = `≈ ${formatDecimal(value, 2)} (2 d.p.)`;
    }
  }
  const container = document.querySelector("#problem-solution");
  if (!Array.isArray(solution.steps)) {
    renderMath(container, solution.steps);
    return;
  }
  container.replaceChildren();
  solution.steps.forEach((step, index) => {
    const section = document.createElement("section");
    section.className = "solution-step";
    const label = document.createElement("p");
    label.className = "solution-label";
    label.textContent = `STEP ${index + 1}`;
    const title = document.createElement("h3");
    title.textContent = step.title;
    const description = document.createElement("p");
    description.className = "solution-description";
    const math = document.createElement("div");
    math.className = "solution-equation";
    section.append(label, title, description, math);
    container.append(section);
    renderMath(description, step.description);
    renderMath(math, `\\[${step.math}\\]`);
  });
}

function formatPuzzleDate(puzzle) {
  const date = new Date(`${puzzle.date}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? "Saved problem"
    : new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric"
      }).format(date);
}

try {
  const puzzle = getPuzzle();
  const source = puzzle.sourceId && BUILTIN_PUZZLES.find(item => item.id === puzzle.sourceId);
  const dateLabel = source
    ? `Originally posted ${formatPuzzleDate(source)} (${source.difficulty}) · Daily for ${formatPuzzleDate(puzzle)}`
    : formatPuzzleDate(puzzle);

  document.title = `${puzzle.title} · My Math Archive`;
  document.querySelector("#play-subject").textContent =
    SUBJECT_LABELS[puzzle.category] || puzzle.category || "Problem";
  const difficultyLabel = document.querySelector("#play-difficulty");
  difficultyLabel.textContent = puzzle.difficulty === "Beginner" ? "Daily" : puzzle.difficulty || "Practice";
  if (DIFFICULTIES.includes(puzzle.difficulty)) {
    difficultyLabel.dataset.level = puzzle.difficulty;
    document.body.dataset.level = puzzle.difficulty;
  }
  document.querySelector("#play-meta").textContent = dateLabel;
  document.querySelector("#problem-title").textContent = puzzle.title;
  renderMath(document.querySelector("#problem-prompt"), puzzle.prompt);
  const fromDecode = new URLSearchParams(window.location.search).get("decode") === "1";
  if (fromDecode) {
    const section = document.querySelector("#decoded-question");
    const message = document.querySelector("#decoded-message");
    const decoded = puzzle.category === "Integrals" ? archiveSolverInput(puzzle.prompt) : null;
    section.hidden = false;
    message.textContent = decoded
      ? "The integral and its bounds are extracted without changing their meaning. The Solver may not support this expression yet."
      : "This question cannot yet be safely converted into a single Solver input.";
    if (decoded) {
      const bounds = decoded.lower ? `_{${decoded.lower}}^{${decoded.upper}}` : "";
      const expression = document.querySelector("#decoded-expression");
      expression.hidden = false;
      renderMath(expression, `\\[\\int${bounds} ${decoded.integrand}\\,dx\\]`);
      const input = document.querySelector("#decoded-input");
      input.hidden = false;
      input.textContent = `Solver integrand: ${decoded.integrand}`;
      const link = document.querySelector("#decoded-solver-link");
      link.href = `index.html?solverQuestion=${encodeURIComponent(puzzle.id)}`;
      link.hidden = false;
    }
  }
  const attribution = document.querySelector("#problem-attribution");
  attribution.textContent = puzzle.attribution || "";
  attribution.hidden = !puzzle.attribution;
  renderMath(document.querySelector("#problem-hint"), puzzle.hint || "");
  let solution;
  let solutionRendered = false;
  let calculatedSolution;
  let calculationAttempted = false;
  let calculatedAnswerResult;
  let answerAttempted = false;
  function getCalculatedSolution() {
    if (!calculationAttempted) {
      calculatedSolution = puzzle.category === "Integrals"
        ? puzzle.workedSolution || solveProblem(puzzle.prompt) || getGeneratedSolution(puzzle)
        : null;
      calculationAttempted = true;
    }
    return calculatedSolution;
  }
  function getCalculatedAnswerResult() {
    if (calculationAttempted) return calculatedSolution;
    if (!answerAttempted) {
      calculatedAnswerResult = puzzle.category === "Integrals"
        ? puzzle.workedSolution || solveProblem(puzzle.prompt, true) || getGeneratedSolution(puzzle)
        : null;
      answerAttempted = true;
    }
    return calculatedAnswerResult;
  }

  if (!puzzle.solution) {
    const available = getCalculatedAnswerResult();
    if (!available || available.approximate) {
      const star = document.querySelector("#solution-status-star");
      star.title = available ? "Numerical worked solution only" : "No worked solution available";
      star.setAttribute("aria-label", star.title);
      star.hidden = false;
    }
  }

  const meter = document.querySelector("#play-level-meter");
  const activeLevel = DIFFICULTIES.indexOf(puzzle.difficulty);
  for (let index = 0; index < DIFFICULTIES.length; index += 1) {
    const dot = document.createElement("span");
    dot.className = "play-level-dot";
    dot.dataset.level = DIFFICULTIES[index];
    if (index === activeLevel) dot.classList.add("is-active");
    meter.append(dot);
  }

  document.querySelector("#back-link").href =
    `index.html?date=${encodeURIComponent(puzzle.date || "")}${fromDecode ? "&view=decode" : ""}`;

  answerForm.addEventListener("submit", event => {
    event.preventDefault();
    const guess = answerInput.value.trim();
    if (!guess) return;

    answerFeedback.classList.remove("is-correct", "is-incorrect", "is-neutral");
    const calculated = puzzle.answer ? null : getCalculatedAnswerResult();
    const expectedAnswer = puzzle.answer || calculated?.answer;
    if (typeof expectedAnswer !== "string" || !expectedAnswer.trim()) {
      answerFeedback.textContent = "No verified answer is available for this problem yet.";
      answerFeedback.classList.add("is-neutral");
      return;
    }

    if (normalizedAnswer(guess) === normalizedAnswer(expectedAnswer)) {
      answerFeedback.textContent = "Correct. Nice work.";
      answerFeedback.classList.add("is-correct");
      return;
    }
    const value = calculated?.value ?? numericAnswer(expectedAnswer)?.value;
    if (value === undefined) {
      answerFeedback.textContent = "Not quite. Review your work and try again.";
      answerFeedback.classList.add("is-incorrect");
      return;
    }
    const comparison = compareNumericAnswer(guess, value);
    if (comparison.status === "invalid" || comparison.status === "unavailable") {
      answerFeedback.textContent = comparison.status === "invalid"
        ? "Could not understand that answer. Check the numbers, functions and brackets."
        : "This answer is too large to compare numerically; use the exact saved format.";
      answerFeedback.classList.add("is-neutral");
      return;
    }
    const correct = ["exact", "rounded", "interpreted"].includes(comparison.status);
    answerFeedback.textContent = comparison.status === "interpreted"
      ? `Correct, interpreted as: ${comparison.expression}`
      : comparison.status === "rounded"
        ? `Correct to ${comparison.decimalPlaces} decimal ${comparison.decimalPlaces === 1 ? "place" : "places"}.`
        : correct ? "Correct. Nice work." : "Not quite. Review your work and try again.";
    answerFeedback.classList.add(correct ? "is-correct" : "is-incorrect");
  });

  hintButton.addEventListener("click", () => {
    toggleReveal(
      hintPanel,
      hintButton,
      document.querySelector("#problem-hint"),
      puzzle.hint,
      "Hint",
      "Hide hint",
      "No hint was saved for this problem."
    );
  });

  solutionButton.addEventListener("click", () => {
    if (!solutionPanel.hidden) {
      solutionPanel.hidden = true;
      solutionButton.textContent = "Show solution";
      return;
    }
    if (!solutionRendered) {
      solution = puzzle.solution
        ? { answer: puzzle.answer || "", steps: puzzle.solution }
        : getCalculatedSolution();
      if (!solution) {
        solution = {
          answer: "",
          steps: "No verified worked solution is available for this problem yet."
        };
      }
      renderWorkedSolution(solution);
      solutionRendered = true;
    }
    solutionPanel.hidden = false;
    solutionButton.textContent = "Hide solution";
  });
} catch (error) {
  showError(`Could not open this problem: ${error.message}`);
}

document.querySelector("#theme-button").addEventListener("click", event => {
  const isDark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  event.currentTarget.setAttribute("aria-label", `Switch to ${isDark ? "light" : "dark"} mode`);
  event.currentTarget.textContent = isDark ? "☼" : "◐";
});

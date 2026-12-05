const CATEGORIES = [
  "Integrals",
  "Derivatives",
  "Differentials",
  "Limits",
  "Logic",
  "LilyPath",
  "Engineering"
];
const DIFFICULTIES = ["Beginner", "Easy", "Medium", "Hard"];
const STORAGE_KEY = "my-math-archive-puzzles-v1";
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const BUILTIN_PUZZLES = [...window.BUILTIN_PUZZLES, ...window.BEGINNER_PUZZLES];

const categoryNav = document.querySelector("#category-nav");
const calendar = document.querySelector("#calendar");
const monthLabel = document.querySelector("#month-label");
const selectedDateLabel = document.querySelector("#selected-date");
const dayProblems = document.querySelector("#day-problems");
const statusMessage = document.querySelector("#status-message");
const archiveCount = document.querySelector("#archive-count");
const puzzleDialog = document.querySelector("#puzzle-dialog");
const dateDialog = document.querySelector("#date-dialog");
const detailDialog = document.querySelector("#detail-dialog");
const puzzleForm = document.querySelector("#puzzle-form");
const puzzleDate = document.querySelector("#puzzle-date");
const puzzleCategory = document.querySelector("#puzzle-category");
const puzzleDifficulty = document.querySelector("#puzzle-difficulty");
const importFile = document.querySelector("#import-file");
const difficultyList = document.querySelector("#difficulty-list");

const today = new Date();
let visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let selectedDate = toDateKey(today);
let selectedCategory = "All";
let selectedDifficulty = "All";
const initialDate = new URLSearchParams(window.location.search).get("date");
if (initialDate && isValidDateKey(initialDate)) {
  selectedDate = initialDate;
  const date = parseDateKey(initialDate);
  visibleMonth = new Date(date.getFullYear(), date.getMonth(), 1);
}
let statusTimer;
let shouldPersistInitialArchive = false;
let puzzles = loadPuzzles();
let activePuzzleId = null;
if (shouldPersistInitialArchive) savePuzzles();

function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(value) {
  const parts = value.split("-").map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function isValidDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = parseDateKey(value);
  return toDateKey(date) === value;
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadPuzzles() {
  const builtInPuzzles = BUILTIN_PUZZLES.map(normalizePuzzle);
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed)) throw new Error("Saved archive must be a list.");
    const byId = new Map(
      parsed
        .filter(isValidPuzzle)
        .map(puzzle => {
          const normalized = normalizePuzzle(puzzle);
          return [normalized.id, normalized];
        })
    );
    for (const puzzle of builtInPuzzles) {
      const existing = byId.get(puzzle.id);
      if (
        !existing ||
        existing.date !== puzzle.date ||
        existing.category !== puzzle.category ||
        existing.difficulty !== puzzle.difficulty ||
        existing.title !== puzzle.title ||
        existing.prompt !== puzzle.prompt ||
        existing.attribution !== puzzle.attribution
      ) {
        shouldPersistInitialArchive = true;
      }
      byId.set(puzzle.id, existing
        ? {
            ...puzzle,
            answer: existing.answer || puzzle.answer,
            hint: existing.hint || puzzle.hint,
            solution: existing.solution || puzzle.solution
          }
        : puzzle);
    }
    return Array.from(byId.values());
  } catch (error) {
    shouldPersistInitialArchive = false;
    showStatus(`Could not load saved archive: ${error.message}`, true);
    return builtInPuzzles;
  }
}

function isValidPuzzle(puzzle) {
  return Boolean(
    puzzle &&
    typeof puzzle === "object" &&
    typeof puzzle.date === "string" &&
    isValidDateKey(puzzle.date) &&
    CATEGORIES.includes(puzzle.category) &&
    typeof puzzle.title === "string" &&
    puzzle.title.trim() &&
    typeof puzzle.prompt === "string" &&
    puzzle.prompt.trim() &&
    (puzzle.answer === undefined || typeof puzzle.answer === "string") &&
    (puzzle.hint === undefined || typeof puzzle.hint === "string") &&
    (puzzle.attribution === undefined || typeof puzzle.attribution === "string") &&
    (puzzle.difficulty === undefined ||
      DIFFICULTIES.some(level => level.toLowerCase() === String(puzzle.difficulty).toLowerCase()))
  );
}

function normalizePuzzle(puzzle) {
  return {
    id: typeof puzzle.id === "string" && puzzle.id ? puzzle.id : createId(),
    date: puzzle.date,
    category: puzzle.category,
    difficulty: DIFFICULTIES.find(
      level => level.toLowerCase() === String(puzzle.difficulty || "Medium").toLowerCase()
    ) || "Medium",
    title: puzzle.title.trim(),
    prompt: puzzle.prompt.trim(),
    answer: typeof puzzle.answer === "string" ? puzzle.answer.trim() : "",
    hint: typeof puzzle.hint === "string" ? puzzle.hint.trim() : "",
    solution: typeof puzzle.solution === "string" ? puzzle.solution.trim() : "",
    attribution: typeof puzzle.attribution === "string" ? puzzle.attribution.trim() : ""
  };
}

function puzzleSignature(puzzle) {
  return [
    puzzle.date,
    puzzle.category,
    puzzle.difficulty,
    puzzle.title.toLowerCase()
  ].join("|");
}

function difficultyLabel(difficulty) {
  return difficulty === "Beginner" ? "Daily" : difficulty;
}

function isBuiltInPuzzle(puzzle) {
  return BUILTIN_PUZZLES.some(item => item.id === puzzle.id);
}

function savePuzzles() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(puzzles));
    return true;
  } catch (error) {
    showStatus(`Could not save to this browser: ${error.message}`, true);
    return false;
  }
}

function showStatus(message, isError = false) {
  window.clearTimeout(statusTimer);
  statusMessage.textContent = message;
  statusMessage.classList.toggle("is-error", isError);
  if (message) {
    statusTimer = window.setTimeout(() => {
      statusMessage.textContent = "";
      statusMessage.classList.remove("is-error");
    }, 5000);
  }
}

function renderCategories() {
  categoryNav.replaceChildren();
  const categories = ["All", ...CATEGORIES];
  for (const category of categories) {
    const button = document.createElement("button");
    button.className = "category-button";
    button.type = "button";
    button.textContent = category;
    button.setAttribute("aria-pressed", String(selectedCategory === category));
    button.addEventListener("click", () => {
      selectedCategory = category;
      selectedDifficulty = "All";
      render();
    });
    categoryNav.append(button);
  }

  puzzleCategory.replaceChildren();
  for (const category of CATEGORIES) {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    puzzleCategory.append(option);
  }

  puzzleDifficulty.replaceChildren();
  for (const difficulty of DIFFICULTIES) {
    const option = document.createElement("option");
    option.value = difficulty;
    option.textContent = difficultyLabel(difficulty);
    puzzleDifficulty.append(option);
  }
}

function getVisiblePuzzles() {
  return puzzles.filter(puzzle =>
    selectedCategory === "All" || puzzle.category === selectedCategory
  );
}

function renderCalendar() {
  calendar.replaceChildren();
  monthLabel.textContent = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric"
  }).format(visibleMonth);

  for (const weekday of WEEKDAYS) {
    const heading = document.createElement("div");
    heading.className = "weekday";
    heading.setAttribute("role", "columnheader");
    heading.textContent = weekday;
    calendar.append(heading);
  }

  const firstDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const offset = firstDay.getDay();
  const daysInMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    0
  ).getDate();
  const visiblePuzzles = getVisiblePuzzles();

  for (let index = 0; index < offset; index += 1) {
    const empty = document.createElement("div");
    empty.className = "calendar-empty";
    empty.setAttribute("role", "gridcell");
    empty.setAttribute("aria-hidden", "true");
    calendar.append(empty);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
    const dateKey = toDateKey(date);
    const entries = visiblePuzzles.filter(puzzle => puzzle.date === dateKey);
    const difficultyCounts = Object.fromEntries(
      DIFFICULTIES.map(level => [
        level,
        entries.filter(puzzle => puzzle.difficulty === level).length
      ])
    );
    const button = document.createElement("button");
    button.className = "calendar-day";
    button.type = "button";
    button.setAttribute("role", "gridcell");
    button.setAttribute("aria-pressed", String(dateKey === selectedDate));
    button.setAttribute(
      "aria-label",
      `${date.toLocaleDateString()}, ${entries.length} ${entries.length === 1 ? "problem" : "problems"}; ` +
      DIFFICULTIES.map(level => `${difficultyLabel(level).toLowerCase()} ${difficultyCounts[level]}`).join(", ")
    );
    if (dateKey === toDateKey(today)) button.classList.add("is-today");
    button.addEventListener("click", () => {
      selectedDate = dateKey;
      selectedDifficulty = "All";
      render();
      openDateDialog(dateKey);
    });

    const number = document.createElement("span");
    number.className = "day-number";
    number.textContent = String(day);
    button.append(number);

    if (entries.length) {
      const count = document.createElement("span");
      count.className = "day-count";
      count.textContent = String(entries.length);
      count.setAttribute("aria-hidden", "true");
      button.append(count);
    }

    const markers = document.createElement("span");
    markers.className = "difficulty-markers";
    markers.setAttribute("aria-hidden", "true");
    for (const difficulty of DIFFICULTIES) {
      const marker = document.createElement("span");
      marker.className = "difficulty-marker";
      marker.dataset.level = difficulty;
      if (difficultyCounts[difficulty]) marker.classList.add("is-active");
      markers.append(marker);
    }
    button.append(markers);
    calendar.append(button);
  }

  const totalCells = offset + daysInMonth;
  const trailing = (7 - (totalCells % 7)) % 7;
  for (let index = 0; index < trailing; index += 1) {
    const empty = document.createElement("div");
    empty.className = "calendar-empty";
    empty.setAttribute("role", "gridcell");
    empty.setAttribute("aria-hidden", "true");
    calendar.append(empty);
  }
}

function renderDay() {
  const date = parseDateKey(selectedDate);
  selectedDateLabel.textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(date) + (selectedDifficulty === "All" ? "" : ` · ${difficultyLabel(selectedDifficulty)}`);
  dayProblems.replaceChildren();

  const entries = getVisiblePuzzles()
    .filter(puzzle =>
      puzzle.date === selectedDate &&
      (selectedDifficulty === "All" || puzzle.difficulty === selectedDifficulty)
    )
    .sort((a, b) => a.title.localeCompare(b.title));

  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("strong");
    title.textContent = "Nothing archived for this day yet.";
    const copy = document.createElement("p");
    copy.textContent = selectedCategory === "All"
      ? "Add one of your own problems to start filling the calendar."
      : `No ${selectedCategory.toLowerCase()} problems on this date. Add one whenever you're ready.`;
    empty.append(title, copy);
    dayProblems.append(empty);
    return;
  }

  for (const puzzle of entries) {
    const button = document.createElement("button");
    button.className = "problem-card";
    button.type = "button";
    button.addEventListener("click", () => showPuzzleDetails(puzzle.id));

    const category = document.createElement("span");
    category.className = "problem-card-category";
    category.textContent = puzzle.category;
    const title = document.createElement("strong");
    title.textContent = puzzle.title;
    const preview = document.createElement("span");
    preview.className = "problem-card-preview";
    renderMath(preview, puzzle.prompt, true);
    button.append(category, title, preview);
    dayProblems.append(button);
  }
}

function render() {
  renderCategories();
  renderCalendar();
  renderDay();
  const count = getVisiblePuzzles().length;
  archiveCount.textContent = `${count} ${count === 1 ? "problem" : "problems"} saved` +
    (selectedCategory === "All" ? "" : ` · ${selectedCategory}`);
}

function openAddDialog(date = selectedDate, difficulty) {
  puzzleForm.reset();
  puzzleDate.value = date;
  puzzleCategory.value = selectedCategory === "All" ? CATEGORIES[0] : selectedCategory;
  puzzleDifficulty.value = difficulty ||
    (selectedDifficulty === "All" ? "Medium" : selectedDifficulty);
  puzzleDialog.showModal();
  document.querySelector("#puzzle-title").focus();
}

function openDateDialog(date) {
  selectedDate = date;
  const parsedDate = parseDateKey(date);
  document.querySelector("#date-category").textContent =
    selectedCategory === "All" ? "All subjects" : selectedCategory;
  document.querySelector("#date-title").textContent =
    new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(parsedDate);

  difficultyList.replaceChildren();
  for (const difficulty of DIFFICULTIES) {
    const matches = getVisiblePuzzles().filter(puzzle =>
      puzzle.date === date && puzzle.difficulty === difficulty
    );
    const row = document.createElement("div");
    row.className = "difficulty-row";
    row.dataset.level = difficulty;

    const icon = document.createElement("span");
    icon.className = "difficulty-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "↗";

    const label = document.createElement("span");
    label.className = "difficulty-label";
    const title = document.createElement("strong");
    title.textContent = difficultyLabel(difficulty);
    const status = document.createElement("span");
    status.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? "problem" : "problems"}`
      : "Nothing added yet";
    label.append(title, status);

    const openButton = document.createElement("button");
    openButton.className = "button difficulty-open";
    openButton.type = "button";
    openButton.textContent = "Open";
    openButton.addEventListener("click", () => openDifficulty(date, difficulty, matches));

    row.append(icon, label, openButton);
    difficultyList.append(row);
  }

  dateDialog.showModal();
}

function openDifficulty(date, difficulty, matches) {
  dateDialog.close();
  selectedDate = date;
  selectedDifficulty = difficulty;
  const dailyBeginner = difficulty === "Beginner" && matches.find(puzzle => puzzle.id === `beginner-${date}`);
  if (dailyBeginner) {
    openPuzzle(dailyBeginner.id);
    return;
  }
  if (!matches.length) {
    openAddDialog(date, difficulty);
    return;
  }
  if (matches.length === 1) {
    openPuzzle(matches[0].id);
    return;
  }
  renderDay();
  document.querySelector(".day-section").scrollIntoView({ behavior: "smooth", block: "start" });
  showStatus(`Showing ${matches.length} ${difficultyLabel(difficulty).toLowerCase()} problems for this day.`);
}

function openPuzzle(id) {
  const puzzle = puzzles.find(item => item.id === id);
  if (!puzzle) {
    showStatus("That problem is no longer in the archive.", true);
    return;
  }
  window.location.href =
    `play.html?id=${encodeURIComponent(id)}&date=${encodeURIComponent(puzzle.date)}`;
}

function showPuzzleDetails(id) {
  const puzzle = puzzles.find(item => item.id === id);
  if (!puzzle) {
    showStatus("That problem is no longer in the archive.", true);
    return;
  }
  activePuzzleId = id;
  document.querySelector("#detail-meta").textContent =
    `${puzzle.category} · ${difficultyLabel(puzzle.difficulty)} · ${new Intl.DateTimeFormat(undefined, {
      month: "long",
      day: "numeric",
      year: "numeric"
    }).format(parseDateKey(puzzle.date))}`;
  document.querySelector("#detail-title").textContent = puzzle.title;
  renderMath(document.querySelector("#detail-prompt"), puzzle.prompt);
  const attribution = document.querySelector("#detail-attribution");
  attribution.textContent = puzzle.attribution || "";
  attribution.hidden = !puzzle.attribution;
  document.querySelector("#source-puzzle-note").hidden = !isBuiltInPuzzle(puzzle);
  document.querySelector("#delete-problem-button").hidden = isBuiltInPuzzle(puzzle);
  const solutionSection = document.querySelector("#detail-solution-section");
  solutionSection.hidden = !puzzle.solution;
  renderMath(document.querySelector("#detail-solution"), puzzle.solution);
  detailDialog.showModal();
}

function exportArchive() {
  const data = JSON.stringify({ version: 1, puzzles }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `my-math-archive-${toDateKey(new Date())}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showStatus(`Exported ${puzzles.length} ${puzzles.length === 1 ? "problem" : "problems"}.`);
}

function importArchive(file) {
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const imported = Array.isArray(parsed) ? parsed : parsed && parsed.puzzles;
      if (!Array.isArray(imported)) {
        throw new Error("The file must contain a puzzles array.");
      }

      const invalid = imported.filter(puzzle => !isValidPuzzle(puzzle));
      if (invalid.length) {
        throw new Error(
          `${invalid.length} item${invalid.length === 1 ? "" : "s"} need a valid date, subject, title, and problem.`
        );
      }

      const merged = new Map(puzzles.map(puzzle => [puzzle.id, puzzle]));
      for (const item of imported) {
        const puzzle = normalizePuzzle(item);
        if (typeof item.id !== "string" || !item.id) {
          const matches = Array.from(merged.values()).filter(
            existing => puzzleSignature(existing) === puzzleSignature(puzzle)
          );
          if (matches.length === 1) puzzle.id = matches[0].id;
        }
        merged.set(puzzle.id, { ...merged.get(puzzle.id), ...puzzle });
      }
      puzzles = Array.from(merged.values());
      if (savePuzzles()) {
        render();
        showStatus(`Imported ${imported.length} ${imported.length === 1 ? "problem" : "problems"}.`);
      }
    } catch (error) {
      showStatus(`Could not import JSON: ${error.message}`, true);
    } finally {
      importFile.value = "";
    }
  });
  reader.addEventListener("error", () => {
    showStatus("The selected file could not be read.", true);
    importFile.value = "";
  });
  reader.readAsText(file);
}

document.querySelector("#previous-month").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
  renderCalendar();
});

document.querySelector("#next-month").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
  renderCalendar();
});

document.querySelector("#today-button").addEventListener("click", () => {
  visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  selectedDate = toDateKey(today);
  selectedDifficulty = "All";
  render();
});

document.querySelector("#add-puzzle-button").addEventListener("click", () => openAddDialog());
document.querySelector("#add-day-button").addEventListener("click", () => openAddDialog());
document.querySelector("#export-button").addEventListener("click", exportArchive);
document.querySelector("#import-button").addEventListener("click", () => importFile.click());
document.querySelector("#theme-button").addEventListener("click", event => {
  const isDark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  event.currentTarget.setAttribute("aria-label", `Switch to ${isDark ? "light" : "dark"} mode`);
  event.currentTarget.textContent = isDark ? "☼" : "◐";
});

importFile.addEventListener("change", () => {
  const [file] = importFile.files || [];
  if (file) importArchive(file);
});

document.querySelectorAll("[data-close-dialog]").forEach(button => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

document.querySelector("#open-problem-button").addEventListener("click", () => {
  if (!activePuzzleId) return;
  detailDialog.close();
  openPuzzle(activePuzzleId);
});

for (const dialog of [puzzleDialog, dateDialog, detailDialog]) {
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
}

puzzleForm.addEventListener("submit", event => {
  event.preventDefault();
  const formData = new FormData(puzzleForm);
  const puzzle = normalizePuzzle({
    id: createId(),
    date: String(formData.get("date")),
    category: String(formData.get("category")),
    difficulty: String(formData.get("difficulty")),
    title: String(formData.get("title")),
    prompt: String(formData.get("prompt")),
    answer: String(formData.get("answer") || ""),
    hint: String(formData.get("hint") || ""),
    solution: String(formData.get("solution") || "")
  });

  if (!isValidPuzzle(puzzle)) {
    showStatus("Enter a valid date, subject, title, and problem.", true);
    return;
  }

  puzzles.push(puzzle);
  selectedDate = puzzle.date;
  selectedDifficulty = puzzle.difficulty;
  const date = parseDateKey(selectedDate);
  visibleMonth = new Date(date.getFullYear(), date.getMonth(), 1);
  selectedCategory = "All";
  if (savePuzzles()) {
    puzzleDialog.close();
    render();
    showStatus("Problem added to your archive.");
  }
});

document.querySelector("#delete-problem-button").addEventListener("click", () => {
  if (!activePuzzleId) return;
  const activePuzzle = puzzles.find(puzzle => puzzle.id === activePuzzleId);
  if (activePuzzle && isBuiltInPuzzle(activePuzzle)) {
    showStatus("This source-coded problem cannot be deleted from the browser.", true);
    return;
  }
  puzzles = puzzles.filter(puzzle => puzzle.id !== activePuzzleId);
  activePuzzleId = null;
  if (savePuzzles()) {
    detailDialog.close();
    render();
    showStatus("Problem deleted.");
  }
});

render();

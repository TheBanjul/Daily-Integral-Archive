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
const methodsGuide = document.querySelector("#methods-guide");
const solverPanel = document.querySelector("#solver-panel");
const decodePanel = document.querySelector("#decode-panel");
const decodeStatus = document.querySelector("#decode-status");
const decodeDifficulty = document.querySelector("#decode-difficulty");
const decodeType = document.querySelector("#decode-type");
const decodeMethod = document.querySelector("#decode-method");
const decodeEvidence = document.querySelector("#decode-evidence");
const decodeSolution = document.querySelector("#decode-solution");
const decodeSort = document.querySelector("#decode-sort");
const decodeMethodCount = document.querySelector("#decode-method-count");
const decodedPuzzles = BUILTIN_PUZZLES.map(puzzle => ({
  puzzle,
  details: {
    ...window.DecodeArchive.describe(puzzle, window.GENERATED_SOLUTIONS),
    decoded: puzzle.category === "Integrals" && Boolean(archiveSolverInput(puzzle.prompt))
  }
}));
const decodedById = new Map(decodedPuzzles.map(record => [record.puzzle.id, record.details]));
const archiveSections = document.querySelectorAll(".archive-summary, .archive-panel, .day-section, .privacy-note");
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
let selectedCategory = "Integrals";
let selectedDifficulty = "All";
let isMethodsView = false;
let isDecodeView = false;
let isSolverView = false;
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
  const categories = ["All", "Integrals", "Methods", "Decode", "Engineering",
    ...CATEGORIES.slice(1).filter(category => category !== "LilyPath" && category !== "Engineering")];
  for (const category of categories) {
    const button = document.createElement("button");
    button.className = !["All", "Integrals", "Methods", "Decode", "Engineering"].includes(category)
      ? "category-button category-other"
      : "category-button";
    button.type = "button";
    button.textContent = categoryLabel(category);
    button.setAttribute("aria-pressed", String(
      category === "Methods" ? isMethodsView : category === "Decode" ? isDecodeView
        : category === "Engineering" ? isSolverView
          : !isMethodsView && !isDecodeView && !isSolverView && selectedCategory === category
    ));
    if (category === "Methods") button.setAttribute("aria-controls", "methods-guide");
    if (category === "Decode") button.setAttribute("aria-controls", "decode-panel");
    if (category === "Engineering") button.setAttribute("aria-controls", "solver-panel");
    button.addEventListener("click", () => {
      isMethodsView = category === "Methods";
      isDecodeView = category === "Decode";
      isSolverView = category === "Engineering";
      if (isDecodeView) selectedDifficulty = "All";
      if (!isMethodsView && !isDecodeView && !isSolverView) {
        selectedCategory = category;
        selectedDifficulty = "All";
      }
      render();
      categoryNav.querySelector('[aria-pressed="true"]').focus();
    });
    categoryNav.append(button);
  }

  puzzleCategory.replaceChildren();
  for (const category of CATEGORIES) {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = categoryLabel(category);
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

function categoryLabel(category) {
  return category === "Engineering" ? "Solver" : category;
}

function getDecodeFilters() {
  return {
    decoded: decodeStatus.value,
    difficulty: decodeDifficulty.value,
    type: decodeType.value,
    method: decodeMethod.value,
    evidence: decodeEvidence.value,
    solution: decodeSolution.value
  };
}

function getVisiblePuzzles() {
  if (isDecodeView) {
    return window.DecodeArchive.filter(decodedPuzzles, getDecodeFilters()).map(record => record.puzzle);
  }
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
    .sort((a, b) => {
      if (isDecodeView && decodeSort.value === "difficulty") {
        const difference = DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty);
        if (difference) return difference;
      }
      if (isDecodeView && decodeSort.value === "method") {
        const method = puzzle => {
          const details = decodedById.get(puzzle.id);
          const id = details.verified[0] || details.suggested[0];
          return window.DecodeArchive.METHODS.find(item => item.id === id)?.label || "Unclassified";
        };
        const difference = method(a).localeCompare(method(b));
        if (difference) return difference;
      }
      return a.title.localeCompare(b.title);
    });

  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("strong");
    title.textContent = isDecodeView ? "No matching built-in questions on this date." : "Nothing archived for this day yet.";
    const copy = document.createElement("p");
    copy.textContent = isDecodeView ? "Choose another date or adjust the Decode filters."
      : selectedCategory === "All"
      ? "Add one of your own problems to start filling the calendar."
      : `No ${categoryLabel(selectedCategory).toLowerCase()} problems on this date. Add one whenever you're ready.`;
    empty.append(title, copy);
    dayProblems.append(empty);
    return;
  }

  for (const puzzle of entries) {
    const button = document.createElement("button");
    button.className = isDecodeView ? "problem-card decode-card" : "problem-card";
    button.type = "button";
    button.addEventListener("click", () => isDecodeView ? openPuzzle(puzzle.id) : showPuzzleDetails(puzzle.id));

    const category = document.createElement("span");
    category.className = "problem-card-category";
    category.textContent = isDecodeView ? `${difficultyLabel(puzzle.difficulty)} · ${categoryLabel(puzzle.category)}` : categoryLabel(puzzle.category);
    const title = document.createElement("strong");
    title.textContent = puzzle.title;
    const preview = document.createElement("span");
    preview.className = "problem-card-preview";
    renderMath(preview, puzzle.prompt, true);
    button.append(category, title, preview);
    if (isDecodeView) {
      const details = decodedById.get(puzzle.id);
      const featureNames = details.types.map(id => window.DecodeArchive.TYPES.find(type => type.id === id).label);
      const nameMethods = ids => ids.map(id => window.DecodeArchive.METHODS.find(method => method.id === id).label).join(", ");
      const addDetail = (label, value) => {
        const line = document.createElement("span");
        line.className = "decode-detail";
        line.textContent = `${label}: ${value}`;
        button.append(line);
      };
      addDetail("Features", featureNames.join(", ") || "Other or not detected");
      if (details.bounds) {
        const bounds = document.createElement("span");
        bounds.className = "decode-detail decode-bounds";
        renderMath(bounds, `First integral bounds: \\(${details.bounds.lower}\\) to \\(${details.bounds.upper}\\)`);
        button.append(bounds);
      }
      if (details.verified.length) addDetail("Recorded method", nameMethods(details.verified));
      if (details.suggested.length) addDetail("Possible method, unverified", nameMethods(details.suggested));
      if (!details.verified.length && !details.suggested.length) addDetail("Method", "Not identified");
      addDetail("Solution", details.solution === "exact" ? "Exact worked solution"
        : details.solution === "numerical" ? "Numerical estimate" : "No generated solution");
      addDetail("Open", "View question and available solution");
    }
    dayProblems.append(button);
  }
}

function render() {
  const decodeLocked = isDecodeView && !canOpenDecode();
  methodsGuide.hidden = !isMethodsView;
  solverPanel.hidden = !isSolverView;
  for (const section of archiveSections) section.hidden = isMethodsView || isSolverView || decodeLocked;
  decodePanel.hidden = !isDecodeView;
  document.querySelector("#decode-lock-message").hidden = !decodeLocked;
  document.querySelector("#decode-content").hidden = decodeLocked;
  document.querySelector(".privacy-note").hidden = isMethodsView || isDecodeView || isSolverView;
  document.querySelector("#add-day-button").hidden = isDecodeView;
  renderCategories();
  if (decodeLocked) {
    if (dateDialog.open) dateDialog.close();
    return;
  }
  renderCalendar();
  renderDay();
  const count = getVisiblePuzzles().length;
  archiveCount.textContent = isDecodeView
    ? `${count} matching built-in ${count === 1 ? "question" : "questions"}`
    : `${count} ${count === 1 ? "problem" : "problems"} saved` +
      (selectedCategory === "All" ? "" : ` · ${categoryLabel(selectedCategory)}`);
  const method = window.DecodeArchive.METHODS.find(item => item.id === decodeMethod.value);
  decodeMethodCount.hidden = !isDecodeView || !method;
  if (isDecodeView && method) {
    const total = window.DecodeArchive.filter(decodedPuzzles, {
      ...getDecodeFilters(), method: "all", evidence: "all"
    }).length;
    const evidence = decodeEvidence.options[decodeEvidence.selectedIndex].textContent.toLowerCase();
    decodeMethodCount.textContent = `${count} of ${total} built-in entries match ${method.label} (${evidence}). Total reflects decode status, difficulty, feature and solution filters and includes repeated Daily questions.`;
  }
}

function canOpenDecode() {
  return window.matchMedia("(any-hover: hover) and (any-pointer: fine)").matches &&
    Math.abs(window.devicePixelRatio - 0.75) < 0.005;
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
    isDecodeView ? "Decode" : selectedCategory === "All" ? "All subjects" : categoryLabel(selectedCategory);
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
      : isDecodeView ? "No matching questions" : "Nothing added yet";
    label.append(title, status);

    const openButton = document.createElement("button");
    openButton.className = "button difficulty-open";
    openButton.type = "button";
    openButton.textContent = "Open";
    openButton.disabled = isDecodeView && !matches.length;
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
    `play.html?id=${encodeURIComponent(id)}&date=${encodeURIComponent(puzzle.date)}${isDecodeView ? "&decode=1" : ""}`;
}

function showPuzzleDetails(id) {
  const puzzle = puzzles.find(item => item.id === id);
  if (!puzzle) {
    showStatus("That problem is no longer in the archive.", true);
    return;
  }
  activePuzzleId = id;
  document.querySelector("#detail-meta").textContent =
    `${categoryLabel(puzzle.category)} · ${difficultyLabel(puzzle.difficulty)} · ${new Intl.DateTimeFormat(undefined, {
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

for (const type of window.DecodeArchive.TYPES) decodeType.add(new Option(type.label, type.id));
for (const method of window.DecodeArchive.METHODS) decodeMethod.add(new Option(method.label, method.id));
for (const control of [decodeStatus, decodeDifficulty, decodeType, decodeMethod, decodeEvidence, decodeSolution, decodeSort]) {
  control.addEventListener("change", render);
}

const solverForm = document.querySelector("#solver-form");
const solverResult = document.querySelector("#solver-result");
const solverMessage = document.querySelector("#solver-message");
const solverPreviewContainer = document.querySelector("#solver-preview-container");
const solverPreview = document.querySelector("#solver-preview");
const solverPreviewMessage = document.querySelector("#solver-preview-message");
const solverMethods = document.querySelector("#solver-methods");
const solverArchiveMessage = document.querySelector("#solver-archive-message");
const solverArchiveButton = document.querySelector("#solver-archive-button");
const solverArchiveIndex = buildSolverArchiveIndex(BUILTIN_PUZZLES, window.GENERATED_SOLUTIONS);
let solverPreviewTimer;

function readSolverPrompt() {
  const integrand = document.querySelector("#solver-integrand").value.trim();
  const lowerInput = document.querySelector("#solver-lower").value.trim();
  const upperInput = document.querySelector("#solver-upper").value.trim();
  if (!integrand || integrand.length > 300) {
    return { error: "Enter an integrand of up to 300 characters." };
  }
  const parseBound = value => {
    if (/^\+?(?:inf|infinity|\\infty)$/i.test(value)) return "\\infty";
    if (/^-(?:inf|infinity|\\infty)$/i.test(value)) return "-\\infty";
    if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return null;
    return String(Number(value));
  };
  const lower = lowerInput ? parseBound(lowerInput) : "";
  const upper = upperInput ? parseBound(upperInput) : "";
  if ((lowerInput && !lower) || (upperInput && !upper) || Boolean(lowerInput) !== Boolean(upperInput)) {
    return { error: "Enter two integer or infinity bounds, or leave both bounds empty." };
  }
  const bounds = lowerInput ? `_{${lower}}^{${upper}}` : "";
  return { prompt: `\\int${bounds} ${integrand} dx` };
}

function updateSolverPreview() {
  const { prompt, error } = readSolverPrompt();
  solverPreviewContainer.hidden = !prompt;
  solverPreviewMessage.textContent = error && document.querySelector("#solver-integrand").value.trim() ? error : "";
  solverMethods.textContent = "";
  solverArchiveMessage.textContent = "";
  solverArchiveButton.hidden = true;
  if (prompt) {
    renderMath(solverPreview, `\\[${prompt}\\]`);
    const options = [...document.querySelector("#solver-method").options];
    const supported = options.filter(option => solveUsingMethod(prompt, option.value)).map(option => option.textContent);
    solverMethods.textContent = supported.length
      ? `This solver can currently solve it using: ${supported.join(", ")}. Other methods may also work mathematically.`
      : "This solver doesn't recognize a supported method for this input. Other methods may still work mathematically.";
    if (solverArchiveIndex.has(archiveIntegralKey(prompt))) {
      solverArchiveMessage.textContent = "An exact archive match is available. Its saved solution may use a different method.";
      solverArchiveButton.hidden = false;
    }
  }
}

solverForm.addEventListener("input", () => {
  solverResult.hidden = true;
  solverMessage.textContent = "";
  solverPreviewContainer.hidden = true;
  solverMethods.textContent = "";
  solverArchiveMessage.textContent = "";
  solverArchiveButton.hidden = true;
  window.clearTimeout(solverPreviewTimer);
  solverPreviewTimer = window.setTimeout(updateSolverPreview, 200);
});
solverForm.addEventListener("submit", event => {
  event.preventDefault();
  solverResult.hidden = true;
  solverMessage.textContent = "";
  window.clearTimeout(solverPreviewTimer);
  const { prompt, error } = readSolverPrompt();
  updateSolverPreview();
  if (error) {
    solverMessage.textContent = error;
    return;
  }
  const solution = solveUsingMethod(prompt, document.querySelector("#solver-method").value);
  if (!solution) {
    solverMessage.textContent = "I can't solve this integral with that method yet. Check the input or try another method.";
    return;
  }
  renderSolverSolution(solution);
});

function renderSolverSolution(solution, puzzle = null) {
  const source = document.querySelector("#solver-source");
  source.hidden = !puzzle;
  if (puzzle) {
    const link = document.querySelector("#solver-source-link");
    link.href = `play.html?id=${encodeURIComponent(puzzle.id)}&date=${encodeURIComponent(puzzle.date)}`;
  }
  renderMath(document.querySelector("#solver-answer"), solution.answer);
  const steps = document.querySelector("#solver-steps");
  steps.replaceChildren();
  solution.steps.forEach((step, index) => {
    const section = document.createElement("section");
    section.className = "solution-step";
    const label = document.createElement("p");
    label.className = "solution-label";
    label.textContent = `STEP ${index + 1}`;
    const title = document.createElement("h4");
    title.textContent = step.title;
    const description = document.createElement("p");
    description.className = "solution-description";
    const math = document.createElement("div");
    math.className = "solution-equation";
    section.append(label, title, description, math);
    steps.append(section);
    renderMath(description, step.description);
    renderMath(math, `\\[${step.math}\\]`);
  });
  solverResult.hidden = false;
}

solverArchiveButton.addEventListener("click", () => {
  solverResult.hidden = true;
  solverMessage.textContent = "";
  const { prompt, error } = readSolverPrompt();
  if (error) {
    solverMessage.textContent = error;
    return;
  }
  const match = solverArchiveIndex.get(archiveIntegralKey(prompt));
  if (!match) {
    solverMessage.textContent = "No exact archive solution matches this integral and its bounds.";
    updateSolverPreview();
    return;
  }
  renderSolverSolution(match.solution, match.puzzle);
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
    isMethodsView = false;
    isDecodeView = false;
    isSolverView = false;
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

const initialParams = new URLSearchParams(window.location.search);
if (initialParams.get("view") === "decode") isDecodeView = true;
const solverQuestionId = initialParams.get("solverQuestion");
if (solverQuestionId) {
  const puzzle = BUILTIN_PUZZLES.find(item => item.id === solverQuestionId);
  const decoded = puzzle && puzzle.category === "Integrals" ? archiveSolverInput(puzzle.prompt) : null;
  if (decoded) {
    isSolverView = true;
    isDecodeView = false;
    document.querySelector("#solver-integrand").value = decoded.integrand;
    document.querySelector("#solver-lower").value = decoded.lower;
    document.querySelector("#solver-upper").value = decoded.upper;
    const { prompt } = readSolverPrompt();
    const method = [...document.querySelector("#solver-method").options]
      .find(option => solveUsingMethod(prompt, option.value));
    if (method) document.querySelector("#solver-method").value = method.value;
    updateSolverPreview();
  } else {
    showStatus("This question cannot be safely converted into a Solver input.", true);
  }
}
let decodeAvailable = canOpenDecode();
function updateDecodeAvailability() {
  const available = canOpenDecode();
  if (available === decodeAvailable) return;
  decodeAvailable = available;
  if (isDecodeView) render();
}
window.addEventListener("resize", updateDecodeAvailability);
window.matchMedia("(any-hover: hover) and (any-pointer: fine)").addEventListener("change", updateDecodeAvailability);
render();

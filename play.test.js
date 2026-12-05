const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const elements = new Map();
const document = {
  querySelector(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, { addEventListener() {}, dataset: {} });
    }
    return elements.get(selector);
  },
  documentElement: { dataset: {} }
};
const context = vm.createContext({
  document,
  window: { BUILTIN_PUZZLES: [], BEGINNER_PUZZLES: [], location: { search: "" } },
  URLSearchParams
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "play.js"), "utf8"), context);
const solve = context.solveIntegral;

test("includes every available source question on its mapped date", () => {
  const source = JSON.parse(fs.readFileSync(path.join(__dirname, "puzzles_1-450_1796408203905.json"), "utf8"));
  const dataContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "builtin-puzzles.js"), "utf8"), dataContext);
  const builtins = dataContext.window.BUILTIN_PUZZLES;
  const byId = new Map(builtins.map(puzzle => [puzzle.id, puzzle]));
  const records = source.results.filter(item => item.body && item.body.puzzle);
  assert.equal(builtins.length, records.length);
  assert.equal(byId.size, records.length);
  for (const record of records) {
    const id = record.day === 446 && record.difficulty === "EASY"
      ? "source-2026-12-04-integrals-easy-cos-ln-x"
      : `source-day-${record.day}-${record.difficulty.toLowerCase()}`;
    const puzzle = byId.get(id);
    assert.ok(puzzle, `Missing ${id}`);
    assert.equal(puzzle.date, new Date(Date.UTC(2026, 11, 4) + (record.day - 446) * 86400000).toISOString().slice(0, 10));
    assert.equal(puzzle.difficulty.toLowerCase(), record.difficulty.toLowerCase());
    assert.equal(puzzle.title, record.body.puzzle.title);
    if (record.day === 446 && record.difficulty === "EASY") continue;
    const prefix = String.raw`\[\displaystyle `;
    assert.ok(puzzle.prompt.startsWith(prefix) && puzzle.prompt.endsWith(String.raw`\]`));
    let body = puzzle.prompt.slice(prefix.length, -2);
    const gathered = String.raw`\begin{gathered}`;
    const endGathered = String.raw`\end{gathered}`;
    if (body.startsWith(gathered)) {
      assert.ok(body.endsWith(endGathered));
      body = body.slice(gathered.length, -endGathered.length);
    }
    assert.ok(record.body.puzzle.latex.includes(body), `Changed question text for ${id}`);
    for (const line of puzzle.attribution.split("\n").filter(Boolean)) {
      assert.ok(record.body.puzzle.latex.includes(line), `Changed attribution for ${id}`);
    }
  }
});

test("pins an exact Beginner question to each populated source date", () => {
  const data = { window: {} };
  for (const filename of ["builtin-puzzles.js", "beginner-puzzles.js"]) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, filename), "utf8"), data);
  }
  const source = new Map(data.window.BUILTIN_PUZZLES.map(puzzle => [puzzle.id, puzzle]));
  const levelsByDate = new Map();
  for (const puzzle of source.values()) {
    if (puzzle.category !== "Integrals") continue;
    if (!levelsByDate.has(puzzle.date)) levelsByDate.set(puzzle.date, new Set());
    levelsByDate.get(puzzle.date).add(puzzle.difficulty);
  }
  const dates = [...levelsByDate]
    .filter(([, levels]) => ["Easy", "Medium", "Hard"].every(level => levels.has(level)))
    .map(([date]) => date).sort();
  const beginners = Array.from(data.window.BEGINNER_PUZZLES);
  assert.deepEqual(beginners.map(puzzle => puzzle.date), dates);
  for (const [index, puzzle] of beginners.entries()) {
    const original = source.get(puzzle.sourceId);
    assert.equal(original?.difficulty, "Easy");
    assert.notEqual(original.date, puzzle.date);
    assert.equal(puzzle.prompt, original.prompt);
    assert.equal(puzzle.id, `beginner-${puzzle.date}`);
    assert.equal(puzzle.difficulty, "Beginner");
    assert.notEqual(puzzle.sourceId, beginners[index - 1]?.sourceId);
    const solution = puzzle.workedSolution;
    assert.ok(solution.answer && !solution.approximate && Number.isFinite(solution.value));
    assert.ok(solution.steps.length && solution.steps.every(step => step.title && step.math));
  }
});

test("opens a pinned Beginner question without relying on browser storage", () => {
  const data = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "beginner-puzzles.js"), "utf8"), data);
  const puzzle = data.window.BEGINNER_PUZZLES.at(-1);
  const beginnerContext = vm.createContext({
    document,
    URLSearchParams,
    window: {
      BUILTIN_PUZZLES: [],
      BEGINNER_PUZZLES: data.window.BEGINNER_PUZZLES,
      location: { search: `?id=${puzzle.id}&date=2000-01-01` },
      localStorage: { getItem() { throw new Error("Storage unavailable"); } }
    }
  });
  const playSource = fs.readFileSync(path.join(__dirname, "play.js"), "utf8");
  vm.runInContext(playSource.slice(0, playSource.lastIndexOf("\ntry {")), beginnerContext);
  assert.equal(beginnerContext.getPuzzle(), puzzle);
});

test("preserves personal problems that share a built-in signature through load and import", () => {
  const builtin = {
    id: "built-in", date: "2026-12-04", category: "Integrals", difficulty: "Easy",
    title: "Same title", prompt: "Built-in prompt", answer: "", hint: "", solution: "", attribution: ""
  };
  const personal = { ...builtin, id: "personal", prompt: "Personal prompt" };
  let saved = JSON.stringify([{ ...builtin, prompt: "Old prompt", answer: "42" }, personal]);
  const element = { classList: { toggle() {}, remove() {} } };
  class FileReader {
    addEventListener(name, callback) { this[name] = callback; }
    readAsText(file) { this.result = file; this.load(); }
  }
  const appContext = vm.createContext({
    document: { querySelector() { return element; } },
    window: {
      BUILTIN_PUZZLES: [builtin],
      BEGINNER_PUZZLES: [],
      location: { search: "" },
      localStorage: { getItem() { return saved; }, setItem(key, value) { saved = value; } },
      crypto: { randomUUID() { return "new-puzzle-id"; } },
      clearTimeout() {},
      setTimeout() {}
    },
    FileReader,
    URLSearchParams
  });
  const appSource = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  const eventsStart = appSource.indexOf('document.querySelector("#previous-month")');
  assert.ok(eventsStart > 0);
  vm.runInContext(appSource.slice(0, eventsStart), appContext);
  vm.runInContext("render = () => {}", appContext);
  let archive = JSON.parse(saved);
  assert.equal(archive.length, 2);
  assert.equal(archive.find(item => item.id === "built-in").prompt, "Built-in prompt");
  assert.equal(archive.find(item => item.id === "built-in").answer, "42");
  assert.equal(archive.find(item => item.id === "personal").prompt, "Personal prompt");
  assert.equal(appContext.isBuiltInPuzzle(personal), false);

  appContext.importArchive(saved);
  archive = JSON.parse(saved);
  assert.equal(archive.length, 2);
  assert.equal(archive.find(item => item.id === "personal").prompt, "Personal prompt");

  const noId = { ...personal, id: undefined, prompt: "Another personal prompt" };
  appContext.importArchive(JSON.stringify([noId]));
  archive = JSON.parse(saved);
  assert.equal(archive.length, 3);
  assert.equal(archive.find(item => item.id === "new-puzzle-id").prompt, "Another personal prompt");
});

test("solves the built-in logarithmic integral with displayed bounds", () => {
  const result = solve(String.raw`\[\displaystyle \int\limits_{1}^{4} \cos(\ln(x))\,dx\]`);
  assert.equal(result.answer, String.raw`\[2\bigl(\cos(\ln 4)+\sin(\ln 4)\bigr)-\frac{1}{2}\]`);
  assert.ok(result.steps.some(step => step.title === "Integrate by parts"));
  assert.ok(result.steps.some(step => step.math.includes("F(4)-F(1)")));
});

test("interprets the archive arc-length question and checks its answer", () => {
  const dataContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "builtin-puzzles.js"), "utf8"), dataContext);
  const puzzle = dataContext.window.BUILTIN_PUZZLES.find(item => item.id === "source-day-446-medium");
  const result = context.solveProblem(puzzle.prompt);
  assert.equal(result.answer, String.raw`\[e-\frac{1}{e}\]`);
  assert.ok(result.steps.some(step => step.math.includes("arcosh")));
  const expected = context.numericAnswer(result.answer).value;
  assert.ok(Math.abs(expected - (Math.E - 1 / Math.E)) < 1e-12);
  assert.equal(context.compareNumericAnswer("e-1/e", expected).status, "exact");
  assert.equal(context.compareNumericAnswer("2.4", expected).status, "rounded");
  assert.equal(context.compareNumericAnswer("2.3", expected).status, "incorrect");
  assert.equal(context.solveProblem(puzzle.prompt, true).steps.length, 0);
});

test("solves other supported cosh arc lengths without misreading different questions", () => {
  const prompt = String.raw`Find the arc length of y = \cosh(x) that lies below the horizontal line y = 2`;
  const result = context.solveProblem(prompt);
  assert.ok(Math.abs(context.numericAnswer(result.answer).value - 2 * Math.sqrt(3)) < 1e-12);
  assert.equal(context.solveProblem(prompt.replace("below", "above")), null);
  assert.equal(context.solveProblem(prompt.replace("(x)", "(2x)")), null);
  assert.equal(context.solveProblem(prompt.replace("= 2", "= 0")), null);
  assert.equal(context.solveProblem(`${prompt} and above y = 1`), null);
});

test("solves logarithm coefficient questions rather than returning the integral", () => {
  const dataContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "builtin-puzzles.js"), "utf8"), dataContext);
  const puzzle = dataContext.window.BUILTIN_PUZZLES.find(item => item.id === "source-day-445-easy");
  const result = context.solveProblem(puzzle.prompt);
  assert.equal(result.answer, String.raw`\[-2\]`);
  assert.ok(result.steps.some(step => step.math.includes(String.raw`a=\frac{1}{2},\quad b=\frac{1}{2},\quad c=-\frac{1}{2}`)));
  assert.equal(context.compareNumericAnswer("-2", context.numericAnswer(result.answer).value).status, "exact");
  assert.equal(context.solveProblem(puzzle.prompt, true).steps.length, 0);

  const reordered = puzzle.prompt.replace(/\\ln\((3|7)\)/g, (text, prime) => `\\ln(${prime === "3" ? "7" : "3"})`);
  assert.equal(context.solveProblem(reordered).answer, String.raw`\[0\]`);
  assert.equal(context.solveProblem(puzzle.prompt.replace("\\ln(7)", "\\ln(11)")), null);
  assert.equal(context.solveProblem(puzzle.prompt.replace("^{21}", "^{45}")), null);
  assert.equal(context.solveProblem(puzzle.prompt.replace("\\frac{a+b}{c}", "\\frac{a-b}{c}")), null);
});

test("solves the hyperbolic improper integral and its reflected form", () => {
  const dataContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "builtin-puzzles.js"), "utf8"), dataContext);
  const puzzle = dataContext.window.BUILTIN_PUZZLES.find(item => item.id === "source-day-446-hard");
  const result = context.solveProblem(puzzle.prompt);
  assert.equal(result.answer, String.raw`\[\pi\]`);
  assert.ok(result.steps.some(step => step.title === "Check convergence"));
  assert.ok(result.steps.some(step => step.math.includes("u_{\\pm}")));
  assert.equal(context.compareNumericAnswer("pi", Math.PI).status, "exact");
  assert.equal(context.compareNumericAnswer("3.1", Math.PI).status, "rounded");
  assert.equal(context.compareNumericAnswer("3.14", Math.PI).decimalPlaces, 2);
  assert.equal(context.formatDecimal(Math.PI, 2), "3.14");
  assert.equal(context.formatDecimal(-0.001, 2), "0.00");
  assert.equal(context.solveProblem(puzzle.prompt, true).steps.length, 0);
  const reflected = puzzle.prompt.replace("+ \\sinh(2x)", "- \\sinh(2x)").replace("+ 2\\sinh^{3}(x)", "- 2\\sinh^{3}(x)");
  assert.equal(context.solveProblem(reflected).answer, String.raw`\[\pi\]`);
  assert.equal(context.solveProblem(puzzle.prompt.replace("+ 2\\sinh^{3}(x)", "- 2\\sinh^{3}(x)")), null);
  assert.equal(context.solveProblem(puzzle.prompt.replace("+ 2}", "+ 3}")), null);
});

test("solves convergent one-sided exponential and reciprocal-power integrals", () => {
  assert.equal(solve(String.raw`\int_{0}^{\infty} e^{-2x} dx`).answer, String.raw`\[\frac{1}{2}\]`);
  assert.equal(solve(String.raw`\int_{-\infty}^{1} e^{2x} dx`).answer, String.raw`\[\frac{e^{2}}{2}\]`);
  assert.equal(solve(String.raw`\int_{1}^{\infty} x^{-2} dx`).answer, String.raw`\[1\]`);
  assert.equal(solve(String.raw`\int_{-\infty}^{-2} x^{-3} dx`).answer, String.raw`\[-\frac{1}{8}\]`);
  assert.equal(solve(String.raw`\int_{0}^{\infty} e^{2x} dx`), null);
  assert.equal(solve(String.raw`\int_{-\infty}^{\infty} e^{-2x} dx`), null);
  assert.equal(solve(String.raw`\int_{-1}^{\infty} x^{-2} dx`), null);
  assert.equal(solve(String.raw`\int_{1}^{\infty} x^{-1} dx`), null);
});

test("solves and simplifies polynomial integrals exactly", () => {
  assert.equal(solve(String.raw`\int_{0}^{1} x^2 dx`).answer, String.raw`\[\frac{1}{3}\]`);
  assert.equal(solve(String.raw`\int_{2}^{-1} -2x^{0} dx`).answer, String.raw`\[6\]`);
  assert.equal(solve(String.raw`\int x^{3} dx`).answer, String.raw`\[\frac{x^{4}}{4}+C\]`);
  assert.equal(solve(String.raw`\int 3x^2-2x+1 dx`).answer, String.raw`\[x^{3}-x^{2}+x+C\]`);
  assert.equal(solve(String.raw`\int_{0}^{2} 3x^2-2x+1 dx`).answer, String.raw`\[6\]`);
  assert.equal(solve(String.raw`\int x-x dx`).answer, String.raw`\[C\]`);
  assert.equal(solve(String.raw`\int_{0}^{100} 1000x^{12} dx`).answer,
    String.raw`\[\frac{100000000000000000000000000000}{13}\]`);
});

test("integrates elementary functions with the reverse chain rule", () => {
  assert.equal(solve(String.raw`\int\sin(2x)dx`).answer, String.raw`\[-\frac{\cos\left(2x\right)}{2}+C\]`);
  assert.equal(solve(String.raw`\int_{0}^{1}\cos(2x)dx`).answer, String.raw`\[\frac{\sin\left(2\right)}{2}\]`);
  assert.equal(solve(String.raw`\int_{1}^{0}\cos(2x)dx`).answer, String.raw`\[-\frac{\sin\left(2\right)}{2}\]`);
  assert.equal(solve(String.raw`\int e^{-2x}dx`).answer, String.raw`\[-\frac{e^{-2x}}{2}+C\]`);
  assert.equal(solve(String.raw`\int_{2}^{2}e^{2x}dx`).answer, String.raw`\[0\]`);
});

test("handles reciprocal integrals without crossing the singularity", () => {
  assert.equal(solve(String.raw`\int x^{-1}dx`).answer, String.raw`\[\ln|x|+C\]`);
  assert.equal(solve(String.raw`\int_{-4}^{-2}\frac{1}{x}dx`).answer, String.raw`\[-\ln\left(2\right)\]`);
  assert.equal(solve(String.raw`\int_{-1}^{1}x^{-1}dx`), null);
  assert.equal(solve(String.raw`\int_{0}^{2}x^{-1}dx`), null);
});

test("rejects unsupported integrals and invalid logarithm bounds", () => {
  assert.equal(solve(String.raw`\int_{0}^{4}\cos(\ln(x))dx`), null);
  assert.equal(solve(String.raw`\int \tan(x)dx`), null);
  assert.equal(solve(String.raw`\int x^{13}dx`), null);
  assert.equal(solve(String.raw`\int_{0}^{101} x^2 dx`), null);
  assert.equal(solve(String.raw`\int x^2x dx`), null);
  assert.equal(solve(String.raw`\int \sin(0x)dx`), null);
});

test("checks exact, rounded, and deliberately regrouped answers", () => {
  const prompt = String.raw`\int_{1}^{4}\cos(\ln(x))dx`;
  const solution = solve(prompt);
  const expected = context.numericAnswer(solution.answer).value;
  assert.equal(context.compareNumericAnswer("2(cos(ln(4))+sin(ln(4)))-1/2", expected).status, "exact");
  assert.equal(context.compareNumericAnswer("2cosln4+2sinln4-.5", expected).status, "exact");
  assert.equal(context.compareNumericAnswer("1.8", expected).status, "rounded");
  assert.equal(context.compareNumericAnswer("1.9", expected).status, "incorrect");
  const regrouped = context.compareNumericAnswer("2(cosln4)+sin(ln4)-1/2", expected);
  assert.equal(regrouped.status, "interpreted");
  assert.equal(regrouped.expression, "2(cosln4+sin(ln4))-1/2");
  assert.equal(context.compareNumericAnswer("2(cosln4)+sin(ln4)+1/2", expected).status, "incorrect");
  assert.equal(solve(prompt, true).steps.length, 0);
});

test("parses common math formatting and rejects malformed or unsafe input", () => {
  assert.equal(context.numericAnswer(String.raw`\[\frac{1}{2}+\sin(\pi/2)\]`).value, 1.5);
  assert.equal(context.numericAnswer(String.raw`\arctan(1)+\operatorname{atan}(1)`).value, Math.PI / 2);
  assert.equal(context.numericAnswer(String.raw`\arctanh(0.5)+\operatorname{atanh}(0.5)`).value, 2 * Math.atanh(0.5));
  assert.equal(context.numericAnswer(String.raw`\cosh(0)+\exp(0)`).value, 2);
  assert.equal(context.numericAnswer("-2^2").value, -4);
  assert.equal(context.numericAnswer("3×(2+1)").value, 9);
  assert.equal(context.numericAnswer("1/0"), null);
  assert.equal(context.numericAnswer("1/(1/0)"), null);
  assert.equal(context.numericAnswer("tan(pi/2)"), null);
  assert.equal(context.numericAnswer("2(3"), null);
  assert.equal(context.numericAnswer("globalThis.secret"), null);
  assert.equal(context.compareNumericAnswer("abc", 1.2).status, "invalid");
  assert.equal(context.compareNumericAnswer("9007199254740992", 9007199254740992).status, "unavailable");
  assert.equal(context.compareNumericAnswer("1.2", 1.15).status, "rounded");
  assert.equal(context.compareNumericAnswer("-1.2", -1.15).status, "rounded");
  assert.equal(context.formatDecimal(-0.01, 1), "0.0");
});

test("uses generated entries only for the exact prompt they solved", () => {
  const id = "generated-test";
  const generated = { prompt: "original prompt", answer: "\\[1\\]", value: 1, steps: [] };
  context.window.GENERATED_SOLUTIONS = { [id]: generated };
  assert.equal(context.getGeneratedSolution({ id, prompt: generated.prompt }), generated);
  assert.equal(context.getGeneratedSolution({ id, prompt: "edited prompt" }), null);
  assert.equal(context.getGeneratedSolution({ id: "different-id", prompt: generated.prompt }), null);
  delete context.window.GENERATED_SOLUTIONS;
});

test("ships generated solutions for archive questions not covered by the browser rules", () => {
  const data = { window: {} };
  for (const filename of ["builtin-puzzles.js", "generated-solutions.js"]) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, filename), "utf8"), data);
  }
  const puzzles = new Map(data.window.BUILTIN_PUZZLES.map(puzzle => [puzzle.id, puzzle]));
  const generated = Object.entries(data.window.GENERATED_SOLUTIONS);
  assert.ok(generated.some(([id]) => !context.solveProblem(puzzles.get(id).prompt, true)));
  assert.ok(generated.some(([, entry]) => entry.approximate));
  for (const [id, entry] of generated) {
    assert.equal(entry.prompt, puzzles.get(id).prompt, id);
    assert.match(entry.answer, /^\\\[.+\\\]$/);
    assert.ok(Number.isFinite(entry.value), id);
    assert.ok(entry.steps.length > 0 && entry.steps.every(step => step.title && step.description && step.math), id);
    if (entry.approximate) assert.match(entry.answer, /^\\\[\\approx /, id);
  }
});

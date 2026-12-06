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
const solverCore = fs.readFileSync(path.join(__dirname, "solver-core.js"), "utf8");
vm.runInContext(solverCore, context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "play.js"), "utf8"), context);
const solve = context.solveIntegral;

test("accepts exact complementary error function answers", () => {
  assert.equal(context.compareNumericAnswer("pi*e*erfc(1)", 1.3432934216467352).status, "exact");
  assert.ok(Math.abs(context.numericAnswer("erfc(-1)").value - 1.8427007929497148) < 1e-14);
  assert.ok(Math.abs(context.numericAnswer("erfc(2)").value - 0.004677734981047266) < 1e-16);
  assert.equal(context.numericAnswer("erfc(0)").value, 1);
});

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
  vm.runInContext(solverCore, beginnerContext);
  vm.runInContext(playSource.slice(0, playSource.lastIndexOf("\ntry {")), beginnerContext);
  assert.equal(beginnerContext.getPuzzle(), puzzle);
});

test("places Solver after Decode and keeps the Engineering category accessible", () => {
  function element() {
    return {
      children: [], attributes: {}, hidden: true,
      classList: { toggle() {} },
      replaceChildren() { this.children = []; },
      append(child) { this.children.push(child); },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, callback) { this[name] = callback; },
      querySelector() { return this.children.find(child => child.attributes["aria-pressed"] === "true"); },
      focus() {}
    };
  }
  const elements = new Map();
  const appContext = vm.createContext({
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
      querySelectorAll() { return []; },
      createElement: element
    },
    window: {
      BUILTIN_PUZZLES: [], BEGINNER_PUZZLES: [], location: { search: "" },
      DecodeArchive: { describe() {} },
      localStorage: { getItem() { return null; } }
    },
    URLSearchParams
  });
  const appSource = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  vm.runInContext(appSource.slice(0, appSource.indexOf('document.querySelector("#previous-month")')), appContext);
  vm.runInContext("render = () => renderCategories()", appContext);
  appContext.renderCategories();
  const buttons = elements.get("#category-nav").children;
  assert.deepEqual(buttons.map(button => button.textContent),
    ["All", "Integrals", "Methods", "Decode", "Solver", "Derivatives", "Differentials", "Limits", "Logic"]);
  assert.equal(buttons[1].attributes["aria-pressed"], "true");
  assert.ok(!buttons[4].className.includes("category-other"));
  buttons[4].click();
  assert.equal(vm.runInContext("isSolverView", appContext), true);
  assert.equal(vm.runInContext("selectedCategory", appContext), "Integrals");
  assert.equal(elements.get("#category-nav").children[4].attributes["aria-pressed"], "true");
  const solverOption = elements.get("#puzzle-category").children.find(option => option.value === "Engineering");
  assert.equal(solverOption.textContent, "Solver");
});

test("unlocks Decode only with an approximately 75% pixel ratio and computer-like pointer", () => {
  const appSource = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  const start = appSource.indexOf("function canOpenDecode()");
  const end = appSource.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start);
  const browser = { devicePixelRatio: 0.75, matchMedia: () => ({ matches: true }) };
  const appContext = vm.createContext({ window: browser });
  vm.runInContext(appSource.slice(start, end), appContext);
  assert.equal(appContext.canOpenDecode(), true);
  browser.devicePixelRatio = 1;
  assert.equal(appContext.canOpenDecode(), false);
  browser.devicePixelRatio = 0.76;
  assert.equal(appContext.canOpenDecode(), false);
  browser.devicePixelRatio = 0.75;
  browser.matchMedia = () => ({ matches: false });
  assert.equal(appContext.canOpenDecode(), false);
});

test("only returns worked solutions using the requested method", () => {
  const polynomial = String.raw`\int_{0}^{2} 3x^2-2x+1 dx`;
  const chain = String.raw`\int\sin(2x)dx`;
  const parts = String.raw`\int_{1}^{4}\cos(\ln(x))dx`;
  assert.equal(context.solveUsingMethod(polynomial, "power").answer, String.raw`\[6\]`);
  assert.equal(context.solveUsingMethod(chain, "chain").answer, String.raw`\[-\frac{\cos\left(2x\right)}{2}+C\]`);
  assert.ok(context.solveUsingMethod(parts, "parts").steps.some(step => step.title === "Integrate by parts"));
  assert.ok(context.solveUsingMethod(parts, "substitution").steps.some(step => step.title === "Make a substitution"));
  assert.equal(context.solveUsingMethod(polynomial, "parts"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int \tan(x)dx`, "chain"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{1}x^{-1}dx`, "power"), null);
  assert.throws(() => context.solveUsingMethod(polynomial, "unsupported"), /Unknown integration method/);
});

test("solves linear powers by substitution with exact bounds", () => {
  const solution = context.solveUsingMethod(String.raw`\int_{0}^{1}(2x+1)^3dx`, "substitution");
  assert.equal(solution.answer, String.raw`\[10\]`);
  assert.match(solution.steps[0].math, /u=2x\+1/);
  assert.ok(solution.steps[0].math.includes(String.raw`\int_{1}^{3}`));
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{1}(-2x+3)^2dx`, "substitution").answer, String.raw`\[\frac{13}{3}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int(0x+1)^2dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}(2x+1)^3dx`, "substitution"), null);
});

test("solves reciprocal powers without crossing zero", () => {
  assert.equal(context.solveUsingMethod(String.raw`\int x^{-2}dx`, "power").answer, String.raw`\[-x^{-1}+C\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{1}^{2}x^{-2}dx`, "power").answer, String.raw`\[\frac{1}{2}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{-1}x^{-3}dx`, "power").answer, String.raw`\[-\frac{3}{8}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{2}^{1}2x^{-3}dx`, "power").answer, String.raw`\[-\frac{3}{4}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{1}x^{-2}dx`, "power"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{1}x^{-2}dx`, "power"), null);
});

test("substitutes quadratic arguments in elementary functions", () => {
  const cases = [
    [String.raw`x\sin(x^2)`, x => x * Math.sin(x * x)],
    [String.raw`-2x\cos(-3x^2)`, x => -2 * x * Math.cos(-3 * x * x)],
    [String.raw`3xe^{2x^2}`, x => 3 * x * Math.exp(2 * x * x)]
  ];
  for (const [integrand, expected] of cases) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "substitution");
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-1, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-6, integrand);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{0}^{1} ` + integrand + " dx", "substitution");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(1) - value(0))) < 1e-10, integrand);
    assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{1} ` + integrand + " dx", "substitution").answer, String.raw`\[0\]`);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\sin(x^2)dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int x\sin(0x^2)dx`, "substitution"), null);
});

test("solves shifted elementary functions by substitution and reverse chain rule", () => {
  for (const [integrand, expected] of [
    [String.raw`3\sin(2x+1)`, x => 3 * Math.sin(2 * x + 1)],
    [String.raw`-2\cos(-3x-2)`, x => -2 * Math.cos(-3 * x - 2)],
    [String.raw`e^{-2x+3}`, x => Math.exp(-2 * x + 3)]
  ]) {
    for (const method of ["substitution", "chain"]) {
      const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", method);
      const primitive = solution.steps[1].math.split("F(x)=")[1];
      const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
      for (const x of [-1, 0, 0.7]) {
        assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-6);
      }
      const definite = context.solveUsingMethod(String.raw`\int_{1}^{-1} ` + integrand + " dx", method);
      assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(-1) - value(1))) < 1e-9);
    }
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\sin(0x+1)dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\sin(2x+1+3)dx`, "substitution"), null);
});

test("generalizes archive-style monomial substitutions", () => {
  for (const [integrand, expected] of [
    [String.raw`x^2e^{x^3}`, x => x ** 2 * Math.exp(x ** 3)],
    [String.raw`-2x^3\sin(-2x^4)`, x => -2 * x ** 3 * Math.sin(-2 * x ** 4)],
    [String.raw`3x^4\cos(2x^5)`, x => 3 * x ** 4 * Math.cos(2 * x ** 5)]
  ]) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "substitution");
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-0.5, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-7, integrand);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{1}^{-1} ` + integrand + " dx", "substitution");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(-1) - value(1))) < 1e-10, integrand);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int x^2e^{x^4}dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int x^12e^{x^13}dx`, "substitution"), null);
});

test("generalizes archive reverse-product and substitution solutions", () => {
  const cases = [
    ["productrule", String.raw`e^{x^3}(1+3x^3)`, x => Math.exp(x ** 3) * (1 + 3 * x ** 3)],
    ["productrule", String.raw`-2e^{-2x^2}(3-12x^2)`, x => -2 * Math.exp(-2 * x ** 2) * (3 - 12 * x ** 2)],
    ["substitution", String.raw`x\ln(x^2+1)`, x => x * Math.log(x * x + 1)],
    ["substitution", String.raw`-2x\ln(-2x^2+3)`, x => -2 * x * Math.log(-2 * x * x + 3)],
    ["substitution", String.raw`\frac{e^{x}(1+x)}{1+x^2e^{2x}}`, x => Math.exp(x) * (1 + x) / (1 + x * x * Math.exp(2 * x))],
    ["substitution", String.raw`\frac{2e^{-2x}(3-6x)}{1+x^2e^{-4x}}`, x => 2 * Math.exp(-2 * x) * (3 - 6 * x) / (1 + x * x * Math.exp(-4 * x))]
  ];
  for (const [method, integrand, expected] of cases) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", method);
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-0.5, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-6, integrand);
    }
    for (const [lower, upper] of [[-1, 1], [1, -1], [1, 1]]) {
      const definite = context.solveUsingMethod(String.raw`\int_{` + lower + `}^{` + upper + `}` + integrand + " dx", method);
      assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(upper) - value(lower))) < 1e-10, integrand);
    }
    assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty} ` + integrand + " dx", method), null);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int e^{x^3}(1+2x^3)dx`, "productrule"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int e^{x^3}(1+3x^2)dx`, "productrule"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{2}x\ln(x^2-1)dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{2}x\ln(-x^2+1)dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{1}x\ln(x^2)dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int x\ln(-x^2-1)dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{e^{x}(1+2x)}{1+x^2e^{2x}}dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{e^{x}(1+x)}{1+x^2e^{3x}}dx`, "substitution"), null);
});

test("archive-derived rules reproduce original exact answers", () => {
  const cases = [
    ["productrule", String.raw`\int_{0}^{1}e^{x^3}(1+3x^3)dx`, Math.E],
    ["substitution", String.raw`\int_{0}^{1}x\ln(x^2+1)dx`, Math.log(2) - 0.5],
    ["substitution", String.raw`\int_{0}^{1}\frac{e^{x}(1+x)}{1+x^2e^{2x}}dx`, Math.atan(Math.E)]
  ];
  for (const [method, prompt, expected] of cases) {
    const solution = context.solveUsingMethod(prompt, method);
    assert.ok(Math.abs(context.numericAnswer(solution.answer).value - expected) < 1e-10, prompt);
  }
});

test("selects improper limits only for supported convergent integrals", () => {
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}e^{-2x}dx`, "improper").answer, String.raw`\[\frac{1}{2}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{1}^{\infty}x^{-2}dx`, "improper").answer, String.raw`\[1\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}e^{2x}dx`, "improper"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{\infty}x^{-2}dx`, "improper"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{1}x^2dx`, "improper"), null);
});

test("substitutes quadratic powers with their derivative factor", () => {
  const solution = context.solveUsingMethod(String.raw`\int_{0}^{1}x(x^2+1)^2dx`, "substitution");
  assert.equal(solution.answer, String.raw`\[\frac{7}{6}\]`);
  assert.ok(solution.steps[0].math.includes(String.raw`du=2x\,dx`));
  assert.ok(solution.steps[0].math.includes(String.raw`\int_{1}^{2}`));
  const reversed = context.solveUsingMethod(String.raw`\int_{0}^{1}2x(-3x^2+2)^2dx`, "substitution");
  assert.equal(reversed.answer, String.raw`\[1\]`);
  assert.ok(reversed.steps[0].math.includes(String.raw`\int_{2}^{-1}`));
  assert.equal(context.solveUsingMethod(String.raw`\int(x^2+1)^2dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int x(x^3+1)^2dx`, "substitution"), null);
});

test("solves partial fractions only when distinct poles are avoided", () => {
  const prompt = String.raw`\int\frac{1}{(x+1)(x+2)}dx`;
  const solution = context.solveUsingMethod(prompt, "fractions");
  assert.ok(solution.steps[0].math.includes(String.raw`\frac{1}{x+1}-\frac{1}{x+2}`));
  assert.equal(solution.answer, String.raw`\[\ln\left|\frac{x+1}{x+2}\right|+C\]`);
  const definite = context.solveUsingMethod(String.raw`\int_{0}^{1}\frac{1}{(x+1)(x+2)}dx`, "fractions");
  assert.equal(definite.answer, String.raw`\[\left(\ln\left|\frac{2}{3}\right|\right)-\left(\ln\left|\frac{1}{2}\right|\right)\]`);
  const reversedFactors = context.solveUsingMethod(String.raw`\int\frac{2}{(x+2)(x+1)}dx`, "fractions");
  assert.equal(reversedFactors.answer, String.raw`\[-2\ln\left|\frac{x+2}{x+1}\right|+C\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{(x+1)(x+1)}dx`, "fractions"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-3}^{0}\frac{1}{(x+1)(x+2)}dx`, "fractions"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{-1}\frac{1}{(x+1)(x+2)}dx`, "fractions"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}\frac{1}{(x+1)(x+2)}dx`, "fractions"), null);
});

test("decomposes three distinct linear factors without crossing poles", () => {
  for (const [integrand, expected] of [
    [String.raw`\frac{2}{(x+1)(x+2)(x+3)}`, x => 2 / ((x + 1) * (x + 2) * (x + 3))],
    [String.raw`\frac{-3}{(x-2)(x+1)(x+4)}`, x => -3 / ((x - 2) * (x + 1) * (x + 4))]
  ]) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "fractions");
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const numeric = expression => context.numericAnswer(expression.replace(/\\ln\\left\|(.+?)\\right\|/g, String.raw`\ln(\sqrt{($1)^2})`)).value;
    const value = x => numeric(primitive.replace(/x/g, `(${x})`));
    for (const x of [0, 0.5, 1]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-7);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{1}^{0} ` + integrand + " dx", "fractions");
    assert.ok(Math.abs(numeric(definite.answer) - (value(0) - value(1))) < 1e-10);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{(x+1)(x+1)(x+2)}dx`, "fractions"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{0}\frac{1}{(x+1)(x+2)(x+3)}dx`, "fractions"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-3}^{-3}\frac{1}{(x+1)(x+2)(x+3)}dx`, "fractions"), null);
});

test("integrates linear products by parts and evaluates finite bounds", () => {
  const cases = [
    [String.raw`xe^{2x}`, x => x * Math.exp(2 * x)],
    [String.raw`-2x\sin(-3x)`, x => -2 * x * Math.sin(-3 * x)],
    [String.raw`3x\cos(2x)`, x => 3 * x * Math.cos(2 * x)]
  ];
  for (const [integrand, expected] of cases) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "parts");
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-1, 0, 0.7]) {
      const derivative = (value(x + 1e-5) - value(x - 1e-5)) / 2e-5;
      assert.ok(Math.abs(derivative - expected(x)) < 1e-7, integrand);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{-1}^{1} ` + integrand + " dx", "parts");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(1) - value(-1))) < 1e-10, integrand);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int xe^{0x}dx`, "parts"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}xe^{-x}dx`, "parts"), null);
});

test("repeats integration by parts for higher polynomial products", () => {
  const cases = [
    [String.raw`x^2e^{2x}`, x => x ** 2 * Math.exp(2 * x)],
    [String.raw`x^2e^{-x}`, x => x ** 2 * Math.exp(-x)],
    [String.raw`-2x^3\sin(-3x)`, x => -2 * x ** 3 * Math.sin(-3 * x)],
    [String.raw`3x^4\cos(2x)`, x => 3 * x ** 4 * Math.cos(2 * x)],
    [String.raw`x^8\sin(x)`, x => x ** 8 * Math.sin(x)]
  ];
  for (const [integrand, expected] of cases) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "parts");
    const primitive = solution.steps.find(step => step.title === "Combine the terms").math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-1, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-6, integrand);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{-1}^{1} ` + integrand + " dx", "parts");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(1) - value(-1))) < 1e-10, integrand);
    const reversed = context.solveUsingMethod(String.raw`\int_{1}^{-1} ` + integrand + " dx", "parts");
    assert.ok(Math.abs(context.numericAnswer(reversed.answer).value - (value(-1) - value(1))) < 1e-10, integrand);
    assert.equal(context.solveUsingMethod(String.raw`\int_{1}^{1} ` + integrand + " dx", "parts").answer, String.raw`\[0\]`);
    assert.ok(definite.steps.some(step => step.title === "Repeat integration by parts"));
  }
  assert.equal(context.solveUsingMethod(String.raw`\int x^9e^{x}dx`, "parts"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int x^2e^{0x}dx`, "parts"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}x^2e^{-x}dx`, "parts"), null);
});

test("recognizes logarithm and odd symmetry without crossing singularities", () => {
  assert.equal(context.solveUsingMethod(String.raw`\int x^{-1}dx`, "logarithm").answer, String.raw`\[\ln|x|+C\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{1}x^{-1}dx`, "logarithm"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{2}(x^3+x)dx`, "symmetry").answer, String.raw`\[0\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{2}x^3+x dx`, "symmetry").answer, String.raw`\[0\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{2}x^2+x dx`, "symmetry"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{2}x^3 dx`, "symmetry"), null);
});

test("solves linear reciprocals and rejects bounds that touch or cross a pole", () => {
  const prompt = String.raw`\int_{0}^{1}\frac{2}{2x+1}dx`;
  for (const method of ["substitution", "logarithm"]) {
    const solution = context.solveUsingMethod(prompt, method);
    assert.equal(solution.answer, String.raw`\[\ln\left|\frac{3}{1}\right|\]`);
    assert.ok(solution.steps.some(step => step.title === "Apply the logarithm rule"));
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{-2x+3}dx`, "substitution").answer,
    String.raw`\[-\frac{\ln\left|-2x+3\right|}{2}+C\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{2}\frac{1}{-2x+3}dx`, "substitution"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{1}^{0}\frac{1}{x-1}dx`, "logarithm"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{0x+1}dx`, "logarithm"), null);
});

test("integrates powers times logarithms by parts on their real domain", () => {
  for (const [integrand, expected] of [
    [String.raw`x\ln(x)`, x => x * Math.log(x)],
    [String.raw`-2x^2\ln(x)`, x => -2 * x * x * Math.log(x)],
    [String.raw`\ln(x)`, x => Math.log(x)]
  ]) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "parts");
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [0.5, 1, 2]) {
      const derivative = (value(x + 1e-5) - value(x - 1e-5)) / 2e-5;
      assert.ok(Math.abs(derivative - expected(x)) < 1e-7, integrand);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{1}^{2} ` + integrand + " dx", "parts");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(2) - value(1))) < 1e-10);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{2}x\ln(x)dx`, "parts"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-2}^{1}x\ln(x)dx`, "parts"), null);
});

test("uses symmetry for even polynomials with forward and reversed bounds", () => {
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{1}x^2+1 dx`, "symmetry").answer, String.raw`\[\frac{8}{3}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{1}^{-1}x^2+1 dx`, "symmetry").answer, String.raw`\[-\frac{8}{3}\]`);
  assert.equal(context.solveUsingMethod(String.raw`\int_{-1}^{1}x^2+x dx`, "symmetry"), null);
});

test("integrates sine and cosine squares with trigonometric identities", () => {
  for (const [integrand, expected] of [
    [String.raw`\sin^2(x)`, x => Math.sin(x) ** 2],
    [String.raw`-2\cos^{2}(-3x)`, x => -2 * Math.cos(-3 * x) ** 2]
  ]) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "trig");
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-1, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-7);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{1}^{-1} ` + integrand + " dx", "trig");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(-1) - value(1))) < 1e-10);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\sin^3(x)dx`, "trig"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\sin^2(0x)dx`, "trig"), null);
});

test("uses tangent substitution for reciprocal sums of squares", () => {
  for (const [integrand, expected] of [
    [String.raw`\frac{1}{x^2+4}`, x => 1 / (x * x + 4)],
    [String.raw`\frac{-3}{x^{2}+1}`, x => -3 / (x * x + 1)]
  ]) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", "trigsub");
    assert.ok(solution.steps[0].math.includes(String.raw`\int\,d\theta`));
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-2, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 1e-7);
    }
    const definite = context.solveUsingMethod(String.raw`\int_{0}^{2} ` + integrand + " dx", "trigsub");
    assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(2) - value(0))) < 1e-10);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{x^2+2}dx`, "trigsub"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{x^2+0}dx`, "trigsub"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty}\frac{1}{x^2+4}dx`, "trigsub"), null);
});

test("new methods produce correct primitives, bounds, and honest rejections", () => {
  const cases = [
    ["square", String.raw`\frac{2}{x^2+2x+5}`, x => 2 / (x * x + 2 * x + 5)],
    ["square", String.raw`\frac{-3}{x^2-4x+13}`, x => -3 / (x * x - 4 * x + 13)],
    ["expsub", String.raw`\frac{3e^{-2x}}{1+e^{-2x}}`, x => 3 * Math.exp(-2 * x) / (1 + Math.exp(-2 * x))],
    ["productsum", String.raw`\sin(2x)\cos(3x)`, x => Math.sin(2 * x) * Math.cos(3 * x)],
    ["productsum", String.raw`-2\cos(3x)\sin(-2x)`, x => -2 * Math.cos(3 * x) * Math.sin(-2 * x)],
    ["productsum", String.raw`\cos(x)\cos(x)`, x => Math.cos(x) ** 2],
    ["productsum", String.raw`\sin(-2x)\sin(2x)`, x => Math.sin(-2 * x) * Math.sin(2 * x)],
    ["euler", String.raw`2e^{2x}\sin(-3x)`, x => 2 * Math.exp(2 * x) * Math.sin(-3 * x)],
    ["euler", String.raw`-3e^{-x}\cos(2x)`, x => -3 * Math.exp(-x) * Math.cos(2 * x)]
  ];
  for (const [method, integrand, expected] of cases) {
    const solution = context.solveUsingMethod(String.raw`\int ` + integrand + " dx", method);
    const primitive = solution.steps[1].math.split("F(x)=")[1];
    const value = x => context.numericAnswer(primitive.replace(/x/g, `(${x})`)).value;
    for (const x of [-1, 0, 0.7]) {
      assert.ok(Math.abs((value(x + 1e-5) - value(x - 1e-5)) / 2e-5 - expected(x)) < 2e-6, integrand);
      if (method === "productsum") {
        const identity = solution.steps[0].math.split("=")[1];
        assert.ok(Math.abs(context.numericAnswer(identity.replace(/x/g, `(${x})`)).value - expected(x)) < 1e-10, integrand);
      }
    }
    for (const [lower, upper] of [[-1, 1], [1, -1], [1, 1]]) {
      const definite = context.solveUsingMethod(String.raw`\int_{` + lower + `}^{` + upper + `}` + integrand + " dx", method);
      assert.ok(Math.abs(context.numericAnswer(definite.answer).value - (value(upper) - value(lower))) < 1e-10, integrand);
    }
    assert.equal(context.solveUsingMethod(String.raw`\int_{0}^{\infty} ` + integrand + " dx", method), null);
  }
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{x^2+2x+1}dx`, "square"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{1}{x^2+x+2}dx`, "square"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\frac{e^{2x}}{1+e^{3x}}dx`, "expsub"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int\sin(0x)\cos(x)dx`, "productsum"), null);
  assert.equal(context.solveUsingMethod(String.raw`\int e^{0x}\cos(x)dx`, "euler"), null);
  assert.ok(context.solveUsingMethod(String.raw`\int e^{x}\cos(x)dx`, "euler").steps[0].math.includes(String.raw`\int\,e`));
  assert.ok(context.solveUsingMethod(String.raw`\int\frac{e^{x}}{1+e^{x}}dx`, "substitution"));
  assert.ok(context.solveUsingMethod(String.raw`\int\sin(x)\cos(2x)dx`, "trig"));
});

test("every advertised method returns a worked solution for a supported input", () => {
  const cases = [
    ["power", String.raw`\int_{0}^{1}x^2dx`, String.raw`\[\frac{1}{3}\]`],
    ["logarithm", String.raw`\int x^{-1}dx`, String.raw`\[\ln|x|+C\]`],
    ["chain", String.raw`\int\sin(2x)dx`, String.raw`\[-\frac{\cos\left(2x\right)}{2}+C\]`],
    ["substitution", String.raw`\int_{0}^{1}x(x^2+1)^2dx`, String.raw`\[\frac{7}{6}\]`],
    ["parts", String.raw`\int x\ln(x)dx`, String.raw`\[\frac{x^{2}\ln(x)}{2}-\frac{x^{2}}{4}+C\]`],
    ["fractions", String.raw`\int\frac{1}{(x+1)(x+2)}dx`, String.raw`\[\ln\left|\frac{x+1}{x+2}\right|+C\]`],
    ["trig", String.raw`\int\sin^2(x)dx`, String.raw`\[\frac{x}{2}-\frac{\sin\left(2x\right)}{4}+C\]`],
    ["trigsub", String.raw`\int\frac{1}{x^2+4}dx`, String.raw`\[\frac{\arctan\left(\frac{x}{2}\right)}{2}+C\]`],
    ["square", String.raw`\int\frac{1}{x^2+2x+2}dx`, String.raw`\[\arctan\left(\frac{x+1}{1}\right)+C\]`],
    ["expsub", String.raw`\int\frac{e^{x}}{1+e^{x}}dx`, String.raw`\[\ln\left(1+e^{x}\right)+C\]`],
    ["productsum", String.raw`\int\sin(x)\cos(x)dx`, String.raw`\[-\frac{\cos\left(2x\right)}{4}+C\]`],
    ["euler", String.raw`\int e^{x}\cos(x)dx`, String.raw`\[\frac{e^{1x}\left(\cos\left(1x\right)+\sin\left(1x\right)\right)}{2}+C\]`],
    ["productrule", String.raw`\int e^{x^3}(1+3x^3)dx`, String.raw`\[xe^{x^3}+C\]`],
    ["improper", String.raw`\int_{0}^{\infty}e^{-2x}dx`, String.raw`\[\frac{1}{2}\]`],
    ["symmetry", String.raw`\int_{-1}^{1}x^2+1 dx`, String.raw`\[\frac{8}{3}\]`]
  ];
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const select = html.match(/<select id="solver-method">([\s\S]*?)<\/select>/)[1];
  const options = [...select.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(options.slice().sort(), cases.map(([method]) => method).sort());
  for (const [method, prompt, answer] of cases) {
    const solution = context.solveUsingMethod(prompt, method);
    assert.equal(solution?.answer, answer, method);
    assert.ok(solution.steps.length > 0, method);
  }
});

test("builds the same integral for the Solver preview and solution", () => {
  const values = {
    "#solver-integrand": { value: "3x^2-2x+1" },
    "#solver-lower": { value: "" },
    "#solver-upper": { value: "" }
  };
  const appSource = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
  const start = appSource.indexOf("function readSolverPrompt()");
  const end = appSource.indexOf("function updateSolverPreview()", start);
  assert.ok(start >= 0 && end > start);
  const promptContext = vm.createContext({ document: { querySelector: selector => values[selector] } });
  vm.runInContext(appSource.slice(start, end), promptContext);
  assert.equal(promptContext.readSolverPrompt().prompt, String.raw`\int 3x^2-2x+1 dx`);
  values["#solver-lower"].value = "-inf";
  assert.match(promptContext.readSolverPrompt().error, /Enter two/);
  values["#solver-upper"].value = "inf";
  assert.equal(promptContext.readSolverPrompt().prompt, String.raw`\int_{-\infty}^{\infty} 3x^2-2x+1 dx`);
  values["#solver-upper"].value = "1.5";
  assert.match(promptContext.readSolverPrompt().error, /Enter two/);
});

test("matches archive integrals conservatively, including their bounds and TeX tokens", () => {
  const key = context.archiveIntegralKey;
  assert.equal(
    key(String.raw`\[\displaystyle\int_0^1 e^{x^{3}}\left(1+3x^{3}\right)\,dx\]`),
    key(String.raw`\int_{0}^{1} e^{x^3}(1+3x^3) dx`)
  );
  assert.equal(key(String.raw`\int_{0}^{1}x^2\,\mathrm{d}x`), key(String.raw`\int_{0}^{1}x^{2}dx`));
  assert.notEqual(key(String.raw`\int_{0}^{1}x^2dx`), key(String.raw`\int_{0}^{2}x^2dx`));
  assert.notEqual(key(String.raw`\int_{0}^{1}x^2dx`), key(String.raw`\int x^2dx`));
  assert.notEqual(key(String.raw`\int_{0}^{1}\sin x dx`), key(String.raw`\int_{0}^{1}\sinx dx`));
  assert.notEqual(key(String.raw`\int_{0}^{1}x^{12}dx`), key(String.raw`\int_{0}^{1}x^12dx`));
  assert.equal(key(String.raw`\int_{0}^{\pi}x^2dx`), null);
  assert.equal(key(String.raw`\int _{0}^{\pi}x^2dx`), null);
  assert.equal(key(String.raw`Calculate \int_{0}^{1}x^2dx`), null);
  assert.equal(key(String.raw`\int_{0}^{1}\frac{dx}{1+x^2}`), null);
});

test("decodes standalone archive questions into Solver inputs without joining TeX commands", () => {
  const decode = context.archiveSolverInput;
  const input = decode(String.raw`\[\displaystyle\int_0^1 e^{x^{3}}\left(1+3x^{3}\right)\,dx\]`);
  assert.equal(input.integrand, String.raw`e^{x^3}(1+3x^3)`);
  assert.equal(input.lower, "0");
  assert.equal(input.upper, "1");
  const trig = decode(String.raw`\int_{-\infty}^{\infty}\cos x\,dx`);
  assert.equal(trig.integrand, String.raw`\cos x`);
  assert.equal(trig.lower, String.raw`-\infty`);
  assert.equal(trig.upper, String.raw`\infty`);
  assert.equal(decode(String.raw`\int_{0}^{\pi}x^2dx`), null);
  assert.equal(decode(String.raw`\int_0^1\int_0^1 x\,dx`), null);
  assert.equal(decode(String.raw`\int_0^1 \text{unknown}\,dx`), null);
  assert.equal(decode(String.raw`\int_0^1` + "x".repeat(301) + "dx"), null);
});

test("indexes only exact worked solutions belonging to matching archive prompts", () => {
  const prompt = String.raw`\[\int_{0}^{1}x^2\,dx\]`;
  const valid = { answer: String.raw`\[\frac{1}{3}\]`, steps: [{ title: "Power", description: "Integrate.", math: "x^3/3" }] };
  const puzzle = (id, value = prompt) => ({ id, prompt: value, category: "Integrals" });
  const records = [
    puzzle("stale"), puzzle("numerical"), puzzle("no-steps"), puzzle("exact"),
    { ...puzzle("pinned", String.raw`\int_{0}^{2}x^2dx`), workedSolution: valid },
    { ...puzzle("other", String.raw`\int_{0}^{3}x^2dx`), category: "Limits", workedSolution: valid }
  ];
  const generated = {
    stale: { ...valid, prompt: "different" },
    numerical: { ...valid, prompt, approximate: true },
    "no-steps": { ...valid, prompt, steps: [] },
    exact: { ...valid, prompt }
  };
  const index = context.buildSolverArchiveIndex(records, generated);
  assert.equal(index.size, 2);
  assert.equal(index.get(context.archiveIntegralKey(String.raw`\int_{0}^{1}x^{2}dx`)).puzzle.id, "exact");
  assert.equal(index.get(context.archiveIntegralKey(String.raw`\int_{0}^{2}x^2dx`)).puzzle.id, "pinned");
  assert.equal(index.has(context.archiveIntegralKey(String.raw`\int_{0}^{3}x^2dx`)), false);
});

test("finds a real saved exact archive solution without applying it to other bounds", () => {
  const data = { window: {} };
  for (const filename of ["builtin-puzzles.js", "beginner-puzzles.js", "generated-solutions.js"]) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, filename), "utf8"), data);
  }
  const index = context.buildSolverArchiveIndex(
    [...data.window.BUILTIN_PUZZLES, ...data.window.BEGINNER_PUZZLES], data.window.GENERATED_SOLUTIONS
  );
  const prompt = String.raw`\int_{0}^{1}e^{x^3}(1+3x^3)dx`;
  const found = index.get(context.archiveIntegralKey(prompt));
  assert.equal(found.puzzle.id, "source-day-104-easy");
  assert.equal(found.solution.answer, String.raw`\[e\]`);
  assert.equal(found.solution.approximate, undefined);
  assert.equal(index.has(context.archiveIntegralKey(String.raw`\int_{0}^{2}e^{x^3}(1+3x^3)dx`)), false);
  assert.equal(index.has(context.archiveIntegralKey(String.raw`\int e^{x^3}(1+3x^3)dx`)), false);
});

test("persists practice-rule answers as exact archive solutions", () => {
  const data = { window: {} };
  for (const filename of ["builtin-puzzles.js", "generated-solutions.js"]) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, filename), "utf8"), data);
  }
  const puzzles = new Map(data.window.BUILTIN_PUZZLES.map(puzzle => [puzzle.id, puzzle]));
  for (const [id, expected] of [
    ["source-day-445-easy", -2],
    ["source-2026-12-04-integrals-easy-cos-ln-x", 1.8329694303090909],
    ["source-day-446-medium", Math.E - 1 / Math.E],
    ["source-day-446-hard", Math.PI]
  ]) {
    const solution = data.window.GENERATED_SOLUTIONS[id];
    assert.equal(solution?.prompt, puzzles.get(id)?.prompt, id);
    assert.notEqual(solution.approximate, true, id);
    assert.ok(solution.steps.length > 0, id);
    assert.ok(Math.abs(context.numericAnswer(solution.answer).value - expected) < 1e-10, id);
  }
});

test("integration methods link to exact worked examples and suitable learning resources", () => {
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const cards = [...html.matchAll(/<article class="method-card">([\s\S]*?)<\/article>/g)];
  assert.ok(cards.length > 0);
  const data = { window: {} };
  for (const filename of ["builtin-puzzles.js", "generated-solutions.js"]) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, filename), "utf8"), data);
  }
  for (const [, card] of cards) {
    const external = [...card.matchAll(/href="(https:\/\/[^"]+)"/g)];
    assert.ok(external.length, "Method is missing a learning resource");
    for (const [, url] of external) {
      assert.match(url, /^https:\/\/(?:openstax\.org|tutorial\.math\.lamar\.edu|www\.mathwords\.com|practicecalculus\.com|www\.statlect\.com|www\.math\.utoronto\.ca)\//);
    }
    const example = /href="play\.html\?id=([^&"]+)&amp;date=([^"]+)"/.exec(card);
    assert.ok(example, "Method is missing its archive link");
    const puzzle = data.window.BUILTIN_PUZZLES.find(item => item.id === example[1]);
    assert.ok(puzzle, `Missing archive question ${example[1]}`);
    assert.equal(puzzle.date, example[2]);
    const solution = data.window.GENERATED_SOLUTIONS[puzzle.id];
    assert.ok(solution && !solution.approximate && solution.prompt === puzzle.prompt && solution.steps.length,
      `Missing exact worked solution for ${puzzle.id}`);
  }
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
  assert.ok(result.steps[0].math.startsWith(String.raw`J=\int`));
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

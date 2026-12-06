const test = require("node:test");
const assert = require("node:assert/strict");
const decode = require("./decode.js");

test("records methods only from matching exact worked solutions", () => {
  const puzzle = { id: "p", prompt: String.raw`\[\int_{0}^{1}x\ln(x)\,dx\]` };
  const solution = { prompt: puzzle.prompt, steps: [{ title: "Integrate by parts" }] };
  const details = decode.describe(puzzle, { p: solution });
  assert.equal(details.solution, "exact");
  assert.deepEqual(details.verified, ["parts"]);
  assert.ok(!details.suggested.includes("parts"));

  const changed = decode.describe(puzzle, { p: { ...solution, prompt: "different" } });
  assert.equal(changed.solution, "unknown");
  assert.deepEqual(changed.verified, []);
  assert.ok(changed.suggested.includes("parts"));

  const numerical = decode.describe(puzzle, { p: { ...solution, approximate: true } });
  assert.equal(numerical.solution, "numerical");
  assert.deepEqual(numerical.verified, []);
});

test("reads bounded integrals without guessing unrecognized bounds", () => {
  const prompt = String.raw`\[\int_{\frac{\pi}{2}}^{\sqrt{3}} \sin(x)\,dx\]`;
  const details = decode.describe({ id: "p", prompt }, {});
  assert.deepEqual(details.bounds, { lower: String.raw`\frac{\pi}{2}`, upper: String.raw`\sqrt{3}` });
  assert.ok(details.types.includes("bounded"));
  assert.ok(details.types.includes("trigonometric"));
  const reversedOrder = decode.describe({ id: "p", prompt: String.raw`\int\limits^{\pi}_{0} x\,dx` }, {});
  assert.deepEqual(reversedOrder.bounds, { lower: "0", upper: String.raw`\pi` });
  const missing = decode.describe({ id: "p", prompt: String.raw`\int x\,dx` }, {});
  assert.equal(missing.bounds, null);
  assert.ok(missing.types.includes("unbounded"));
  const plainBounds = decode.describe({ id: "p", prompt: String.raw`\int_1^5 \sqrt{x}\,dx` }, {});
  assert.ok(!plainBounds.types.includes("exponential"));
});

test("does not mistake snapshots or numerical estimates for unrelated methods", () => {
  const prompt = String.raw`\[\int_0^1 x\,dx\]`;
  const snapshot = { answer: "1/2", steps: [{ title: "Apply the power rule" }] };
  const details = decode.describe({ id: "daily", prompt, workedSolution: snapshot }, {});
  assert.equal(details.solution, "exact");
  assert.deepEqual(details.verified, ["power"]);
  assert.deepEqual(details.suggested, []);
});

test("combines filters and includes suggested but not unrecorded methods", () => {
  const records = [
    { puzzle: { difficulty: "Easy" }, details: { types: ["radical"], verified: ["substitution"], suggested: [], solution: "exact" } },
    { puzzle: { difficulty: "Easy" }, details: { types: ["radical"], verified: [], suggested: ["substitution"], solution: "unknown" } },
    { puzzle: { difficulty: "Hard" }, details: { types: [], verified: [], suggested: [], solution: "unknown" } }
  ];
  const filters = { difficulty: "Easy", type: "radical", method: "substitution", evidence: "all", solution: "all" };
  assert.deepEqual(decode.filter(records, filters), records.slice(0, 2));
  assert.deepEqual(decode.filter(records, { ...filters, solution: "exact" }), [records[0]]);
  assert.deepEqual(decode.filter(records, { ...filters, evidence: "recorded" }), [records[0]]);
  assert.deepEqual(decode.filter(records, { ...filters, evidence: "suggested" }), [records[1]]);
  assert.deepEqual(decode.filter(records, { ...filters, method: "all", evidence: "recorded" }), [records[0]]);
  assert.deepEqual(decode.filter(records, { difficulty: "all", type: "other", method: "unknown", evidence: "all", solution: "unknown" }), [records[2]]);
  assert.deepEqual(decode.filter(records, { difficulty: "all", type: "other", method: "unknown", evidence: "recorded", solution: "unknown" }), []);
});

test("filters decoded and not decoded questions together with other filters", () => {
  const records = [
    { puzzle: { difficulty: "Easy" }, details: { decoded: true, types: [], verified: ["power"], suggested: [], solution: "exact" } },
    { puzzle: { difficulty: "Easy" }, details: { decoded: false, types: [], verified: ["power"], suggested: [], solution: "unknown" } },
    { puzzle: { difficulty: "Hard" }, details: { decoded: true, types: [], verified: [], suggested: [], solution: "unknown" } }
  ];
  const filters = { decoded: "all", difficulty: "all", type: "all", method: "all", evidence: "all", solution: "all" };
  assert.deepEqual(decode.filter(records, filters), records);
  assert.deepEqual(decode.filter(records, { ...filters, decoded: "decoded" }), [records[0], records[2]]);
  assert.deepEqual(decode.filter(records, { ...filters, decoded: "undecoded" }), [records[1]]);
  assert.deepEqual(decode.filter(records, { ...filters, decoded: "decoded", difficulty: "Easy", method: "power" }), [records[0]]);
  assert.deepEqual(decode.filter(records, { ...filters, decoded: "undecoded", solution: "exact" }), []);
  assert.throws(() => decode.filter(records, { ...filters, decoded: "invalid" }), /Invalid decode status/);
});

test("detects multiple integrals and does not infer a solved method from its title", () => {
  const prompt = String.raw`\int_0^1\int_0^1 f(x,y)\,dx\,dy`;
  const details = decode.describe({ id: "p", prompt, title: "Integration by parts" }, {});
  assert.ok(details.types.includes("multiple"));
  assert.equal(details.solution, "unknown");
  assert.deepEqual(details.verified, []);
});

test("classifies additional notation and recorded methods without claiming convergence", () => {
  const prompt = String.raw`\int_{0}^{\infty}\frac{\left|x\right|}{1+x^2}\,dx`;
  const details = decode.describe({ id: "p", prompt }, {
    p: { prompt, steps: [{ title: "Find and verify an antiderivative" }] }
  });
  assert.ok(details.types.includes("infinite"));
  assert.ok(details.types.includes("fraction"));
  assert.ok(details.types.includes("absolute"));
  assert.ok(details.verified.includes("antiderivative"));
  const invalidBound = decode.describe({ id: "p", prompt: String.raw`\int x\,dx+\infty` }, {});
  assert.ok(!invalidBound.types.includes("infinite"));
});

test("recognizes archive-specific exact methods only from recorded steps", () => {
  const prompt = String.raw`\int_0^1 f(x)\,dx`;
  const cases = [
    ["Use sine orthogonality", "orthogonality"],
    ["Split where the floor changes", "intervals"],
    ["Evaluate each logarithm moment", "series"],
    ["Check convergence and apply the Bessel moment", "bessel"],
    ["Represent the reciprocal as a Laplace integral", "laplace"]
  ];
  for (const [title, method] of cases) {
    const details = decode.describe({ id: "p", prompt }, { p: { prompt, steps: [{ title }] } });
    assert.ok(details.verified.includes(method), title);
    assert.deepEqual(decode.describe({ id: "p", prompt }, { p: { prompt, approximate: true, steps: [{ title }] } }).verified, []);
  }
});

(function (root) {
  const TYPES = [
    { id: "bounded", label: "Integral with detected bounds" },
    { id: "unbounded", label: "Integral bounds not detected" },
    { id: "infinite", label: "Infinite bound on first integral" },
    { id: "trigonometric", label: "Trigonometry", pattern: /\\(?:sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan)\b/ },
    { id: "hyperbolic", label: "Hyperbolic functions", pattern: /\\(?:sinh|cosh|tanh|coth|sech|csch)\b|\\(?:operatorname|text)\{(?:sech|csch)\}/ },
    { id: "logarithmic", label: "Logarithms", pattern: /\\(?:ln|log)\b/ },
    { id: "exponential", label: "Exponentials", pattern: /(?:^|[\s({+\-*/])(?:e|[2-9]|[1-9]\d+)\s*\^|\\exp\b/ },
    { id: "radical", label: "Radicals", pattern: /\\sqrt\b/ },
    { id: "fraction", label: "Fractions", pattern: /\\(?:frac|dfrac|tfrac|cfrac)\b/ },
    { id: "absolute", label: "Absolute-value notation", pattern: /\||\\(?:lvert|rvert|lVert|rVert)\b/ },
    { id: "floor", label: "Floor or ceiling", pattern: /\\(?:lfloor|lceil|rfloor|rceil)\b/ },
    { id: "series", label: "Sums or series", pattern: /\\(?:sum|prod|dots|cdots)\b|\.\.\./ },
    { id: "limit", label: "Limits", pattern: /\\lim\b/ },
    { id: "special", label: "Named or special functions", pattern: /\\(?:operatorname|Gamma|zeta)\b|K_\{/ },
    { id: "multiple", label: "Multiple integrals", pattern: /\\(?:iint|iiint)\b|\\int(?![A-Za-z])[\s\S]*\\int(?![A-Za-z])/ },
    { id: "context", label: "Word problem or context", pattern: /\\text\s*\{/ }
  ];

  const METHODS = [
    { id: "substitution", label: "Substitution", pattern: /^(?:Use substitution|Use the tangent half-angle substitution|Substitute the reciprocal difference|Substitute the exponential)/ },
    { id: "parts", label: "Integration by parts", pattern: /^(?:Integrate by parts|Repeat integration by parts)/ },
    { id: "symmetry", label: "Symmetry or reflection", pattern: /^Pair points reflected/ },
    { id: "fractions", label: "Partial fractions", pattern: /^Split into partial fractions/ },
    { id: "power", label: "Power rule", pattern: /^Apply the power rule/ },
    { id: "fourier", label: "Fourier transform", pattern: /Fourier transform/ },
    { id: "gaussian", label: "Gaussian methods", pattern: /Gaussian/ },
    { id: "beta", label: "Beta integral", pattern: /beta (?:integral|values)/i },
    { id: "laplace", label: "Laplace integral", pattern: /Laplace integral/ },
    { id: "orthogonality", label: "Sine orthogonality", pattern: /^Use sine orthogonality/ },
    { id: "series", label: "Series or logarithm moments", pattern: /^(?:Expand the rational factor|Evaluate each logarithm moment|Sum using the logarithm series|Change to logarithmic coordinates)/ },
    { id: "intervals", label: "Split at floor or ceiling changes", pattern: /^(?:Split at the integers|Split where the floor changes)/ },
    { id: "bessel", label: "Bessel moment", pattern: /Bessel moment/ },
    { id: "antiderivative", label: "Symbolic antiderivative", pattern: /^Find and verify an antiderivative$/ }
  ];

  function readArgument(text, offset) {
    while (/\s/.test(text[offset] || "")) offset += 1;
    if (text[offset] === "{") {
      let depth = 1;
      for (let end = offset + 1; end < text.length; end += 1) {
        if (text[end] === "{") depth += 1;
        if (text[end] === "}") depth -= 1;
        if (!depth) return { value: text.slice(offset + 1, end), end: end + 1 };
      }
      return null;
    }
    const match = text.slice(offset).match(/^(?:\\[A-Za-z]+|[A-Za-z0-9])/);
    return match ? { value: match[0], end: offset + match[0].length } : null;
  }

  function firstIntegralBounds(prompt) {
    const integral = /\\int(?![A-Za-z])(?:\s*\\limits\b)?/.exec(prompt);
    if (!integral) return null;
    let position = integral.index + integral[0].length;
    const bounds = {};
    for (let count = 0; count < 2; count += 1) {
      while (/\s/.test(prompt[position] || "")) position += 1;
      const marker = prompt[position];
      if ((marker !== "_" && marker !== "^") || bounds[marker]) return null;
      const argument = readArgument(prompt, position + 1);
      if (!argument) return null;
      bounds[marker] = argument.value;
      position = argument.end;
    }
    return { lower: bounds._, upper: bounds["^"] };
  }

  function describe(puzzle, generatedSolutions) {
    const prompt = puzzle.prompt;
    const bounds = firstIntegralBounds(prompt);
    const types = TYPES.filter(type => type.pattern && type.pattern.test(prompt)).map(type => type.id);
    if (bounds) types.unshift("bounded");
    else if (/\\(?:int|iint|iiint)(?![A-Za-z])/.test(prompt)) types.unshift("unbounded");
    if (bounds && /\\infty\b/.test(bounds.lower + bounds.upper)) types.push("infinite");
    const generated = generatedSolutions[puzzle.id];
    const matching = generated && generated.prompt === prompt ? generated : null;
    const solution = puzzle.workedSolution || matching;
    const exact = Boolean(solution && !solution.approximate && Array.isArray(solution.steps));
    const titles = exact ? solution.steps.map(step => step.title || "") : [];
    const verified = METHODS.filter(method => titles.some(title => method.pattern.test(title))).map(method => method.id);
    const suggested = [];
    if (/\\int(?![A-Za-z])/.test(prompt)) {
      if (/\\(?:sin|cos|tan|ln|log|sqrt|exp)\b/.test(prompt)) suggested.push("substitution");
      if (/\\(?:ln|log)\b/.test(prompt) || (/(?:^|[\s{(}])(?:x|t|u|z)(?:\^|\b)/.test(prompt) && /\\(?:sin|cos|exp)\b|e\s*\^/.test(prompt))) {
        suggested.push("parts");
      }
    }
    return {
      types,
      bounds,
      verified,
      suggested: suggested.filter(method => !verified.includes(method)),
      solution: exact ? "exact" : matching && matching.approximate ? "numerical" : "unknown"
    };
  }

  function filter(records, filters) {
    if (!["all", "recorded", "suggested"].includes(filters.evidence)) {
      throw new TypeError("Invalid method evidence filter.");
    }
    const decoded = filters.decoded ?? "all";
    if (!["all", "decoded", "undecoded"].includes(decoded)) {
      throw new TypeError("Invalid decode status filter.");
    }
    return records.filter(({ puzzle, details }) => {
      const evidence = filters.evidence;
      const methods = evidence === "recorded" ? details.verified
        : evidence === "suggested" ? details.suggested : [...details.verified, ...details.suggested];
      const matchesMethod = filters.method === "unknown"
        ? evidence === "all" && !details.verified.length && !details.suggested.length
        : filters.method === "all" ? evidence === "all" || methods.length > 0
          : methods.includes(filters.method);
      return (decoded === "all" || details.decoded === (decoded === "decoded")) &&
        (filters.difficulty === "all" || puzzle.difficulty === filters.difficulty) &&
        (filters.type === "all" || (filters.type === "other" ? !details.types.length : details.types.includes(filters.type))) &&
        matchesMethod && (filters.solution === "all" || details.solution === filters.solution);
    });
  }

  const api = { TYPES, METHODS, describe, filter };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.DecodeArchive = api;
})(typeof window !== "undefined" ? window : null);

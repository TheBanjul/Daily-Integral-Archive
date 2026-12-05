const DIFFICULTIES = ["Beginner", "Easy", "Medium", "Hard"];
const SUBJECT_LABELS = {
  Integrals: "Integral",
  Derivatives: "Derivative",
  Differentials: "Differential",
  Limits: "Limit"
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

function formatDecimal(value, places) {
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
    useGrouping: false
  }).format(value);
  return Number(formatted) === 0 ? formatted.replace(/^-/, "") : formatted;
}

const NUMERIC_FUNCTIONS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10,
  sqrt: Math.sqrt, exp: Math.exp, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh
};
const NUMERIC_FUNCTION_PATTERN = Object.keys(NUMERIC_FUNCTIONS).sort((a, b) => b.length - a.length).join("|");

function tokenizeNumericAnswer(value) {
  const input = value.normalize("NFKC").toLowerCase()
    .replace(/\\[\[\]\(\)]/g, "")
    .replace(/\\(?:left|right|bigl|bigr|displaystyle)(?![a-z])/g, "")
    .replace(/\\(?:cdot|times)/g, "*")
    .replace(/\\[,!; ]/g, "")
    .replace(/\\operatorname\{([a-z]+)\}/g, "$1")
    .replace(new RegExp(String.raw`\\(frac|pi|arc?(?:sin|cos|tan)h?|${NUMERIC_FUNCTION_PATTERN})`, "g"), "$1")
    .replace(/arc?((?:sin|cos|tan)h?)/g, "a$1")
    .replace(/π/g, "pi")
    .replace(/[−–]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[{[]/g, "(")
    .replace(/[}\]]/g, ")")
    .replace(/\s+/g, "");
  const tokens = [];
  const pattern = new RegExp(
    String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|${NUMERIC_FUNCTION_PATTERN}|frac|pi|e|[()+\-*/^]`, "gy"
  );
  while (pattern.lastIndex < input.length) {
    const position = pattern.lastIndex;
    const match = pattern.exec(input);
    if (!match) throw new SyntaxError(`Unexpected character at position ${position + 1}.`);
    tokens.push(match[0]);
    if (tokens.length > 200) throw new RangeError("The expression is too long.");
  }
  if (!tokens.length) throw new SyntaxError("The answer is empty.");
  return tokens;
}

function evaluateNumericTokens(tokens) {
  let position = 0;
  const isPrimary = token => token === "(" || token === "pi" || token === "e" ||
    token === "frac" || Object.hasOwn(NUMERIC_FUNCTIONS, token) ||
    (token !== undefined && /^(?:\d|\.)/.test(token));
  function finite(value) {
    if (!Number.isFinite(value)) throw new RangeError("The answer is not a finite real number.");
    return value;
  }

  function group() {
    if (tokens[position++] !== "(") throw new SyntaxError("Expected an opening bracket.");
    const result = sum();
    if (tokens[position++] !== ")") throw new SyntaxError("Expected a closing bracket.");
    return result;
  }
  function primary() {
    const token = tokens[position++];
    if (token === "(") {
      position -= 1;
      return group();
    }
    if (token === "pi") return Math.PI;
    if (token === "e") return Math.E;
    if (token === "frac") {
      const numerator = group();
      const denominator = group();
      if (denominator === 0) throw new RangeError("Cannot divide by zero.");
      return finite(numerator / denominator);
    }
    if (Object.hasOwn(NUMERIC_FUNCTIONS, token)) {
      const argument = unary();
      if (token === "tan" && Math.abs(Math.cos(argument)) < 1e-15) {
        throw new RangeError("Tangent is undefined at this value.");
      }
      return finite(NUMERIC_FUNCTIONS[token](argument));
    }
    if (token !== undefined && /^(?:\d|\.)/.test(token)) return finite(Number(token));
    throw new SyntaxError("Expected a number or function.");
  }
  function power() {
    let result = primary();
    if (tokens[position] === "^") {
      position += 1;
      result = finite(Math.pow(result, unary()));
    }
    return result;
  }
  function unary() {
    if (tokens[position] === "+" || tokens[position] === "-") {
      const sign = tokens[position++] === "-" ? -1 : 1;
      return sign * unary();
    }
    return power();
  }
  function product() {
    let result = unary();
    while (tokens[position] === "*" || tokens[position] === "/" || isPrimary(tokens[position])) {
      const operator = tokens[position] === "*" || tokens[position] === "/" ? tokens[position++] : "*";
      const right = unary();
      if (operator === "/" && right === 0) throw new RangeError("Cannot divide by zero.");
      result = finite(operator === "/" ? result / right : result * right);
    }
    return result;
  }
  function sum() {
    let result = product();
    while (tokens[position] === "+" || tokens[position] === "-") {
      const operator = tokens[position++];
      const right = product();
      result = finite(operator === "+" ? result + right : result - right);
    }
    return result;
  }
  const result = sum();
  if (position !== tokens.length) throw new SyntaxError("Unexpected token in answer.");
  return finite(result);
}

function numericAnswer(value) {
  try {
    const tokens = tokenizeNumericAnswer(value);
    return { tokens, value: evaluateNumericTokens(tokens) };
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof RangeError)) throw error;
    return null;
  }
}

function regroupedAnswers(tokens) {
  const candidates = [];
  const openings = [];
  const functions = new Set(Object.keys(NUMERIC_FUNCTIONS));
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] === "(") openings.push(index);
    if (tokens[index] !== ")") continue;
    const start = openings.pop();
    if (start === undefined || start === 0 || !/^(?:\d|\.)/.test(tokens[start - 1]) ||
        !["+", "-"].includes(tokens[index + 1]) || !functions.has(tokens[index + 2])) continue;
    let end = index + 2;
    while (functions.has(tokens[end])) end += 1;
    if (tokens[end] === "(") {
      let depth = 1;
      end += 1;
      while (end < tokens.length && depth) {
        if (tokens[end] === "(") depth += 1;
        if (tokens[end] === ")") depth -= 1;
        end += 1;
      }
      if (depth) continue;
    } else if (tokens[end] && (/^(?:\d|\.)/.test(tokens[end]) || ["pi", "e"].includes(tokens[end]))) {
      end += 1;
    } else {
      continue;
    }
    candidates.push([...tokens.slice(0, index), ...tokens.slice(index + 1, end), ")", ...tokens.slice(end)]);
  }
  return candidates;
}

function compareNumericAnswer(guess, expected) {
  const parsed = numericAnswer(guess);
  if (!parsed) return { status: "invalid" };
  if (!Number.isFinite(expected) || Math.abs(expected) > Number.MAX_SAFE_INTEGER) return { status: "unavailable" };
  const matches = value => Math.abs(value - expected) <= 1e-10 * Math.max(Math.abs(expected), 1e-6);
  if (matches(parsed.value)) return { status: "exact" };
  const normalized = guess.normalize("NFKC").trim().replace(/[−–]/g, "-");
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    for (const places of [2, 1]) {
      if (parsed.value === Number(formatDecimal(expected, places))) {
        return { status: "rounded", decimalPlaces: places };
      }
    }
  }
  for (const candidate of regroupedAnswers(parsed.tokens)) {
    try {
      if (matches(evaluateNumericTokens(candidate))) return { status: "interpreted", expression: candidate.join("") };
    } catch (error) {
      if (!(error instanceof SyntaxError) && !(error instanceof RangeError)) throw error;
    }
  }
  return { status: "incorrect" };
}

function toggleReveal(panel, button, content, value, openText, closeText, emptyText) {
  const isOpening = panel.hidden;
  renderMath(content, value || emptyText);
  panel.hidden = !isOpening;
  button.textContent = isOpening ? closeText : openText;
}

function reduceFraction(numerator, denominator) {
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return [numerator / a, denominator / a];
}

function formatProduct(numerator, denominator, factor = "") {
  [numerator, denominator] = reduceFraction(numerator, denominator);
  if (numerator === 0n) return "0";
  const sign = numerator < 0n ? "-" : "";
  const absolute = numerator < 0n ? -numerator : numerator;
  const coefficient = absolute === 1n && factor ? "" : `${absolute}`;
  const product = `${coefficient}${factor}`;
  return denominator === 1n ? `${sign}${product}` : `${sign}\\frac{${product}}{${denominator}}`;
}

function joinTerms(terms) {
  const nonzero = terms.filter(term => term !== "0");
  return nonzero.map((term, index) => index && !term.startsWith("-") ? `+${term}` : term).join("") || "0";
}

function parsePolynomial(expression) {
  const terms = new Map();
  const pattern = /([+-]?)(?:(\d*)x(?:\^(?:\{(\d+)\}|(\d+)))?|(\d+))/gy;
  let position = 0;
  let count = 0;
  while (position < expression.length) {
    if (position && expression[position] !== "+" && expression[position] !== "-") return null;
    pattern.lastIndex = position;
    const match = pattern.exec(expression);
    if (!match || ++count > 20) return null;
    const [, sign, digits, bracedPower, power, constant] = match;
    const hasX = constant === undefined;
    const coefficient = Number((sign === "-" ? "-" : "") + (hasX ? digits || "1" : constant));
    const exponent = hasX ? Number(bracedPower || power || "1") : 0;
    if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 || exponent > 12) return null;
    terms.set(exponent, (terms.get(exponent) || 0n) + BigInt(coefficient));
    position = pattern.lastIndex;
  }
  return count ? [...terms].sort((a, b) => b[0] - a[0]) : null;
}

function solveArcLength(prompt, answerOnly = false) {
  const expression = prompt
    .replace(/\\(?:\[|\]|\(|\)|displaystyle|left|right|begin\{gathered\}|end\{gathered\})/g, "")
    .replace(/\\text\{([^{}]*)\}/g, "$1")
    .replace(/\\\\(?:\[[^\]]*\])?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = expression.match(
    /^(?:find|calculate|determine)\s+the\s+arc\s+length\s+of\s+y\s*=\s*\\?cosh\s*(?:\(\s*x\s*\)|x)\s+(?:that|which)\s+lies\s+below\s+the\s+horizontal\s+line\s+y\s*=\s*(.+)$/i
  );
  if (!match) return null;

  const height = match[1].trim().replace(/\.$/, "");
  const parsedHeight = numericAnswer(height);
  if (!parsedHeight || parsedHeight.value < 1 || parsedHeight.value > Number.MAX_SAFE_INTEGER) return null;

  const symmetricExponential = height.replace(/\s+/g, "").match(
    /^\\frac\{(e(?:\^\{[1-9]\d*\})?)\}\{2\}\+\\frac\{1\}\{2\1\}$/
  );
  const answer = symmetricExponential
    ? `${symmetricExponential[1]}-\\frac{1}{${symmetricExponential[1]}}`
    : `2\\sqrt{\\left(${height}\\right)^{2}-1}`;
  const steps = answerOnly ? [] : [
    {
      title: "Find where the curve meets the line",
      description: "The curve is symmetric about the y-axis. The portion below the line lies between the two intersection points.",
      math: `c=${height},\\qquad \\cosh x=c,\\qquad x=\\pm\\operatorname{arcosh}(c)`
    },
    {
      title: "Set up the arc length integral",
      description: "Differentiate the curve, then use the arc length formula and the identity \\(1+\\sinh^2 x=\\cosh^2 x\\). Since \\(\\cosh x>0\\), the square root is \\(\\cosh x\\).",
      math: "y'=\\sinh x,\\qquad L=\\int_{-\\operatorname{arcosh}(c)}^{\\operatorname{arcosh}(c)}\\sqrt{1+\\sinh^2 x}\\,dx"
    },
    {
      title: "Evaluate and simplify",
      description: "Use symmetry and integrate. The positive square root follows because the upper intersection is nonnegative.",
      math: `L=2\\sinh\\bigl(\\operatorname{arcosh}(c)\\bigr)=2\\sqrt{c^2-1}=${answer}`
    }
  ];
  return { answer: `\\[${answer}\\]`, steps };
}

function solveLogCoefficientProblem(prompt, answerOnly = false) {
  const expression = prompt
    .replace(/\\(?:\[|\]|displaystyle|begin\{gathered\}|end\{gathered\})/g, "")
    .replace(/\\text\{([^{}]*)\}/g, "$1")
    .replace(/\\\\(?:\[[^\]]*\])?/g, "")
    .replace(/\\[,!; ]|\s+|\$/g, "");
  const match = expression.match(
    /^Let\\int_\{(\d+)\}\^\{(\d+)\}\\frac\{1\}\{x\\sqrt\{x\+(\d+)\}\}dx=a\\ln\((\d+)\)\+b\\ln\((\d+)\)\+c\\ln\((\d+)\)wherea,b,carerational\.Calculate\\frac\{a\+b\}\{c\}\.?$/i
  );
  if (!match) return null;
  const [lower, upper, offset, ...primes] = match.slice(1).map(Number);
  if (![lower, upper, offset, ...primes].every(value => Number.isSafeInteger(value) && value <= 1000000) ||
      lower <= 0 || upper <= lower || offset <= 0 || new Set(primes).size !== 3) return null;
  const isPrime = value => {
    if (value < 2) return false;
    for (let divisor = 2; divisor * divisor <= value; divisor += 1) {
      if (value % divisor === 0) return false;
    }
    return true;
  };
  if (!primes.every(isPrime)) return null;

  const root = Math.sqrt(offset);
  const start = Math.sqrt(lower + offset);
  const end = Math.sqrt(upper + offset);
  if (![root, start, end].every(Number.isInteger)) return null;

  const numerators = [end - root, start + root];
  const denominators = [end + root, start - root];
  const exponents = primes.map(() => 0);
  for (const [factors, sign] of [[numerators, 1], [denominators, -1]]) {
    for (const factor of factors) {
      let remaining = factor;
      primes.forEach((prime, index) => {
        while (remaining % prime === 0) {
          exponents[index] += sign;
          remaining /= prime;
        }
      });
      if (remaining !== 1) return null;
    }
  }
  if (exponents[2] === 0) return null;

  const answer = formatProduct(BigInt(exponents[0] + exponents[1]), BigInt(exponents[2]));
  const coefficients = exponents.map(exponent => formatProduct(BigInt(exponent), BigInt(root)));
  const logTerms = joinTerms(exponents.map((exponent, index) =>
    formatProduct(BigInt(exponent), BigInt(root), `\\ln(${primes[index]})`)
  ));
  const steps = answerOnly ? [] : [
    {
      title: "Substitute for the square root",
      description: "Replace the square root with t and change both integration bounds.",
      math: `t=\\sqrt{x+${offset}},\\quad x=t^2-${offset},\\quad dx=2t\\,dt,\\quad I=\\int_{${start}}^{${end}}\\frac{2}{t^2-${offset}}\\,dt`
    },
    {
      title: "Use partial fractions",
      description: "Factor the denominator, then integrate the two reciprocal terms.",
      math: `\\frac{2}{t^2-${offset}}=\\frac{1}{${root}}\\left(\\frac{1}{t-${root}}-\\frac{1}{t+${root}}\\right),\\quad I=\\frac{1}{${root}}\\ln\\left(\\frac{(${end}-${root})(${start}+${root})}{(${end}+${root})(${start}-${root})}\\right)`
    },
    {
      title: "Identify the logarithm coefficients",
      description: "Factor the logarithm's argument into the specified primes and compare coefficients.",
      math: `I=${logTerms},\\quad a=${coefficients[0]},\\quad b=${coefficients[1]},\\quad c=${coefficients[2]}`
    },
    {
      title: "Calculate the requested expression",
      description: "Substitute the coefficients into the expression requested in the question.",
      math: `\\frac{a+b}{c}=${answer}`
    }
  ];
  return { answer: `\\[${answer}\\]`, steps };
}

function solveProblem(prompt, answerOnly = false) {
  return solveArcLength(prompt, answerOnly) || solveLogCoefficientProblem(prompt, answerOnly) || solveIntegral(prompt, answerOnly);
}

function solveImproperIntegral(lowerText, upperText, integrand, answerOnly) {
  const finish = (answer, steps) => ({ answer: `\\[${answer}\\]`, steps: answerOnly ? [] : steps });
  const hyperbolic = integrand.match(
    /^\\frac\{\\cosh\^\{3\}\(x\)([+-])\\sinh\(2x\)\}\{\\sinh\^\{4\}\(x\)([+-])2\\sinh\^\{3\}\(x\)\+2\}$/
  );
  if (lowerText === "-\\infty" && upperText === "\\infty" && hyperbolic && hyperbolic[1] === hyperbolic[2]) {
    const sign = hyperbolic[1] === "-" ? "-" : "";
    return finish("\\pi", [
      {
        title: "Substitute a hyperbolic function",
        description: "Use the hyperbolic identities to turn the integrand into a rational function. If the substitution reverses the bounds, reverse them back.",
        math: `t=${sign}\\sinh x,\\quad dt=${sign}\\cosh x\\,dx,\\quad I=\\int_{-\\infty}^{\\infty}\\frac{(t+1)^2}{t^4+2t^3+2}\\,dt`
      },
      {
        title: "Check convergence",
        description: "Put u = t + 1. The denominator is positive everywhere, and the integrand decays like 1/u² at both ends, so the improper integral converges.",
        math: "I=\\int_{-\\infty}^{\\infty}\\frac{u^2}{(u^2-u-1)^2+u^2}\\,du"
      },
      {
        title: "Transform both branches",
        description: "On the positive and negative u branches, w runs from negative to positive infinity. The derivatives of the two inverse branches add to 1.",
        math: "w=u-\\frac1u,\\quad u_{\\pm}=\\frac{w\\pm\\sqrt{w^2+4}}2,\\quad \\frac{du_+}{dw}+\\frac{du_-}{dw}=1"
      },
      {
        title: "Evaluate the limits",
        description: "Combine both branches and evaluate the arctangent at the infinite bounds.",
        math: "I=\\int_{-\\infty}^{\\infty}\\frac{dw}{(w-1)^2+1}=\\left[\\arctan(w-1)\\right]_{-\\infty}^{\\infty}=\\pi"
      }
    ]);
  }

  const forward = upperText === "\\infty" && /^-?\d+$/.test(lowerText);
  const backward = lowerText === "-\\infty" && /^-?\d+$/.test(upperText);
  if (!forward && !backward) return null;
  const bound = Number(forward ? lowerText : upperText);
  if (!Number.isSafeInteger(bound) || Math.abs(bound) > 100) return null;

  const exponential = integrand.match(/^([+-]?\d*)e\^\{([+-]?\d*)x\}$/);
  if (exponential) {
    const coefficient = exponential[1] === "" || exponential[1] === "+" ? 1 : exponential[1] === "-" ? -1 : Number(exponential[1]);
    const frequency = exponential[2] === "" || exponential[2] === "+" ? 1 : exponential[2] === "-" ? -1 : Number(exponential[2]);
    if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
        !Number.isSafeInteger(frequency) || Math.abs(frequency) > 100 || !frequency ||
        (forward ? frequency >= 0 : frequency <= 0)) return null;
    const factor = bound === 0 ? "" : `e^{${frequency * bound}}`;
    const answer = formatProduct(BigInt(forward ? -coefficient : coefficient), BigInt(frequency), factor);
    return finish(answer, [{
      title: "Evaluate the improper limit",
      description: "The exponential tends to zero at the infinite bound, so the integral converges.",
      math: `F(x)=${formatProduct(BigInt(coefficient), BigInt(frequency), `e^{${frequency}x}`)},\\qquad I=${answer}`
    }]);
  }

  const power = integrand.match(/^([+-]?\d*)(?:x\^\{-(\d+)\}|\\frac\{1\}\{x\^\{(\d+)\}\})$/);
  if (!power) return null;
  const coefficient = power[1] === "" || power[1] === "+" ? 1 : power[1] === "-" ? -1 : Number(power[1]);
  const exponent = Number(power[2] || power[3]);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 || exponent <= 1 || exponent > 12 ||
      (forward ? bound <= 0 : bound >= 0)) return null;
  const denominator = BigInt(exponent - 1) * BigInt(bound) ** BigInt(exponent - 1);
  const answer = formatProduct(BigInt(forward ? coefficient : -coefficient), denominator);
  return finish(answer, [{
    title: "Apply the power rule and take the limit",
    description: "The antiderivative tends to zero at the infinite bound. The interval stays away from the singularity at zero.",
    math: `F(x)=${formatProduct(BigInt(-coefficient), BigInt(exponent - 1), `x^{-${exponent - 1}}`)},\\qquad I=${answer}`
  }]);
}

function solveIntegral(prompt, answerOnly = false) {
  const expression = prompt
    .replace(/\\\[|\\\]|\\\(|\\\)|\$\$/g, "")
    .replace(/\\(?:displaystyle|limits|left|right)(?![A-Za-z])|\\[,!; ]|\s+/g, "");
  const match = expression.match(/^\\int(?:_\{(-?\d+|-?\\infty)\}\^\{(-?\d+|-?\\infty)\})?(.+)dx$/);
  if (!match) return null;

  const [, lowerText, upperText, integrand] = match;
  if (lowerText && (lowerText.includes("\\infty") || upperText.includes("\\infty"))) {
    return solveImproperIntegral(lowerText, upperText, integrand, answerOnly);
  }
  const definite = lowerText !== undefined;
  const lower = definite ? Number(lowerText) : null;
  const upper = definite ? Number(upperText) : null;
  if (definite && (!Number.isSafeInteger(lower) || !Number.isSafeInteger(upper))) return null;

  const finish = (answer, steps) => ({ answer: `\\[${answer}\\]`, steps });
  if (integrand === "\\cos(\\ln(x))") {
    if (definite && (lower <= 0 || upper <= 0)) return null;
    const antiderivative = "\\frac{x}{2}\\bigl(\\cos(\\ln x)+\\sin(\\ln x)\\bigr)";
    const term = (value, sign) => value === 1
      ? formatProduct(BigInt(sign), 2n)
      : formatProduct(BigInt(value * sign), 2n, `\\bigl(\\cos(\\ln ${value})+\\sin(\\ln ${value})\\bigr)`);
    const answer = definite
      ? lower === upper ? "0" : joinTerms([term(upper, 1), term(lower, -1)])
      : `${antiderivative}+C`;
    const steps = answerOnly ? [] : [
      { title: "Make a substitution", description: "Let \\(u=\\ln x\\), so \\(x=e^u\\) and \\(dx=e^u\\,du\\).", math: "I=\\int e^u\\cos u\\,du" },
      { title: "Integrate by parts", description: "Apply integration by parts twice and collect the original integral.", math: "I=e^u\\cos u+\\int e^u\\sin u\\,du,\\qquad \\int e^u\\sin u\\,du=e^u\\sin u-I" },
      { title: "Solve and substitute back", description: "Solve for the integral, then replace \\(u\\) with \\(\\ln x\\). The antiderivative is valid for \\(x>0\\).", math: `F(x)=${antiderivative}` }
    ];
    if (definite && !answerOnly) steps.push({ title: "Evaluate the bounds", description: "Subtract the value at the lower bound from the value at the upper bound.", math: `F(${upper})-F(${lower})=${answer}` });
    return finish(answer, steps);
  }

  const reciprocal = integrand.match(/^([+-]?\d*)(?:\\frac\{1\}\{x\}|x\^\{-1\})$/);
  if (reciprocal) {
    const coefficient = reciprocal[1] === "" || reciprocal[1] === "+" ? 1 : reciprocal[1] === "-" ? -1 : Number(reciprocal[1]);
    if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
        (definite && Math.min(lower, upper) <= 0 && Math.max(lower, upper) >= 0)) return null;
    const primitive = formatProduct(BigInt(coefficient), 1n, "\\ln|x|");
    let answer = primitive === "0" ? "C" : `${primitive}+C`;
    const steps = answerOnly ? [] : [{ title: "Apply the logarithm rule", description: "The antiderivative of \\(1/x\\) is \\(\\ln|x|\\) on either side of zero.", math: `F(x)=${primitive}` }];
    if (definite) {
      let [ratioNumerator, ratioDenominator] = reduceFraction(BigInt(Math.abs(upper)), BigInt(Math.abs(lower)));
      const inverse = ratioNumerator < ratioDenominator;
      if (inverse) [ratioNumerator, ratioDenominator] = [ratioDenominator, ratioNumerator];
      const argument = ratioDenominator === 1n ? `${ratioNumerator}` : `\\frac{${ratioNumerator}}{${ratioDenominator}}`;
      answer = ratioNumerator === ratioDenominator || !coefficient
        ? "0"
        : formatProduct(BigInt(inverse ? -coefficient : coefficient), 1n, `\\ln\\left(${argument}\\right)`);
      if (!answerOnly) steps.push({ title: "Evaluate the bounds", description: "Subtract the logarithms and combine them into a single logarithm.", math: `F(${upper})-F(${lower})=${answer}` });
    }
    return finish(answer, steps);
  }

  const elementary = integrand.match(/^([+-]?\d*)(?:\\(sin|cos)\(([+-]?\d*)x\)|e\^\{([+-]?\d*)x\})$/);
  if (elementary) {
    const coefficient = elementary[1] === "" || elementary[1] === "+" ? 1 : elementary[1] === "-" ? -1 : Number(elementary[1]);
    const frequencyText = elementary[3] === undefined ? elementary[4] : elementary[3];
    const frequency = frequencyText === "" || frequencyText === "+" ? 1 : frequencyText === "-" ? -1 : Number(frequencyText);
    if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 || !Number.isSafeInteger(frequency) || !frequency || Math.abs(frequency) > 100 ||
        (definite && (Math.abs(lower) > 100 || Math.abs(upper) > 100))) return null;
    const kind = elementary[2] || "exp";
    const numerator = BigInt(coefficient * (kind === "sin" ? -1 : 1));
    const denominator = BigInt(frequency);
    const functionName = kind === "sin" ? "cos" : kind === "cos" ? "sin" : "exp";
    const functionAt = arg => functionName === "exp" ? `e^{${arg}}` : `\\${functionName}\\left(${arg}\\right)`;
    const argument = frequency === 1 ? "x" : frequency === -1 ? "-x" : `${frequency}x`;
    const primitive = formatProduct(numerator, denominator, functionAt(argument));
    let answer = primitive === "0" ? "C" : `${primitive}+C`;
    const steps = answerOnly ? [] : [{ title: "Use the reverse chain rule", description: "Integrate the outer function and divide by the coefficient of \\(x\\).", math: `F(x)=${primitive}` }];
    if (definite) {
      const valueAt = value => value === 0 ? functionName === "sin" ? "0" : "1" : functionAt(`${frequency * value}`);
      const upperValue = valueAt(upper);
      const lowerValue = valueAt(lower);
      const difference = upperValue === lowerValue ? "0" : joinTerms([upperValue, lowerValue === "0" ? "0" : `-${lowerValue}`]);
      const factor = upperValue === "0" ? lowerValue : lowerValue === "0" ? upperValue : `\\bigl(${difference}\\bigr)`;
      answer = difference === "0" ? "0" : formatProduct(upperValue === "0" ? -numerator : numerator, denominator, factor);
      if (!answerOnly) steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.", math: `F(${upper})-F(${lower})=${answer}` });
    }
    return finish(answer, steps);
  }

  const polynomial = parsePolynomial(integrand);
  if (!polynomial || (definite && (Math.abs(lower) > 100 || Math.abs(upper) > 100))) return null;
  const primitive = joinTerms(polynomial.map(([exponent, coefficient]) => {
    const next = exponent + 1;
    return formatProduct(coefficient, BigInt(next), next === 1 ? "x" : `x^{${next}}`);
  }));
  const steps = answerOnly ? [] : [{ title: "Apply the power rule", description: "Integrate each term separately and simplify the coefficients.", math: `F(x)=${primitive}` }];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (definite) {
    let numerator = 0n;
    let denominator = 1n;
    for (const [exponent, coefficient] of polynomial) {
      const next = BigInt(exponent + 1);
      const difference = BigInt(upper) ** next - BigInt(lower) ** next;
      [numerator, denominator] = reduceFraction(numerator * next + coefficient * difference * denominator, denominator * next);
    }
    answer = formatProduct(numerator, denominator);
    if (!answerOnly) steps.push({ title: "Evaluate the bounds", description: "Subtract the lower value from the upper value and reduce the result.", math: `F(${upper})-F(${lower})=${answer}` });
  }
  return finish(answer, steps);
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
    `index.html?date=${encodeURIComponent(puzzle.date || "")}`;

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

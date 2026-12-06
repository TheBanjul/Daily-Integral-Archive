function formatDecimal(value, places) {
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
    useGrouping: false
  }).format(value);
  return Number(formatted) === 0 ? formatted.replace(/^-/, "") : formatted;
}

function complementaryErrorFunction(value) {
  if (value < 0) return 2 - complementaryErrorFunction(-value);
  if (value === 0) return 1;
  if (value > 27) return 0;
  const x = value * value;
  const factor = Math.exp(-x + 0.5 * Math.log(x) - 0.5 * Math.log(Math.PI));
  if (x < 1.5) {
    let term = 2;
    let sum = term;
    for (let n = 1; n <= 200; n += 1) {
      term *= x / (n + 0.5);
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * 1e-15) return 1 - factor * sum;
    }
  } else {
    let b = x + 0.5;
    let c = 1e300;
    let d = 1 / b;
    let fraction = d;
    for (let n = 1; n <= 200; n += 1) {
      const numerator = -n * (n - 0.5);
      b += 2;
      d = b + numerator * d;
      if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + numerator / c;
      if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      const change = c * d;
      fraction *= change;
      if (Math.abs(change - 1) <= 1e-15) return factor * fraction;
    }
  }
  throw new RangeError("The complementary error function did not converge.");
}

const NUMERIC_FUNCTIONS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10,
  sqrt: Math.sqrt, exp: Math.exp, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh, erfc: complementaryErrorFunction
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

function integratePolynomialBounds(polynomial, lower, upper) {
  let numerator = 0n;
  let denominator = 1n;
  for (const [exponent, coefficient] of polynomial) {
    const next = BigInt(exponent + 1);
    const difference = BigInt(upper) ** next - BigInt(lower) ** next;
    [numerator, denominator] = reduceFraction(numerator * next + coefficient * difference * denominator, denominator * next);
  }
  return formatProduct(numerator, denominator);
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

function parseIntegralPrompt(prompt) {
  const expression = prompt
    .replace(/\\\[|\\\]|\\\(|\\\)|\$\$/g, "")
    .replace(/\\(?:displaystyle|limits|left|right)(?![A-Za-z])|\\[,!; ]|\s+/g, "");
  const match = expression.match(/^\\int(?:_\{(-?\d+|-?\\infty)\}\^\{(-?\d+|-?\\infty)\})?(.+)dx$/);
  return match ? { lowerText: match[1], upperText: match[2], integrand: match[3] } : null;
}

function archiveIntegralKey(prompt) {
  const expression = prompt.trim().replace(/^\\\[|\\\]$/g, "");
  const tokens = expression.match(/\\[A-Za-z]+|\\[^A-Za-z]|[^\s]/g);
  if (!tokens) return null;
  const ignored = new Set(["\\displaystyle", "\\limits", "\\left", "\\right", "\\,", "\\!", "\\;", "\\:", "\\ "]);
  const parts = tokens.filter(token => !ignored.has(token));
  if (parts.shift() !== "\\int") return null;
  let position = 0;
  function readBound(marker) {
    if (parts[position++] !== marker) return null;
    let value;
    if (parts[position] === "{") {
      const end = parts.indexOf("}", ++position);
      if (end < 0) return null;
      value = parts.slice(position, end).join("");
      position = end + 1;
    } else {
      value = parts[position++];
      if (value === "-" && parts[position] === "\\infty") value += parts[position++];
    }
    if (value === "\\infty" || value === "-\\infty") return value;
    if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return null;
    return String(Number(value));
  }
  let lower = null;
  let upper = null;
  if (parts[position] === "_" || parts[position] === "^") {
    lower = readBound("_");
    upper = readBound("^");
    if (lower === null || upper === null) return null;
  }
  const integrand = parts.slice(position);
  if (integrand[0] === "_" || integrand[0] === "^") return null;
  if (integrand.slice(-5).join("") === "\\mathrm{d}x") integrand.splice(-5, 5, "d", "x");
  if (integrand.length < 3 || integrand.at(-2) !== "d" || integrand.at(-1) !== "x") return null;
  integrand.splice(-2);
  for (let i = 0; i < integrand.length - 3; i += 1) {
    if ((integrand[i] === "^" || integrand[i] === "_") && integrand[i + 1] === "{" &&
        integrand[i + 3] === "}" && /^[A-Za-z0-9]$/.test(integrand[i + 2])) {
      integrand.splice(i + 1, 3, integrand[i + 2]);
    }
  }
  return JSON.stringify([lower, upper, integrand]);
}

function archiveSolverInput(prompt) {
  const key = archiveIntegralKey(prompt);
  if (!key) return null;
  const [lower, upper, tokens] = JSON.parse(key);
  if (tokens.some(token => ["\\int", "\\iint", "\\iiint", "\\text", "\\begin", "\\end"].includes(token))) return null;
  const integrand = tokens.map((token, index) =>
    index && /^\\[A-Za-z]+$/.test(tokens[index - 1]) && /^[A-Za-z]$/.test(token) ? ` ${token}` : token
  ).join("");
  if (integrand.length > 300) return null;
  return { integrand, lower: lower ?? "", upper: upper ?? "" };
}

function buildSolverArchiveIndex(puzzles, generatedSolutions) {
  const index = new Map();
  for (const puzzle of puzzles) {
    if (puzzle.category !== "Integrals") continue;
    const generated = generatedSolutions[puzzle.id];
    const solution = puzzle.workedSolution || (generated && generated.prompt === puzzle.prompt ? generated : null);
    if (!solution || solution.approximate || typeof solution.answer !== "string" || !solution.answer.trim() ||
        !Array.isArray(solution.steps) || !solution.steps.length ||
        !solution.steps.every(step => step && typeof step.title === "string" &&
          typeof step.description === "string" && typeof step.math === "string")) continue;
    const key = archiveIntegralKey(puzzle.prompt);
    if (key && !index.has(key)) index.set(key, { puzzle, solution });
  }
  return index;
}

function finiteIntegral(prompt) {
  const parsed = parseIntegralPrompt(prompt);
  if (!parsed) return null;
  const definite = parsed.lowerText !== undefined;
  const lower = definite ? Number(parsed.lowerText) : null;
  const upper = definite ? Number(parsed.upperText) : null;
  if (definite && (!Number.isSafeInteger(lower) || !Number.isSafeInteger(upper) ||
      Math.abs(lower) > 100 || Math.abs(upper) > 100)) return null;
  return { integrand: parsed.integrand, definite, lower, upper };
}

function elementaryFunctionAt(name, value) {
  return name === "exp" ? `e^{${value}}` : `\\${name}\\left(${value}\\right)`;
}

function solveReciprocalPower(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)(?:x\^\{-(\d+)\}|\\frac\{1\}\{x\^\{(\d+)\}\})$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const exponent = Number(match[2] || match[3]);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 || exponent <= 1 || exponent > 12) return null;
  if (input.definite && Math.min(input.lower, input.upper) <= 0 && Math.max(input.lower, input.upper) >= 0) return null;
  const c = BigInt(coefficient);
  const power = BigInt(exponent - 1);
  const primitive = formatProduct(-c, power, `x^{-${power}}`);
  const steps = [
    { title: "Apply the power rule", description: "Increase the exponent by one and divide by the new exponent. The antiderivative is valid on either side of zero.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const lowerPower = BigInt(input.lower) ** power;
    const upperPower = BigInt(input.upper) ** power;
    answer = formatProduct(-c * (lowerPower - upperPower), power * upperPower * lowerPower);
    steps.push({ title: "Evaluate the bounds", description: "The interval avoids zero; subtract the endpoint values.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveMonomialFunctionSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)x(?:\^(?:\{(\d+)\}|(\d+)))?(?:\\(sin|cos)\(([+-]?\d*)x\^(?:\{(\d+)\}|(\d+))\)|e\^\{([+-]?\d*)x\^(?:\{(\d+)\}|(\d+))\})$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const outerPower = Number(match[2] || match[3] || "1");
  const innerPower = Number(match[6] || match[7] || match[9] || match[10]);
  const frequencyText = match[5] === undefined ? match[8] : match[5];
  const frequency = frequencyText === "" || frequencyText === "+" ? 1 : frequencyText === "-" ? -1 : Number(frequencyText);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
      !Number.isSafeInteger(frequency) || !frequency || Math.abs(frequency) > 100 ||
      !Number.isSafeInteger(innerPower) || innerPower < 2 || innerPower > 12 || outerPower !== innerPower - 1) return null;
  const c = BigInt(coefficient);
  const derivative = BigInt(innerPower) * BigInt(frequency);
  const kind = match[4] || "exp";
  const sign = kind === "sin" ? -1n : 1n;
  const antiderivativeFunction = kind === "sin" ? "cos" : kind === "cos" ? "sin" : "exp";
  const functionAt = elementaryFunctionAt;
  const argument = `${frequency === 1 ? "" : frequency === -1 ? "-" : frequency}x^${innerPower}`;
  const derivativePower = outerPower === 1 ? "x" : `x^{${outerPower}}`;
  const primitive = formatProduct(c * sign, derivative, functionAt(antiderivativeFunction, argument));
  const transformed = value => BigInt(frequency) * BigInt(value) ** BigInt(innerPower);
  const bounds = input.definite ? `_{${transformed(input.lower)}}^{${transformed(input.upper)}}` : "";
  const steps = [
    { title: "Make a substitution", description: "Substitute the power of x and rewrite the differential.",
      math: `u=${argument},\\quad du=${derivative}${derivativePower}\\,dx,\\quad I=${formatProduct(c, derivative)}\\int${bounds}${functionAt(kind, "u")}\\,du` },
    { title: "Integrate and substitute back", description: "Integrate the elementary function and replace u with the original expression.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const upper = transformed(input.upper);
    const lower = transformed(input.lower);
    answer = upper === lower || coefficient === 0 ? "0" : formatProduct(c * sign, derivative,
      `\\left(${functionAt(antiderivativeFunction, upper)}-${functionAt(antiderivativeFunction, lower)}\\right)`);
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveShiftedFunctionSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)(?:\\(sin|cos)\(([+-]?\d*)x([+-]\d+)\)|e\^\{([+-]?\d*)x([+-]\d+)\})$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const frequencyText = match[3] === undefined ? match[5] : match[3];
  const frequency = frequencyText === "" || frequencyText === "+" ? 1 : frequencyText === "-" ? -1 : Number(frequencyText);
  const offset = Number(match[4] === undefined ? match[6] : match[4]);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
      !Number.isSafeInteger(frequency) || !frequency || Math.abs(frequency) > 100 ||
      !Number.isSafeInteger(offset) || Math.abs(offset) > 1000) return null;
  const c = BigInt(coefficient);
  const a = BigInt(frequency);
  const kind = match[2] || "exp";
  const sign = kind === "sin" ? -1n : 1n;
  const antiderivativeFunction = kind === "sin" ? "cos" : kind === "cos" ? "sin" : "exp";
  const argument = `${frequency === 1 ? "" : frequency === -1 ? "-" : frequency}x${offset >= 0 ? "+" : ""}${offset}`;
  const primitive = formatProduct(c * sign, a, elementaryFunctionAt(antiderivativeFunction, argument));
  const transformed = value => BigInt(frequency) * BigInt(value) + BigInt(offset);
  const bounds = input.definite ? `_{${transformed(input.lower)}}^{${transformed(input.upper)}}` : "";
  const steps = [
    { title: "Make a substitution", description: "Substitute the linear expression and rewrite the differential.",
      math: `u=${argument},\\quad du=${frequency}\\,dx,\\quad I=${formatProduct(c, a)}\\int${bounds}${elementaryFunctionAt(kind, "u")}\\,du` },
    { title: "Integrate and substitute back", description: "Integrate the elementary function and replace u with the linear expression.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const upper = transformed(input.upper);
    const lower = transformed(input.lower);
    answer = upper === lower || coefficient === 0 ? "0" : formatProduct(c * sign, a,
      `\\left(${elementaryFunctionAt(antiderivativeFunction, upper)}-${elementaryFunctionAt(antiderivativeFunction, lower)}\\right)`);
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveLogPowerSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)x\\ln\(([+-]?\d*)x\^(?:\{2\}|2)([+-]\d+)\)$/);
  if (!match) return null;
  const number = text => text === "" || text === "+" ? 1 : text === "-" ? -1 : Number(text);
  const coefficient = number(match[1]);
  const slope = number(match[2]);
  const offset = Number(match[3]);
  if (![coefficient, slope, offset].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !slope || Math.abs(slope) > 100 || Math.abs(offset) > 1000 ||
      (slope < 0 && offset <= 0)) return null;
  const at = value => slope * value * value + offset;
  if (input.definite) {
    const min = Math.min(input.lower, input.upper);
    const max = Math.max(input.lower, input.upper);
    if (at(min) <= 0 || at(max) <= 0 || (slope > 0 && min <= 0 && max >= 0 && offset <= 0)) return null;
  }
  const inner = `${slope === 1 ? "" : slope === -1 ? "-" : slope}x^2${offset < 0 ? offset : `+${offset}`}`;
  const primitiveAt = value => formatProduct(BigInt(coefficient), 2n * BigInt(slope),
    `\\left(\\left(${value}\\right)\\ln\\left(${value}\\right)-\\left(${value}\\right)\\right)`);
  const primitive = primitiveAt(inner);
  const bounds = input.definite ? `_{${at(input.lower)}}^{${at(input.upper)}}` : "";
  const steps = [
    { title: "Make a substitution", description: "On intervals where the logarithm is real, substitute its quadratic argument.",
      math: `u=${inner},\\quad du=${2 * slope}x\\,dx,\\quad I=${formatProduct(BigInt(coefficient), 2n * BigInt(slope))}\\int${bounds}\\ln(u)\\,du` },
    { title: "Integrate and substitute back", description: "Use integration by parts on ln(u), then restore the original expression.",
      math: `\\int\\ln(u)\\,du=u\\ln(u)-u,\\quad F(x)=${primitive}` }
  ];
  let answer = coefficient === 0 ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0" :
      `\\left(${primitiveAt(at(input.upper))}\\right)-\\left(${primitiveAt(at(input.lower))}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "The logarithm is defined throughout the interval. Subtract the endpoint values.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveExponentialProductRule(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)e\^\{([+-]?\d*)x\^(?:\{(\d+)\}|(\d+))\}\(([^()]*)\)$/);
  if (!match) return null;
  const number = text => text === "" || text === "+" ? 1 : text === "-" ? -1 : Number(text);
  const coefficient = number(match[1]);
  const frequency = number(match[2]);
  const power = Number(match[3] || match[4]);
  const polynomial = parsePolynomial(match[5]);
  if (![coefficient, frequency, power].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !frequency || Math.abs(frequency) > 100 ||
      power < 1 || power > 12 || !polynomial) return null;
  const coefficients = new Map(polynomial);
  const constant = coefficients.get(0) || 0n;
  if (!constant || (coefficients.get(power) || 0n) !== constant * BigInt(frequency * power) ||
      polynomial.some(([degree, value]) => degree !== 0 && degree !== power && value !== 0n)) return null;
  const multiplier = BigInt(coefficient) * constant;
  const argument = `${frequency === 1 ? "" : frequency === -1 ? "-" : frequency}x^${power}`;
  const primitiveAt = value => value === "x"
    ? formatProduct(multiplier, 1n, `xe^{${argument}}`)
    : formatProduct(multiplier * BigInt(value), 1n, `e^{${BigInt(frequency) * BigInt(value) ** BigInt(power)}}`);
  const primitive = primitiveAt("x");
  const steps = [
    { title: "Recognize a product derivative", description: "Use the product rule backwards: differentiate x times the exponential.",
      math: `\\frac{d}{dx}\\left(xe^{${argument}}\\right)=e^{${argument}}\\left(1${frequency < 0 ? "" : "+"}${frequency * power}x^{${power}}\\right)` },
    { title: "Integrate the derivative", description: "The integrand is a constant multiple of this derivative.",
      math: `F(x)=${primitive}` }
  ];
  let answer = multiplier === 0n ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || multiplier === 0n ? "0" :
      `\\left(${primitiveAt(input.upper)}\\right)-\\left(${primitiveAt(input.lower)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveExponentialArctangentSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d*)e\^\{([+-]?\d*)x\}\(([^()]*)\)\}\{1\+x\^(?:\{2\}|2)e\^\{([+-]?\d*)x\}\}$/);
  if (!match) return null;
  const number = text => text === "" || text === "+" ? 1 : text === "-" ? -1 : Number(text);
  const coefficient = number(match[1]);
  const frequency = number(match[2]);
  const denominatorFrequency = number(match[4]);
  const polynomial = parsePolynomial(match[3]);
  if (![coefficient, frequency, denominatorFrequency].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !frequency || Math.abs(frequency) > 100 ||
      denominatorFrequency !== 2 * frequency || !polynomial) return null;
  const coefficients = new Map(polynomial);
  const constant = coefficients.get(0) || 0n;
  if (!constant || (coefficients.get(1) || 0n) !== constant * BigInt(frequency) ||
      polynomial.some(([degree, value]) => degree > 1 && value !== 0n)) return null;
  const multiplier = BigInt(coefficient) * constant;
  const argument = frequency === 1 ? "x" : frequency === -1 ? "-x" : `${frequency}x`;
  const u = `xe^{${argument}}`;
  const primitiveAt = value => {
    const inner = value === "x" ? u : `${value}e^{${frequency * value}}`;
    return value === 0 ? "0" : formatProduct(multiplier, 1n, `\\arctan\\left(${inner}\\right)`);
  };
  const primitive = primitiveAt("x");
  const transformed = value => `${value}e^{${frequency * value}}`;
  const bounds = input.definite ? `_{${transformed(input.lower)}}^{${transformed(input.upper)}}` : "";
  const steps = [
    { title: "Make a substitution", description: "The numerator is a constant multiple of the derivative of x times the exponential.",
      math: `u=${u},\\quad du=e^{${argument}}\\left(1${frequency < 0 ? frequency : `+${frequency}`}x\\right)\\,dx,\\quad I=${formatProduct(multiplier, 1n)}\\int${bounds}\\frac{1}{1+u^2}\\,du` },
    { title: "Integrate and substitute back", description: "The denominator is positive for all real x. Integrate using the arctangent rule.",
      math: `F(x)=${primitive}` }
  ];
  let answer = multiplier === 0n ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || multiplier === 0n ? "0" :
      `\\left(${primitiveAt(input.upper)}\\right)-\\left(${primitiveAt(input.lower)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveImproperByLimit(prompt) {
  const input = parseIntegralPrompt(prompt);
  if (!input || input.lowerText === undefined ||
      (!input.lowerText.includes("\\infty") && !input.upperText.includes("\\infty"))) return null;
  return solveImproperIntegral(input.lowerText, input.upperText, input.integrand, false);
}

function solvePowerSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)(x)?\(([+-]?\d*)x(\^(?:\{2\}|2))?([+-]\d+)\)\^(?:\{(\d+)\}|(\d+))$/);
  if (!match || Boolean(match[2]) !== Boolean(match[4])) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const slope = match[3] === "" || match[3] === "+" ? 1 : match[3] === "-" ? -1 : Number(match[3]);
  const offset = Number(match[5]);
  const exponent = Number(match[6] || match[7]);
  const quadratic = Boolean(match[4]);
  if (![coefficient, slope, offset, exponent].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !slope || Math.abs(slope) > 100 ||
      Math.abs(offset) > 1000 || exponent > 12) return null;
  const inner = `${slope === 1 ? "" : slope === -1 ? "-" : slope}x${quadratic ? "^2" : ""}${offset < 0 ? offset : `+${offset}`}`;
  const next = BigInt(exponent + 1);
  const derivative = BigInt(slope) * (quadratic ? 2n : 1n);
  const primitive = formatProduct(BigInt(coefficient), derivative * next, `(${inner})^{${next}}`);
  const at = value => BigInt(slope) * (BigInt(value) ** (quadratic ? 2n : 1n)) + BigInt(offset);
  const bounds = input.definite ? `_{${at(input.lower)}}^{${at(input.upper)}}` : "";
  const steps = [
    { title: "Make a substitution", description: "Substitute the inner expression and rewrite the differential.",
      math: `u=${inner},\\qquad du=${derivative}${quadratic ? "x" : ""}\\,dx,\\qquad I=${formatProduct(BigInt(coefficient), derivative)}\\int${bounds} u^{${exponent}}\\,du` },
    { title: "Integrate and substitute back", description: "Apply the power rule, then replace u with the original expression.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = formatProduct(BigInt(coefficient) * (at(input.upper) ** next - at(input.lower) ** next), derivative * next);
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solvePartialFractions(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d+)\}\{\(x([+-]\d+)\)\(x([+-]\d+)\)\}$/);
  if (!match) return null;
  const [coefficient, firstOffset, secondOffset] = match.slice(1).map(Number);
  if (![coefficient, firstOffset, secondOffset].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || Math.abs(firstOffset) > 1000 ||
      Math.abs(secondOffset) > 1000 || firstOffset === secondOffset) return null;
  if (input.definite) {
    const min = Math.min(input.lower, input.upper);
    const max = Math.max(input.lower, input.upper);
    if ([-firstOffset, -secondOffset].some(pole => min <= pole && pole <= max)) return null;
  }
  const first = `x${firstOffset < 0 ? firstOffset : `+${firstOffset}`}`;
  const second = `x${secondOffset < 0 ? secondOffset : `+${secondOffset}`}`;
  const c = BigInt(coefficient);
  const difference = BigInt(secondOffset) - BigInt(firstOffset);
  const logRatio = (numerator, denominator) => `\\ln\\left|\\frac{${numerator}}{${denominator}}\\right|`;
  const primitive = formatProduct(c, difference, logRatio(first, second));
  const steps = [
    { title: "Split into partial fractions", description: "Decompose the rational function into two reciprocal terms.",
      math: `${input.integrand}=${formatProduct(c, difference, `\\left(\\frac{1}{${first}}-\\frac{1}{${second}}\\right)`)}` },
    { title: "Integrate each term", description: "Use logarithms on intervals that do not contain either pole.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const valueAt = value => formatProduct(c, difference, logRatio(value + firstOffset, value + secondOffset));
    answer = input.lower === input.upper || coefficient === 0
      ? "0" : `\\left(${valueAt(input.upper)}\\right)-\\left(${valueAt(input.lower)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveThreePartialFractions(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d+)\}\{\(x([+-]\d+)\)\(x([+-]\d+)\)\(x([+-]\d+)\)\}$/);
  if (!match) return null;
  const [coefficient, ...offsets] = match.slice(1).map(Number);
  if (![coefficient, ...offsets].every(value => Number.isSafeInteger(value) && Math.abs(value) <= 1000) ||
      new Set(offsets).size !== 3) return null;
  if (input.definite) {
    const min = Math.min(input.lower, input.upper);
    const max = Math.max(input.lower, input.upper);
    if (offsets.some(offset => min <= -offset && -offset <= max)) return null;
  }
  const fractions = offsets.map((offset, index) => {
    const others = offsets.filter((_, otherIndex) => otherIndex !== index);
    return { offset, denominator: BigInt(others[0] - offset) * BigInt(others[1] - offset) };
  });
  const terms = (variable, logarithm) => joinTerms(fractions.map(({ offset, denominator }) => {
    const argument = variable === "x" ? `x${offset < 0 ? offset : `+${offset}`}` : `${variable + offset}`;
    const factor = logarithm ? `\\ln\\left|${argument}\\right|` : `\\frac{1}{${argument}}`;
    return formatProduct(BigInt(coefficient), denominator, factor);
  }));
  const primitive = terms("x", true);
  const steps = [
    { title: "Split into partial fractions", description: "Evaluate each coefficient at its factor's root and decompose into three reciprocal terms.",
      math: `${input.integrand}=${terms("x", false)}` },
    { title: "Integrate each term", description: "Use logarithms on an interval that contains none of the poles.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0"
      : `\\left(${terms(input.upper, true)}\\right)-\\left(${terms(input.lower, true)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveLinearReciprocal(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d+)\}\{([+-]?\d*)x([+-]\d+)\}$/);
  if (!match) return null;
  const coefficient = Number(match[1]);
  const slope = match[2] === "" || match[2] === "+" ? 1 : match[2] === "-" ? -1 : Number(match[2]);
  const offset = Number(match[3]);
  if (![coefficient, slope, offset].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !slope || Math.abs(slope) > 100 || Math.abs(offset) > 1000) return null;
  const at = value => slope * value + offset;
  if (input.definite && (at(input.lower) === 0 || at(input.upper) === 0 ||
      Math.sign(at(input.lower)) !== Math.sign(at(input.upper)))) return null;
  const inner = `${slope === 1 ? "" : slope === -1 ? "-" : slope}x${offset < 0 ? offset : `+${offset}`}`;
  const c = BigInt(coefficient);
  const a = BigInt(slope);
  const primitive = formatProduct(c, a, `\\ln\\left|${inner}\\right|`);
  const bounds = input.definite ? `_{${at(input.lower)}}^{${at(input.upper)}}` : "";
  const steps = [
    { title: "Make a substitution", description: "Substitute the denominator and change the differential.",
      math: `u=${inner},\\qquad du=${slope}\\,dx,\\qquad I=${formatProduct(c, a)}\\int${bounds}\\frac{1}{u}\\,du` },
    { title: "Apply the logarithm rule", description: "The reciprocal integrates to the logarithm of its absolute value on each interval away from zero.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0
      ? "0" : formatProduct(c, a, `\\ln\\left|\\frac{${at(input.upper)}}{${at(input.lower)}}\\right|`);
    steps.push({ title: "Evaluate the bounds", description: "The interval avoids the pole, so subtract the endpoint values.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveLogProductByParts(prompt) {
  const input = finiteIntegral(prompt);
  if (!input || (input.definite && (input.lower <= 0 || input.upper <= 0))) return null;
  const match = input.integrand.match(/^([+-]?\d*)(?:(x)(?:\^(?:\{(\d+)\}|(\d+)))?)?\\ln\(x\)$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const exponent = match[2] ? Number(match[3] || match[4] || "1") : 0;
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 || exponent > 12) return null;
  const c = BigInt(coefficient);
  const next = BigInt(exponent + 1);
  const power = `x^{${next}}`;
  const primitive = joinTerms([
    formatProduct(c, next, `${power}\\ln(x)`),
    formatProduct(-c, next * next, power)
  ]);
  const steps = [
    { title: "Choose u and dv", description: "Differentiate the logarithm and integrate the power of x; this applies for x > 0.",
      math: `u=\\ln(x),\\quad du=\\frac{1}{x}\\,dx,\\quad dv=${formatProduct(c, 1n, `x^{${exponent}}`)}\\,dx,\\quad v=${formatProduct(c, next, power)}` },
    { title: "Integrate by parts", description: "Apply integration by parts and integrate the remaining power.",
      math: `\\int u\\,dv=uv-\\int v\\,du,\\qquad F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const valueAt = value => {
      const factor = c * BigInt(value) ** next;
      return joinTerms([
        formatProduct(factor, next, `\\ln\\left(${value}\\right)`),
        formatProduct(-factor, next * next)
      ]);
    };
    answer = input.lower === input.upper || coefficient === 0
      ? "0" : `\\left(${valueAt(input.upper)}\\right)-\\left(${valueAt(input.lower)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Both bounds are positive; subtract the endpoint values.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveTrigSquares(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)\\(sin|cos)\^(?:\{2\}|2)\(([+-]?\d*)x\)$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const frequency = match[3] === "" || match[3] === "+" ? 1 : match[3] === "-" ? -1 : Number(match[3]);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
      !Number.isSafeInteger(frequency) || !frequency || Math.abs(frequency) > 100) return null;
  const c = BigInt(coefficient);
  const a = BigInt(frequency);
  const sign = match[2] === "sin" ? -1n : 1n;
  const primitive = joinTerms([
    formatProduct(c, 2n, "x"),
    formatProduct(c * sign, 4n * a, `\\sin\\left(${2 * frequency}x\\right)`)
  ]);
  const steps = [
    { title: "Use a trigonometric identity", description: "Rewrite the squared function using the double-angle identity.",
      math: `\\${match[2]}^{2}(t)=\\frac{1${sign === -1n ? "-" : "+"}\\cos(2t)}{2}` },
    { title: "Integrate each term", description: "Integrate the constant and the cosine term.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const valueAt = value => joinTerms([
      formatProduct(c * BigInt(value), 2n),
      value === 0 ? "0" : formatProduct(c * sign, 4n * a, `\\sin\\left(${2 * frequency * value}\\right)`)
    ]);
    answer = input.lower === input.upper || coefficient === 0
      ? "0" : `\\left(${valueAt(input.upper)}\\right)-\\left(${valueAt(input.lower)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveArctangentSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d+)\}\{x\^(?:\{2\}|2)\+(\d+)\}$/);
  if (!match) return null;
  const coefficient = Number(match[1]);
  const constant = Number(match[2]);
  const root = Math.sqrt(constant);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
      !Number.isSafeInteger(constant) || constant < 1 || constant > 10000 || !Number.isInteger(root)) return null;
  const c = BigInt(coefficient);
  const a = BigInt(root);
  const angle = value => `\\arctan\\left(\\frac{${value}}{${root}}\\right)`;
  const primitive = formatProduct(c, a, angle("x"));
  const bounds = input.definite ? `_{${angle(input.lower)}}^{${angle(input.upper)}}` : "";
  const steps = [
    { title: "Use a trigonometric substitution", description: "Substitute a tangent and use the identity 1 + tan² θ = sec² θ.",
      math: `x=${root}\\tan(\\theta),\\quad dx=${root}\\sec^{2}(\\theta)\\,d\\theta,\\quad I=${formatProduct(c, a)}\\int${bounds}\\,d\\theta` },
    { title: "Substitute back", description: "Integrate with respect to θ, then replace θ with arctan(x/a).",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0"
      : formatProduct(c, a, `\\left(${angle(input.upper)}-${angle(input.lower)}\\right)`);
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveCompletingSquare(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d+)\}\{x\^(?:\{2\}|2)([+-]\d*)x([+-]\d+)\}$/);
  if (!match) return null;
  const coefficient = Number(match[1]);
  const linear = match[2] === "+" ? 1 : match[2] === "-" ? -1 : Number(match[2]);
  const constant = Number(match[3]);
  if (![coefficient, linear, constant].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || Math.abs(linear) > 200 ||
      Math.abs(constant) > 10000 || linear % 2 !== 0) return null;
  const shift = linear / 2;
  const square = constant - shift * shift;
  const root = Math.sqrt(square);
  if (square <= 0 || !Number.isInteger(root)) return null;
  const inner = `x${shift < 0 ? shift : `+${shift}`}`;
  const angle = value => `\\arctan\\left(\\frac{${value}}{${root}}\\right)`;
  const factor = (value) => formatProduct(BigInt(coefficient), BigInt(root), angle(value));
  const primitive = factor(inner);
  const steps = [
    { title: "Complete the square", description: "Rewrite the quadratic as a shifted square plus a positive square.",
      math: `x^2${linear < 0 ? linear : `+${linear}`}x${constant < 0 ? constant : `+${constant}`}=\\left(${inner}\\right)^2+${square}` },
    { title: "Integrate the shifted reciprocal", description: "Set u equal to the shifted x, then use the arctangent integral.",
      math: `u=${inner},\\quad du=dx,\\quad F(x)=${primitive}` }
  ];
  let answer = coefficient === 0 ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0" :
      formatProduct(BigInt(coefficient), BigInt(root),
        `\\left(${angle(input.upper + shift)}-${angle(input.lower + shift)}\\right)`);
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveExponentialSubstitution(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^\\frac\{([+-]?\d*)e\^\{([+-]?\d*)x\}\}\{1\+e\^\{([+-]?\d*)x\}\}$/);
  if (!match) return null;
  const number = text => text === "" || text === "+" ? 1 : text === "-" ? -1 : Number(text);
  const coefficient = number(match[1]);
  const frequency = number(match[2]);
  if (![coefficient, frequency, number(match[3])].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !frequency || Math.abs(frequency) > 100 ||
      frequency !== number(match[3])) return null;
  const exponential = value => `e^{${value}}`;
  const argument = frequency === 1 ? "x" : frequency === -1 ? "-x" : `${frequency}x`;
  const logarithm = value => `\\ln\\left(1+${exponential(value)}\\right)`;
  const factor = value => formatProduct(BigInt(coefficient), BigInt(frequency), logarithm(value));
  const primitive = factor(argument);
  const bounds = input.definite ? `_{1+${exponential(frequency * input.lower)}}^{1+${exponential(frequency * input.upper)}}` : "";
  const steps = [
    { title: "Substitute the exponential expression", description: "The denominator is positive for every real x. Its derivative is a multiple of the numerator.",
      math: `u=1+${exponential(argument)},\\quad du=${frequency}${exponential(argument)}\\,dx,\\quad I=${formatProduct(BigInt(coefficient), BigInt(frequency))}\\int${bounds}\\frac{1}{u}\\,du` },
    { title: "Integrate and substitute back", description: "Integrate 1/u and restore the original expression.",
      math: `F(x)=${primitive}` }
  ];
  let answer = coefficient === 0 ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0" :
      formatProduct(BigInt(coefficient), BigInt(frequency),
        `\\left(${logarithm(frequency * input.upper)}-${logarithm(frequency * input.lower)}\\right)`);
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveProductToSum(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)\\(sin|cos)\(([+-]?\d*)x\)\\(sin|cos)\(([+-]?\d*)x\)$/);
  if (!match) return null;
  const number = text => text === "" || text === "+" ? 1 : text === "-" ? -1 : Number(text);
  const coefficient = number(match[1]);
  let a = number(match[3]);
  let b = number(match[5]);
  if (![coefficient, a, b].every(Number.isSafeInteger) ||
      Math.abs(coefficient) > 1000 || !a || !b || Math.abs(a) > 100 || Math.abs(b) > 100) return null;
  const same = match[2] === match[4];
  if (!same && match[2] === "cos") [a, b] = [b, a];
  const name = same ? "cos" : "sin";
  const terms = same
    ? [{ frequency: a - b, sign: 1n }, { frequency: a + b, sign: match[2] === "sin" ? -1n : 1n }]
    : [{ frequency: a + b, sign: 1n }, { frequency: a - b, sign: 1n }];
  const argument = (frequency, value) => value === "x" ? `${frequency}x` : `${frequency * value}`;
  const at = (value, integrate) => joinTerms(terms.map(({ frequency, sign }) => {
    const c = BigInt(coefficient) * sign;
    if (!frequency) return name === "sin" ? "0" : formatProduct(c, 2n, integrate ? `${value}` : "");
    const functionName = integrate ? name === "sin" ? "cos" : "sin" : name;
    const numerator = integrate && name === "sin" ? -c : c;
    const denominator = integrate ? 2n * BigInt(frequency) : 2n;
    return formatProduct(numerator, denominator, elementaryFunctionAt(functionName, argument(frequency, value)));
  }));
  const primitive = at("x", true);
  const steps = [
    { title: "Apply a product-to-sum identity", description: "Rewrite the product as a sum of trigonometric functions.",
      math: `${input.integrand}=${at("x", false)}` },
    { title: "Integrate each term", description: "Use the reverse chain rule, treating any constant term separately.",
      math: `F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0" :
      `\\left(${at(input.upper, true)}\\right)-\\left(${at(input.lower, true)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveEulerFormula(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)e\^\{([+-]?\d*)x\}\\(sin|cos)\(([+-]?\d*)x\)$/);
  if (!match) return null;
  const number = text => text === "" || text === "+" ? 1 : text === "-" ? -1 : Number(text);
  const coefficient = number(match[1]);
  const a = number(match[2]);
  const b = number(match[4]);
  if (![coefficient, a, b].every(Number.isSafeInteger) || Math.abs(coefficient) > 1000 ||
      !a || !b || Math.abs(a) > 100 || Math.abs(b) > 100) return null;
  const trig = match[3];
  const denominator = BigInt(a * a + b * b);
  const at = value => {
    const expArg = value === "x" ? `${a}x` : `${a * value}`;
    const trigArg = value === "x" ? `${b}x` : `${b * value}`;
    const sine = elementaryFunctionAt("sin", trigArg);
    const cosine = elementaryFunctionAt("cos", trigArg);
    const sum = trig === "sin"
      ? joinTerms([formatProduct(BigInt(a), 1n, sine), formatProduct(BigInt(-b), 1n, cosine)])
      : joinTerms([formatProduct(BigInt(a), 1n, cosine), formatProduct(BigInt(b), 1n, sine)]);
    return formatProduct(BigInt(coefficient), denominator, `e^{${expArg}}\\left(${sum}\\right)`);
  };
  const primitive = at("x");
  const part = trig === "sin" ? "\\operatorname{Im}" : "\\operatorname{Re}";
  const complex = `${a}${b < 0 ? b : `+${b}`}i`;
  const bounds = input.definite ? `_{${input.lower}}^{${input.upper}}` : "";
  const steps = [
    { title: "Use Euler's formula", description: `Express the ${trig === "sin" ? "sine as the imaginary" : "cosine as the real"} part of a complex exponential.`,
      math: `e^{${b}ix}=\\cos\\left(${b}x\\right)+i\\sin\\left(${b}x\\right),\\quad I=${coefficient}${part}\\int${bounds}\\,e^{(${complex})x}\\,dx` },
    { title: "Integrate and take the real or imaginary part", description: "Integrate the exponential and rationalize the complex denominator.",
      math: `\\int e^{(${complex})x}\\,dx=\\frac{e^{(${complex})x}}{${complex}},\\quad F(x)=${primitive}` }
  ];
  let answer = coefficient === 0 ? "C" : `${primitive}+C`;
  if (input.definite) {
    answer = input.lower === input.upper || coefficient === 0 ? "0" :
      `\\left(${at(input.upper)}\\right)-\\left(${at(input.lower)}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveProductByParts(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)x(?:\\(sin|cos)\(([+-]?\d*)x\)|e\^\{([+-]?\d*)x\})$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const frequencyText = match[3] === undefined ? match[4] : match[3];
  const frequency = frequencyText === "" || frequencyText === "+" ? 1 : frequencyText === "-" ? -1 : Number(frequencyText);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
      !Number.isSafeInteger(frequency) || !frequency || Math.abs(frequency) > 100) return null;
  const kind = match[2] || "exp";
  const a = BigInt(frequency);
  const c = BigInt(coefficient);
  const firstSign = kind === "sin" ? -1n : 1n;
  const secondSign = kind === "exp" ? -1n : 1n;
  const firstFunction = kind === "sin" ? "cos" : kind === "cos" ? "sin" : "exp";
  const secondFunction = kind === "sin" ? "sin" : kind === "cos" ? "cos" : "exp";
  const functionAt = elementaryFunctionAt;
  const argument = frequency === 1 ? "x" : frequency === -1 ? "-x" : `${frequency}x`;
  const primitiveAt = (xFactor, arg) => joinTerms([
    formatProduct(c * firstSign * xFactor, a, functionAt(firstFunction, arg)),
    formatProduct(c * secondSign, a * a, functionAt(secondFunction, arg))
  ]);
  const primitive = joinTerms([
    formatProduct(c * firstSign, a, `x${functionAt(firstFunction, argument)}`),
    formatProduct(c * secondSign, a * a, functionAt(secondFunction, argument))
  ]);
  const steps = [
    { title: "Choose u and dv", description: "Differentiate x and integrate the remaining factor.",
      math: `u=x,\\quad du=dx,\\quad dv=${formatProduct(c, 1n, functionAt(kind, argument))}\\,dx,\\quad v=${formatProduct(c * firstSign, a, functionAt(firstFunction, argument))}` },
    { title: "Integrate by parts", description: "Apply integration by parts and integrate the remaining elementary function.",
      math: `\\int u\\,dv=uv-\\int v\\,du,\\qquad F(x)=${primitive}` }
  ];
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const upper = primitiveAt(BigInt(input.upper), `${frequency * input.upper}`);
    const lower = primitiveAt(BigInt(input.lower), `${frequency * input.lower}`);
    answer = input.upper === input.lower ? "0" : `\\left(${upper}\\right)-\\left(${lower}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solveHigherProductByParts(prompt) {
  const input = finiteIntegral(prompt);
  if (!input) return null;
  const match = input.integrand.match(/^([+-]?\d*)x\^(?:\{(\d+)\}|(\d+))(?:\\(sin|cos)\(([+-]?\d*)x\)|e\^\{([+-]?\d*)x\})$/);
  if (!match) return null;
  const coefficient = match[1] === "" || match[1] === "+" ? 1 : match[1] === "-" ? -1 : Number(match[1]);
  const degree = Number(match[2] || match[3]);
  const frequencyText = match[5] === undefined ? match[6] : match[5];
  const frequency = frequencyText === "" || frequencyText === "+" ? 1 : frequencyText === "-" ? -1 : Number(frequencyText);
  if (!Number.isSafeInteger(coefficient) || Math.abs(coefficient) > 1000 ||
      !Number.isSafeInteger(degree) || degree < 2 || degree > 8 ||
      !Number.isSafeInteger(frequency) || !frequency || Math.abs(frequency) > 100) return null;
  const c = BigInt(coefficient);
  const a = BigInt(frequency);
  const kind = match[4] || "exp";
  const argument = frequency === 1 ? "x" : frequency === -1 ? "-x" : `${frequency}x`;
  const functionAt = elementaryFunctionAt;
  const nextFunction = name => name === "sin" ? ["cos", -1n] : name === "cos" ? ["sin", 1n] : ["exp", 1n];
  const terms = [];
  let name = kind;
  let sign = 1n;
  let falling = 1n;
  for (let index = 0; index <= degree; index += 1) {
    const [next, integrationSign] = nextFunction(name);
    sign *= integrationSign;
    const numerator = c * falling * sign * (index % 2 ? -1n : 1n);
    const denominator = a ** BigInt(index + 1);
    terms.push({ numerator, denominator, power: degree - index, name: next });
    name = next;
    falling *= BigInt(degree - index);
  }
  const at = (variable, powerValue = null) => joinTerms(terms.map(term => {
    const powerFactor = powerValue === null
      ? term.power === 0 ? "" : term.power === 1 ? "x" : `x^{${term.power}}`
      : "";
    const numerator = powerValue === null ? term.numerator : term.numerator * BigInt(powerValue) ** BigInt(term.power);
    return formatProduct(numerator, term.denominator, `${powerFactor}${functionAt(term.name, variable)}`);
  }));
  const primitive = at(argument);
  const steps = [];
  let current = kind;
  for (let power = degree; power > 0; power -= 1) {
    const [next, integrationSign] = nextFunction(current);
    const v = formatProduct(integrationSign, a, functionAt(next, argument));
    steps.push({
      title: power === degree ? "Integrate by parts" : "Repeat integration by parts",
      description: `For this reduction, let u = x^${power} and integrate the remaining function.`,
      math: `u=x^{${power}},\\quad du=${power}x^{${power - 1}}\\,dx,\\quad dv=${functionAt(current, argument)}\\,dx,\\quad v=${v}`
    });
    current = next;
  }
  steps.push({ title: "Combine the terms", description: "Apply the reductions and integrate the final elementary term.",
    math: `F(x)=${primitive}` });
  let answer = primitive === "0" ? "C" : `${primitive}+C`;
  if (input.definite) {
    const upper = at(`${frequency * input.upper}`, input.upper);
    const lower = at(`${frequency * input.lower}`, input.lower);
    answer = input.lower === input.upper || coefficient === 0
      ? "0" : `\\left(${upper}\\right)-\\left(${lower}\\right)`;
    steps.push({ title: "Evaluate the bounds", description: "Subtract the antiderivative at the lower bound from its value at the upper bound.",
      math: `F(${input.upper})-F(${input.lower})=${answer}` });
  }
  return { answer: `\\[${answer}\\]`, steps };
}

function solvePolynomialSymmetry(prompt) {
  const input = finiteIntegral(prompt);
  if (!input || !input.definite || input.lower !== -input.upper) return null;
  const expression = input.integrand.startsWith("(") && input.integrand.endsWith(")")
    ? input.integrand.slice(1, -1) : input.integrand;
  const polynomial = parsePolynomial(expression);
  if (!polynomial) return null;
  const odd = polynomial.every(([power, coefficient]) => coefficient === 0n || power % 2 === 1);
  const even = polynomial.every(([power, coefficient]) => coefficient === 0n || power % 2 === 0);
  if (!odd && !even) return null;
  if (odd) return { answer: "\\[0\\]", steps: [
    { title: "Check symmetry", description: "Each nonzero term has an odd power, so the integrand is odd and continuous.",
      math: "f(-x)=-f(x)" },
    { title: "Cancel reflected points", description: "The bounds are symmetric about zero, so reflected values cancel.",
      math: `\\int_{${input.lower}}^{${input.upper}}f(x)\\,dx=0` }
  ] };
  const answer = integratePolynomialBounds(polynomial, input.lower, input.upper);
  const half = integratePolynomialBounds(polynomial, 0, input.upper);
  return { answer: `\\[${answer}\\]`, steps: [
    { title: "Check symmetry", description: "Each nonzero term has an even power, so the integrand is even and continuous.",
      math: "f(-x)=f(x)" },
    { title: "Double one half", description: "The bounds are symmetric about zero. Integrate from zero to the upper bound and double the result.",
      math: `2\\int_{0}^{${input.upper}}f(x)\\,dx=2\\left(${half}\\right)=${answer}` }
  ] };
}

function solveUsingMethod(prompt, method) {
  const methods = {
    power: { pattern: /^Apply the power rule/, solve: solveReciprocalPower },
    chain: { pattern: /^Use the reverse chain rule$/, solve: solveShiftedFunctionSubstitution },
    logarithm: { pattern: /^Apply the logarithm rule$/, solve: solveLinearReciprocal },
    substitution: { pattern: /^(?:Make a substitution|Substitute a hyperbolic function)$/, solve: value => solvePowerSubstitution(value) || solveLinearReciprocal(value) || solveMonomialFunctionSubstitution(value) || solveShiftedFunctionSubstitution(value) || solveExponentialSubstitution(value) || solveLogPowerSubstitution(value) || solveExponentialArctangentSubstitution(value) },
    parts: { pattern: /^Integrate by parts$/, solve: value => solveProductByParts(value) || solveHigherProductByParts(value) || solveLogProductByParts(value) },
    fractions: { solve: value => solvePartialFractions(value) || solveThreePartialFractions(value) },
    trig: { solve: value => solveTrigSquares(value) || solveProductToSum(value) },
    trigsub: { solve: solveArctangentSubstitution },
    square: { solve: solveCompletingSquare },
    expsub: { solve: solveExponentialSubstitution },
    productsum: { solve: solveProductToSum },
    euler: { solve: solveEulerFormula },
    productrule: { solve: solveExponentialProductRule },
    improper: { solve: solveImproperByLimit },
    symmetry: { solve: solvePolynomialSymmetry }
  };
  if (!Object.hasOwn(methods, method)) throw new TypeError("Unknown integration method.");
  const selected = methods[method];
  const specialized = selected.solve && selected.solve(prompt);
  if (specialized) return specialized;
  if (!selected.pattern) return null;
  const solution = solveIntegral(prompt);
  return solution && solution.steps.some(step => selected.pattern.test(step.title)) ? solution : null;
}

function solveIntegral(prompt, answerOnly = false) {
  const parsed = parseIntegralPrompt(prompt);
  if (!parsed) return null;

  const { lowerText, upperText, integrand } = parsed;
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
      { title: "Make a substitution", description: "To find an antiderivative, let \\(u=\\ln x\\), so \\(x=e^u\\) and \\(dx=e^u\\,du\\).", math: "J=\\int e^u\\cos u\\,du" },
      { title: "Integrate by parts", description: "Apply integration by parts twice and collect the original antiderivative.", math: "J=e^u\\cos u+\\int e^u\\sin u\\,du,\\qquad \\int e^u\\sin u\\,du=e^u\\sin u-J" },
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
    answer = integratePolynomialBounds(polynomial, lower, upper);
    if (!answerOnly) steps.push({ title: "Evaluate the bounds", description: "Subtract the lower value from the upper value and reduce the result.", math: `F(${upper})-F(${lower})=${answer}` });
  }
  return finish(answer, steps);
}


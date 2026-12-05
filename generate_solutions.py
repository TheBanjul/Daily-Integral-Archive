"""Build verified symbolic solutions for standalone integrals in the archive."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import json
import math
from multiprocessing import get_context
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parent
SCRIPT_PREFIX = "window.BUILTIN_PUZZLES = "
COMMANDS = frozenset("""
    int frac dfrac tfrac sqrt pi infty ln exp sin cos tan cot sec csc
    arcsin arccos arctan sinh cosh tanh coth cdot times
""".split())
LOG_BASE = re.compile(
    r"\\log\s*_\s*(?:\{(?P<braced>\d+|e|\\sqrt\s*\{\d+\})\}|(?P<single>[2-9]))(?=\s*[(\{])"
)
LEMNISCATE_PROMPT = re.compile(
    r"\\begin\{gathered\}\\text\{TheLemniscateconstantisdefinedas\}\\\\"
    r"\\varpi=3\\int_\{0\}\^\{1\}\\sqrt\{1-t\^\{4\}\}dt\\approx[\d.]+"
    r"\\\\\\text\{Evaluatetheintegral\}\\\\(.+)\\end\{gathered\}"
)
UNIT_STEP_PRODUCT = re.compile(
    r"\\int_\{(?P<lower>-?\d+)\}\^\{(?P<upper>-?\d+)\}"
    r"\\lceil(?P<x>[a-z])\\rceil\\lfloor(?P=x)\\rfloord(?P=x)"
)
SINE_SUM_PRODUCT = re.compile(
    r"\\int_\{0\}\^\{2\\pi\}"
    r"\(\\sum_\{(?P<k>[a-z])=(?P<a>\d+)\}\^\{(?P<b>\d+)\}\\sin\((?P=k)(?P<x>[a-z])\)\)"
    r"\(\\sum_\{(?P<n>[a-z])=(?P<c>\d+)\}\^\{(?P<d>\d+)\}\\sin\((?P=n)(?P=x)\)\)d(?P=x)"
)
RECIPROCAL_FLOOR = re.compile(
    r"\\int_\{0\}\^\{1\}\(\\frac\{(?P<p>\d+)\}\{(?P<q>\d+)\}\)"
    r"\^\{\\lfloor1/(?P<x>[a-z])\\rfloor\}d(?P=x)"
)
BESSEL_ORDER = r"K_\{\\frac\{(?P<p>-?\d+)\}\{(?P<q>[1-9]\d*)\}\}"
BESSEL_MOMENT = re.compile(
    r"\\int_\{0\}\^\{\\infty\}(?P<x>[a-z])(?:\^\{(?P<m>\d+)\})?"
    + BESSEL_ORDER + r"\((?P=x)\)d(?P=x)"
)
SYNCHROTRON_PROMPT = re.compile(
    r"\\begin\{gathered\}\\text\{Let\}G\((?P<x>[a-z])\)=(?P=x)"
    + BESSEL_ORDER + r"\((?P=x)\)\\text\{bethesecondsynchrotronfunction\.\}"
    r"\\\\\\text\{Findthevalueoftheimproperintegral:\}"
    r"\\\\\\int_\{0\}\^\{\\infty\}G\((?P=x)\)d(?P=x)\\end\{gathered\}"
)
STRUCTURED_PATTERNS = (UNIT_STEP_PRODUCT, SINE_SUM_PRODUCT, RECIPROCAL_FLOOR, BESSEL_MOMENT)


def normalize_log_bases(text):
    for match in reversed(list(LOG_BASE.finditer(text))):
        base = match["braced"] or match["single"]
        digits = re.search(r"\d+", base)
        if digits and digits[0].lstrip("0") in ("", "1"):
            continue
        start = match.end()
        while text[start].isspace():
            start += 1
        opening = text[start]
        closing = ")" if opening == "(" else "}"
        depth = 1
        for end in range(start+1, len(text)):
            depth += (text[end] == opening) - (text[end] == closing)
            if depth == 0:
                argument = text[start+1:end]
                text = text[:match.start()] + rf"(\frac{{\ln({argument})}}{{\ln({base})}})" + text[end+1:]
                break
    return text


def prepare_integral(prompt):
    text = prompt.strip()
    if text.startswith(r"\[") and text.endswith(r"\]"):
        text = text[2:-2]
    text = re.sub(r"\\(?:displaystyle|limits|left|right|bigl|bigr|Bigl|Bigr)\b", "", text)
    contextual = LEMNISCATE_PROMPT.fullmatch(re.sub(r"\s+|\\,", "", text))
    if contextual:
        text = contextual[1]
    text = re.sub(r"\\[,!;: ]|\\(?:quad|qquad)\b", " ", text)
    text = re.sub(r"\\(?:mathrm|text)(?:\{d\}| +d\b)", "d", text).strip()
    text = re.sub(r"\\[dt]frac\b", r"\\frac", text)
    text = re.sub(r"^[Ii]\s*=\s*(?=\\int(?![A-Za-z]))", "", text)
    text = normalize_log_bases(text)
    compact = re.sub(r"\s+", "", text)
    if len(compact) <= 700:
        compact = re.sub(r"K_\{(-?\d+)/([1-9]\d*)\}", r"K_{\\frac{\1}{\2}}", compact)
        if synchrotron := SYNCHROTRON_PROMPT.fullmatch(compact):
            x, p, q = synchrotron.group("x", "p", "q")
            return rf"\int_{{0}}^{{\infty}}{x}K_{{\frac{{{p}}}{{{q}}}}}({x})d{x}"
        if any(pattern.fullmatch(compact) for pattern in STRUCTURED_PATTERNS):
            return compact
    # Prevent ANTLR from joining an unbraced upper digit with the integrand's coefficient.
    text = re.sub(r"(^\\int\s*_\s*(?:\{.*?\}|[^{}\s^]+)\s*\^\s*)(\d)(?=\s+\d)",
                  r"\1{\2}", text, count=1, flags=re.S)
    if not re.fullmatch(r"\\int(?![A-Za-z]).*(?:d\s*[a-z]|\})\s*", text, flags=re.S):
        return None
    if not re.search(r"d\s*[a-z]\s*$|\\frac\s*\{\s*d\s*[a-z]\s*\}", text):
        return None
    if (len(text) > 700 or text.count(r"\int") != 1
            or set(re.findall(r"\\([A-Za-z]+)", text)) - COMMANDS
            or re.search(r"[^a-zA-Z0-9\s\\{}[\]().,+\-*/^_|]", text)):
        return None
    return text


def structured_integral(s, text, latex):
    match = UNIT_STEP_PRODUCT.fullmatch(text)
    if match:
        lower, upper = map(int, match.group("lower", "upper"))
        x = match["x"]
        answer = s.Integer(upper*(upper**2-1) - lower*(lower**2-1))/3
        steps = [{
            "title": "Split at the integers",
            "description": "Between consecutive integers, both factors are constant. Values at the jump points do not affect the integral.",
            "math": rf"j<{x}<j+1\ \Longrightarrow\ \lfloor {x}\rfloor=j,\quad\lceil {x}\rceil=j+1",
        }, {
            "title": "Sum the unit-width contributions",
            "description": "Write each contribution as a difference of consecutive cubic expressions; the interior terms cancel. Reversed bounds reverse the sign.",
            "math": rf"j(j+1)=\frac{{(j+1)^3-(j+1)-(j^3-j)}}{{3}},\qquad "
                    rf"I=\left[\frac{{j^3-j}}{{3}}\right]_{{{lower}}}^{{{upper}}}={latex(answer)}",
        }]
        return verified_result(s, answer, steps, latex(answer))

    match = SINE_SUM_PRODUCT.fullmatch(text)
    if match:
        a, b, c, d = map(int, match.group("a", "b", "c", "d"))
        if not (1 <= a <= b and 1 <= c <= d and match["x"] not in (match["k"], match["n"])):
            return {"status": "unsupported sine sum bounds or indices"}
        first, last = max(a, c), min(b, d)
        count = max(0, last-first+1)
        answer = count*s.pi
        x = match["x"]
        steps = [{
            "title": "Use sine orthogonality",
            "description": "Expand the product into pairs of sine waves. Product-to-sum leaves only the matching frequencies after a full period.",
            "math": rf"\int_0^{{2\pi}}\sin(p{x})\sin(q{x})\,d{x}"
                    r"=\begin{cases}\pi & p=q\\0 & p\ne q\end{cases}\quad(p,q\ge 1)",
        }, {
            "title": "Count the shared frequencies",
            "description": f"There are {count} frequencies in both sums, each contributing pi.",
            "math": rf"I={count}\cdot\pi={latex(answer)}",
        }]
        return verified_result(s, answer, steps, latex(answer))

    match = RECIPROCAL_FLOOR.fullmatch(text)
    if match:
        p, q = map(int, match.group("p", "q"))
        if not 0 < p < q:
            return {"status": "unsupported reciprocal-floor base"}
        base = s.Rational(p, q)
        answer = 1+(1/base-1)*s.log(1-base)
        x = match["x"]
        steps = [{
            "title": "Split where the floor changes",
            "description": "The floor is constant on each interval. The positive contributions can be added as a convergent series.",
            "math": rf"\frac1{{n+1}}<{x}\le\frac1n\ \Longrightarrow\ \lfloor1/{x}\rfloor=n,"
                    rf"\qquad I=\sum_{{n=1}}^\infty\frac{{\left({latex(base)}\right)^n}}{{n(n+1)}}",
        }, {
            "title": "Sum using the logarithm series",
            "description": "Split the reciprocal into 1/n minus 1/(n+1), then shift the second series by one index.",
            "math": rf"\sum_{{n=1}}^\infty\frac{{r^n}}{{n}}=-\ln(1-r),\qquad "
                    rf"I=1+(r^{{-1}}-1)\ln(1-r)={latex(answer)},\quad r={latex(base)}",
        }]
        return verified_result(s, answer, steps, latex(answer))

    match = BESSEL_MOMENT.fullmatch(text)
    if match:
        power = int(match["m"] or 1)
        order = s.Rational(int(match["p"]), int(match["q"]))
        if power > 16 or abs(order) >= power+1:
            return {"status": "Bessel moment convergence or range not established"}
        mu = s.Integer(power+1)
        a, b = (mu+order)/2, (mu-order)/2
        answer = s.simplify(s.expand_func(2**(mu-2)*s.gamma(a)*s.gamma(b)))
        steps = [{
            "title": "Check convergence and apply the Bessel moment",
            "description": "The modified Bessel function decays exponentially at infinity. At zero the moment converges when the Mellin exponent exceeds the absolute order.",
            "math": r"\int_0^\infty t^{\mu-1}K_\nu(t)\,dt="
                    r"2^{\mu-2}\Gamma\!\left(\frac{\mu+\nu}{2}\right)"
                    r"\Gamma\!\left(\frac{\mu-\nu}{2}\right),\qquad \mu>|\nu|",
        }, {
            "title": "Evaluate the gamma product",
            "description": "Substitute the exponent and order, then simplify the gamma values using recurrence and reflection where applicable.",
            "math": rf"\mu={latex(mu)},\quad\nu={latex(order)},\qquad "
                    rf"I={latex(2**(mu-2))}\,\Gamma\!\left({latex(a)}\right)"
                    rf"\Gamma\!\left({latex(b)}\right)={latex(answer)}",
        }]
        return verified_result(s, answer, steps, latex(answer))
    return None


def identity_solution(s, expression, x, lower, upper, latex):
    """Evaluate definite integrals by identities when a primitive is not useful."""
    if lower != 0 or upper.is_Rational is not True or upper <= 0:
        return None

    squared_log = x * expression
    scale = s.Wild("scale", exclude=[x])
    match = squared_log.match(s.log(1 + scale*x)**2) if squared_log.has(s.log) else None
    if match and match[scale].is_Rational and match[scale] > 0:
        q = 1 / (1 + match[scale]*upper)
        base = latex(q)
        answer = (2*s.zeta(3) - 2*s.polylog(3, q) + 2*s.log(q)*s.polylog(2, q)
                  + s.log(q)**2*s.log(1-q) - s.log(q)**3/3)
        steps = [
            {
                "title": "Change to logarithmic coordinates",
                "description": "The apparent pole at zero is removable: the squared logarithm vanishes quadratically.",
                "math": rf"u=\frac{{1}}{{1+{latex(match[scale]*x)}}},\qquad "
                        rf"I=\int_{{{base}}}^1\ln^2 u\left(\frac1u+\frac1{{1-u}}\right)\,du",
            },
            {
                "title": "Integrate the two terms",
                "description": "Use the logarithm power rule on the first term and the polylogarithm derivative on the second. At u = 1 the resulting primitive tends to twice zeta(3).",
                "math": r"\frac{\ln^3 u}{3}-\ln^2 u\ln(1-u)-2\ln u\,\operatorname{Li}_2(u)+2\operatorname{Li}_3(u)",
            },
        ]
        if q == s.S.Half:
            log2 = r"\ln 2"
            steps.append({
                "title": "Simplify using the half-argument identities",
                "description": "The logarithm terms cancel after substituting the dilogarithm and trilogarithm values.",
                "math": rf"\begin{{gathered}}\operatorname{{Li}}_2(1/2)=\frac{{\pi^2}}{{12}}-\frac{{({log2})^2}}{{2}}\\"
                        rf"\operatorname{{Li}}_3(1/2)=\frac78\zeta(3)-\frac{{\pi^2 {log2}}}{{12}}+\frac{{({log2})^3}}{{6}}\\"
                        r"I=\frac{\zeta(3)}{4}\end{gathered}",
            })
            answer = s.zeta(3)/4
        else:
            steps.append({"title": "Evaluate the endpoints", "description": "Subtract the primitive at the new lower bound.", "math": f"I={latex(answer)}"})
        return answer, steps, latex(answer)

    if upper != 1:
        return None

    power = s.Wild("power", properties=[lambda value: value.is_Integer and 1 <= value <= 12])
    degree = s.Wild("degree", properties=[lambda value: value.is_Integer and 1 <= value <= 12])
    match = expression.match(s.log(x)**power / (1+x**degree)) if expression.has(s.log(x)) else None
    if match:
        k, m = match[power], match[degree]
        order = k + 1
        coefficient = (-1)**k * s.factorial(k) / (2*m)**order
        answer = coefficient * (s.zeta(order, 1/(2*m)) - s.zeta(order, (m+1)/(2*m)))
        steps = [
            {
                "title": "Expand the rational factor",
                "description": "The geometric series converges inside the interval. Its partial sums are bounded by 2, and the logarithm power is integrable, so integrate term by term.",
                "math": rf"\frac1{{1+{latex(x**m)}}}=\sum_{{j=0}}^\infty(-1)^j {latex(x)}^{{{m}j}}",
            },
            {
                "title": "Evaluate each logarithm moment",
                "description": "Set the integration variable equal to the exponential of a negative parameter. Each moment becomes a gamma integral.",
                "math": rf"\int_0^1 {latex(x)}^{{{m}j}}\ln^{{{k}}}({latex(x)})\,d{latex(x)}"
                        rf"=\frac{{(-1)^{{{k}}}{k}!}}{{({m}j+1)^{{{order}}}}}",
            },
            {
                "title": "Separate the even and odd terms",
                "description": "The two series are Hurwitz zeta values after factoring out the common denominator scale.",
                "math": f"I={latex(answer)}",
            },
        ]
        return answer, steps, latex(answer)

    polynomial = expression * s.sqrt(1-x**4)
    if polynomial.is_polynomial(x):
        poly = s.Poly(polynomial, x)
        if poly.is_zero or poly.degree() > 16 or not all(c.is_Rational for c in poly.coeffs()):
            return None
        varpi = s.Symbol("varpi", positive=True)

        def moment(n):
            result = (varpi/2, s.pi/4, s.beta(s.Rational(3, 4), s.S.Half)/4, s.S.Half)[n % 4]
            for k in range(n % 4, n, 4):
                result *= s.Rational(k+1, k+3)
            return result

        exact = s.Add(*(coefficient*moment(n) for (n,), coefficient in poly.terms()))
        value = exact.subs(varpi, s.beta(s.Rational(1, 4), s.S.Half)/2)
        steps = [
            {
                "title": "Split the polynomial into moments",
                "description": "Substitute the fourth power of the integration variable in each monomial integral. The beta integral converges at both endpoints.",
                "math": rf"I={latex(s.Add(*(c*s.Symbol(f'M_{n}') for (n,), c in poly.terms())))},\qquad "
                        r"M_n=\frac14 B\left(\frac{n+1}{4},\frac12\right)",
            },
            {
                "title": "Reduce the beta values",
                "description": "The beta recurrence reduces the higher powers. The lemniscate constant is twice the zeroth moment, so it is optional notation rather than an input.",
                "math": r"\begin{gathered}M_{n+4}=\frac{n+1}{n+3}M_n,\quad "
                        r"\varpi=3(M_0-M_4)=2M_0\\M_1=\frac{\pi}{4},\quad M_3=\frac12\end{gathered}",
            },
            {"title": "Combine the moments", "description": "Multiply the moment values by their original coefficients and add.", "math": f"I={latex(exact)}"},
        ]
        return value, steps, latex(exact)

    return None


def gaussian_moments(s, expression, x, lower, upper, latex):
    if lower != 0 or upper != s.oo:
        return None
    for exponential in expression.atoms(s.exp):
        scale = -exponential.args[0]/x**2
        if not (scale.is_Rational and scale > 0):
            continue
        ratio = expression/exponential
        if not ratio.is_rational_function(x):
            continue
        polynomial = s.cancel(ratio)
        if not polynomial.is_polynomial(x):
            continue
        poly = s.Poly(polynomial, x)
        if poly.is_zero or poly.degree() > 16 or not all(c.is_Rational for c in poly.coeffs()):
            continue
        answer = s.simplify(sum(c*s.gamma(s.Rational(n+1, 2))/(2*scale**s.Rational(n+1, 2))
                                for (n,), c in poly.terms()))
        variable = latex(x)
        u = "t" if variable == "u" else "u"
        steps = [{
            "title": "Collect the polynomial and Gaussian factors",
            "description": "Cancel common polynomial factors. Any isolated holes removed by cancellation have finite limits and do not affect the integral.",
            "math": rf"{latex(polynomial*exponential)}",
        }, {
            "title": "Evaluate the Gaussian moments",
            "description": "Substitute the square of the variable times the Gaussian coefficient. Each resulting gamma integral converges at both ends.",
            "math": rf"{u}={latex(scale*x**2)},\qquad \int_0^\infty {variable}^n {latex(exponential)}\,d{variable}"
                    rf"=\frac{{\Gamma((n+1)/2)}}{{2\left({latex(scale)}\right)^{{(n+1)/2}}}}",
        }, {
            "title": "Combine the moments",
            "description": "Multiply each moment by its polynomial coefficient and add.",
            "math": f"I={latex(answer)}",
        }]
        return answer, steps, latex(answer)
    return None


def numerical_solution(s, integral, expression, x, lower, upper, interval, continuous_on, latex):
    import mpmath as mp

    start, end = interval.start, interval.end
    proper = not interval.left_open and not interval.right_open and continuous_on(expression, interval)
    segments = [(expression, x, lower, upper)]
    convergence = {
        "title": "Check the interval",
        "description": "The integrand is continuous on the closed interval, so the definite integral exists.",
        "math": rf"I={latex(integral)}",
    }
    if not proper:
        if not continuous_on(expression, s.Interval.open(start, end)):
            return {"status": "numerical convergence not established"}
        u = s.Symbol("u" if x.name != "u" else "v", positive=True)
        if start == -s.oo and end == s.oo:
            split = s.S.Zero
        elif start == -s.oo:
            split = end - 1
        elif end == s.oo:
            split = start + 1
        else:
            split = (start + end)/2

        segments = []
        checks = []
        for endpoint, side in ((start, 1), (end, -1)):
            if endpoint.is_finite is True:
                substitution = endpoint + (split-endpoint)*u**4
                jacobian = 4*abs(split-endpoint)*u**3
            else:
                substitution = split - side*(u**-4 - 1)
                jacobian = 4*u**-5
            weighted = expression.subs(x, substitution) * jacobian
            if weighted.is_rational_function(u):
                weighted = s.cancel(weighted)
            else:
                weighted = s.factor_terms(weighted)
            limit = s.limit(weighted, u, 0, dir="+")
            if (limit.is_finite is not True or limit.is_real is not True
                    or limit.has(s.AccumBounds, s.Limit)):
                return {"status": "improper endpoint limit not established"}
            segments.append((weighted, u, s.S.Zero, s.S.One))
            checks.append(
                rf"{latex(x)}={latex(substitution)},\quad "
                rf"\lim_{{{latex(u)}\to0^+}}g_{{{len(checks)+1}}}({latex(u)})={latex(limit)}"
            )
        convergence = {
            "title": "Check both ends separately",
            "description": "Split the interval at the point shown. Each substitution maps one half to (0, 1], with the original endpoint at zero. Each weighted integrand g includes the absolute Jacobian and has a finite limit there; neither half relies on cancellation with the other.",
            "math": rf"\begin{{gathered}}\text{{Split at }}{latex(x)}={latex(split)}\\"
                    + r"\\".join(checks) + r"\end{gathered}",
        }

    with mp.workdps(32):
        estimate = crosscheck = uncertainty = mp.mpf(0)
        for segment, variable, lower_bound, upper_bound in segments:
            a, b = (mp.mpf(str(bound.evalf(34))) for bound in (lower_bound, upper_bound))
            if a == b:
                return {"status": "numerical bounds collapsed"}
            evaluate = s.lambdify(variable, segment, modules="mpmath", docstring_limit=0)

            def integrand(point):
                # A fourth-power substitution can hide the distance from a finite endpoint.
                extra = int(max(0, -4*mp.log10(point))) if not proper and 0 < point < mp.mpf("0.01") else 0
                with mp.extradps(extra):
                    value = evaluate(point)
                    if not mp.isfinite(value) or mp.im(value) != 0:
                        raise ValueError("Non-real or non-finite sample")
                    return mp.re(value)

            panels = [a + (b-a)*mp.mpf(index)/4 for index in range(5)]
            crosscheck_panels = [a, a+(b-a)/3, a+2*(b-a)/3, b]
            try:
                segment_value, error = mp.quadts(integrand, panels, error=True, maxdegree=6)
                segment_check, other_error = mp.quadgl(integrand, crosscheck_panels, error=True, maxdegree=6)
            except (ArithmeticError, ValueError):
                return {"status": "numerical evaluation failed"}
            if not all(mp.isfinite(value) for value in (segment_value, segment_check, error, other_error)):
                return {"status": "numerical evaluation failed"}
            estimate += segment_value
            crosscheck += segment_check
            uncertainty += max(abs(segment_value-segment_check), error, other_error)
        reversed_improper = not proper and lower > upper
        if reversed_improper:
            estimate, crosscheck = -estimate, -crosscheck

        tolerance = mp.mpf("1e-16") * max(1, abs(estimate))
        if uncertainty > tolerance:
            return {"status": "quadrature methods did not agree"}

        reference = float(estimate)
        if not math.isfinite(reference) or abs(reference) > 10**12:
            return {"status": "numerical value out of range"}
        # Do not grade rounding ties when the numerical agreement cannot resolve them.
        uncertainty = max(tolerance, abs(mp.mpf(reference)-estimate))
        for places in (1, 2):
            factor = 10**places
            minimum = max(0, abs(estimate)-uncertainty)*factor
            maximum = (abs(estimate)+uncertainty)*factor
            if mp.floor(minimum + mp.mpf("0.5")) != mp.floor(maximum + mp.mpf("0.5")):
                return {"status": "numerical rounding boundary unresolved"}

        def decimal_tex(value):
            mantissa, separator, exponent = mp.nstr(value, 12).partition("e")
            return rf"{mantissa}\times 10^{{{int(exponent)}}}" if separator else mantissa

        approximation = decimal_tex(estimate)
        return {
            "status": "solved",
            "answer": rf"\[\approx {approximation}\]",
            "value": reference,
            "approximate": True,
            "steps": [
                convergence,
                {
                    "title": "Estimate the integral",
                    "description": "Use tanh–sinh quadrature with four panels per piece and add their areas."
                                   + (" Negate the sum because the bounds are reversed." if reversed_improper else ""),
                    "math": rf"I_{{\mathrm{{TS}}}}\approx {approximation}",
                },
                {
                    "title": "Cross-check with a different method",
                    "description": "Gauss–Legendre quadrature with three panels per piece agrees. This is a numerical estimate, not an exact expression or a rigorous error bound.",
                    "math": rf"I_{{\mathrm{{GL}}}}\approx {decimal_tex(crosscheck)}",
                },
            ],
        }


def textbook_primitive(s, integrand, x, latex):
    from sympy.integrals import manualintegrate as rules

    def parts_step(variable, u, dv, v, remainder):
        diff = rf"\,d{latex(variable)}"
        return {
            "title": "Integrate by parts",
            "description": "Differentiate the first factor and integrate the second, then use the product rule in reverse.",
            "math": rf"\begin{{gathered}}u={latex(u)},\quad dv={latex(dv)}{diff},\quad v={latex(v)}\\"
                    rf"\int {latex(u*dv)}{diff}={latex(u*v)}-\int {latex(remainder)}{diff}\end{{gathered}}",
        }

    def show_steps(rule, steps):
        if len(steps) >= 5:
            return
        if isinstance(rule, rules.AlternativeRule):
            show_steps(rule.alternatives[0], steps)
        elif isinstance(rule, rules.ConstantTimesRule):
            show_steps(rule.substep, steps)
        elif isinstance(rule, rules.AddRule):
            for child in rule.substeps:
                show_steps(child, steps)
        elif isinstance(rule, rules.URule):
            variable, replacement = rule.variable, rule.u_func
            u = s.Symbol("w" if str(variable).lstrip("_") == "u" else "u")
            rewritten = rule.substep.integrand.xreplace({rule.u_var: u})
            steps.append({
                "title": "Use substitution (reverse chain rule)",
                "description": "Differentiate the inner expression and replace the matching factor and differential.",
                "math": rf"{latex(u)}={latex(replacement)},\quad d{latex(u)}={latex(s.diff(replacement, variable))}\,d{latex(variable)},"
                        rf"\quad\int {latex(rule.integrand)}\,d{latex(variable)}=\int {latex(rewritten)}\,d{latex(u)}",
            })
        elif isinstance(rule, rules.PartsRule) and rule.second_step is not None:
            v = rule.v_step.eval()
            steps.append(parts_step(rule.variable, rule.u, rule.dv, v, rule.second_step.integrand))
            show_steps(rule.second_step, steps)
        elif isinstance(rule, rules.CyclicPartsRule):
            first = rule.parts_rules[0]
            v = first.v_step.eval()
            steps.append(parts_step(rule.variable, first.u, first.dv, v, v*s.diff(first.u, rule.variable)))
            if len(steps) < 5:
                i = s.Symbol("I")
                rhs = rule.eval()*(1-rule.coefficient) + rule.coefficient*i
                steps.append({
                    "title": "Repeat integration by parts",
                    "description": "The original integral reappears. Move it to the left side and solve for it.",
                    "math": rf"I={latex(rhs)},\qquad I={latex(rule.eval())}",
                })
        elif isinstance(rule, rules.RewriteRule):
            steps.append({
                "title": "Rewrite before integrating",
                "description": "Use an equivalent form that exposes a simpler integration rule.",
                "math": rf"{latex(rule.integrand)}={latex(rule.rewritten)}",
            })
            show_steps(rule.substep, steps)
        elif isinstance(rule, rules.PowerRule) and rule.exp != -1:
            steps.append({
                "title": "Apply the power rule",
                "description": "Increase the exponent by one and divide by the new exponent.",
                "math": rf"\int {latex(rule.integrand)}\,d{latex(rule.variable)}={latex(rule.eval())}+C",
            })

    rule = rules.integral_steps(integrand, x)
    primitive = rule.eval()
    if not primitive.has(s.Integral, s.Piecewise):
        steps = []
        show_steps(rule, steps)
        return primitive, [step for step in steps if len(step["math"]) <= 1000]

    # Try parts when a logarithm or inverse function becomes simpler upon differentiation.
    inverse_functions = (s.log, s.asin, s.acos, s.atan, s.asinh, s.acosh, s.atanh)
    for u in s.Mul.make_args(integrand):
        if u.func not in inverse_functions or not u.has(x):
            continue
        dv = integrand/u
        v = rules.integral_steps(dv, x).eval()
        if v.has(s.Integral, s.Piecewise):
            continue
        remainder = s.trigsimp(v*s.diff(u, x))
        integrated_remainder = s.integrate(remainder, x)
        if not integrated_remainder.has(s.Integral, s.Piecewise):
            step = parts_step(x, u, dv, v, remainder)
            return u*v-integrated_remainder, [step] if len(step["math"]) <= 1000 else []
    return None, []


def solve_integral(text, mode="symbolic"):
    import sympy as s
    from sympy.calculus.util import continuous_domain
    from sympy.core.function import AppliedUndef
    from sympy.parsing.latex import parse_latex
    from sympy.parsing.latex.errors import LaTeXParsingError

    def latex(expr):
        return s.latex(expr, ln_notation=True)

    if mode == "numerical" and any(pattern.fullmatch(text) for pattern in STRUCTURED_PATTERNS):
        return {"status": "structured integral requires exact mode"}
    if mode != "numerical":
        structured = structured_integral(s, text, latex)
        if structured is not None:
            return structured

    try:
        integral = parse_latex(text, strict=True)
    except LaTeXParsingError:
        return {"status": "parse rejected"}
    if not isinstance(integral, s.Integral) or len(integral.limits) != 1:
        return {"status": "not a standalone integral"}
    limit = integral.limits[0]
    if len(limit) != 3:
        return {"status": "not a definite integral"}
    variable, lower, upper = limit
    if str(variable) == "e":
        return {"status": "ambiguous constant"}
    x = s.Symbol(str(variable), real=True)
    replacements = {variable: x, s.Symbol("e"): s.E, s.Symbol("pi"): s.pi}
    # The LaTeX parser reads x(...) as an undefined function even when x is the integration variable.
    original = integral.function.replace(
        lambda node: isinstance(node, AppliedUndef) and node.func.__name__ == str(variable) and len(node.args) == 1,
        lambda node: variable*node.args[0],
    ).xreplace(replacements)
    lower, upper = (bound.xreplace(replacements) for bound in (lower, upper))
    if any(expr.has(AppliedUndef) for expr in (original, lower, upper)):
        return {"status": "undefined function in integral"}
    if (original.free_symbols - {x} or lower.free_symbols or upper.free_symbols
            or original.has(s.Float) or lower.has(s.Float) or upper.has(s.Float)
            or lower.is_extended_real is not True or upper.is_extended_real is not True):
        return {"status": "non-exact or parameterized input"}
    direction = (upper > lower)
    if direction not in (s.true, s.false):
        return {"status": "unknown bound order"}
    start, end = (lower, upper) if direction else (upper, lower)
    interval = s.Interval.open(start, end)
    if start == end:
        return {"status": "equal bounds"}

    if mode != "numerical":
        identity = gaussian_moments(s, original, x, lower, upper, latex)
        if identity is None:
            identity = identity_solution(s, original, x, lower, upper, latex)
        if identity is not None:
            answer, steps, display = identity
            return verified_result(s, answer, steps, display, real_domain_proven=True)
        if mode == "identity":
            return {"status": "no matching identity"}

    def continuous_on(expr, region):
        try:
            return region.is_subset(continuous_domain(expr, x, region)) is True
        except (KeyError, NotImplementedError, TypeError, ValueError):
            if expr.func in (s.erf, s.erfi, s.erfc) and expr.args[0].is_real is True:
                return continuous_on(expr.args[0], region)
            if expr.is_Add or expr.is_Mul:
                return all(continuous_on(term, region) for term in expr.args)
            return False

    if mode == "numerical":
        integral = s.Integral(original, (x, lower, upper))
        return numerical_solution(s, integral, original, x, lower, upper, s.Interval(start, end), continuous_on, latex)

    if not continuous_on(original, interval):
        return {"status": "interior domain not verified"}

    answer = None
    steps = []

    if start.is_finite and end.is_finite and (start == -end or 0 < s.count_ops(original) <= 30):
        mirror = start + end - x
        reflected = original.subs(x, mirror)
        paired = original + reflected
        if paired.has(x) and reflected != original and not original.is_polynomial(x):
            paired = s.simplify(paired)
        if not paired.has(x) and paired.is_real is True and continuous_on(original, s.Interval(start, end)):
            answer = s.simplify((upper-lower)*paired/2)
            steps = [{
                "title": "Pair points reflected across the midpoint",
                "description": "Substitute the reflected variable. It swaps the bounds and reverses the differential, so the reflected integrand has the same integral.",
                "math": rf"f({latex(x)})+f({latex(mirror)})={latex(paired)}",
            }, {
                "title": "Integrate the constant sum",
                "description": "The sum integrates to twice the original integral. Multiply by the signed interval length and divide by two.",
                "math": rf"I=\frac{{\left({latex(upper-lower)}\right)\left({latex(paired)}\right)}}{{2}}={latex(answer)}",
            }]

    if answer is None:
        integrand = s.factor_terms(original)
        if integrand != original:
            steps.append({
                "title": "Simplify the integrand",
                "description": "Rewrite the integrand on the given interval before finding an antiderivative.",
                "math": rf"{latex(original)}={latex(integrand)}",
            })
        if integrand.is_rational_function(x):
            fractions = s.apart(integrand, x)
            if fractions != integrand and s.cancel(fractions - integrand) == 0:
                steps.append({
                    "title": "Split into partial fractions",
                    "description": "Rewrite the rational function as simpler terms that can be integrated separately.",
                    "math": rf"{latex(integrand)}={latex(fractions)}",
                })
                integrand = fractions

        def verified_primitive(candidate):
            return (candidate is not None and not candidate.has(s.Integral, s.Piecewise, s.Float)
                    and s.simplify(s.diff(candidate, x) - original) == 0
                    and continuous_on(candidate, interval))

        primitive, rule_steps = textbook_primitive(s, integrand, x, latex)
        if verified_primitive(primitive):
            steps.extend(rule_steps)
        else:
            primitive = s.integrate(integrand, x)
            if not verified_primitive(primitive):
                return {"status": "antiderivative not verified"}

        def at_bound(bound, side):
            if bound.is_finite:
                value = primitive.subs(x, bound)
                if value.is_finite is True and continuous_on(primitive, s.Interval(start, end)):
                    return value
            return s.limit(primitive, x, bound, dir=side)

        bottom = at_bound(start, "+")
        top = at_bound(end, "-")
        if not all(value.is_finite is True for value in (bottom, top)):
            return {"status": "finite endpoint limits not verified"}
        lower_value, upper_value = (bottom, top) if direction else (top, bottom)
        answer = s.simplify(upper_value - lower_value)
        steps.extend([
            {
                "title": "Find and verify an antiderivative",
                "description": "Symbolic integration gives the expression below. Differentiating it recovers the integrand.",
                "math": rf"F({latex(x)})={latex(primitive)},\qquad F'({latex(x)})={latex(integrand)}",
            },
            {
                "title": "Evaluate at the bounds",
                "description": "Take the endpoint limits from inside the interval and subtract the lower value from the upper value.",
                "math": rf"\left.F({latex(x)})\right|_{{{latex(lower)}}}^{{{latex(upper)}}}="
                        rf"\left({latex(upper_value)}\right)-\left({latex(lower_value)}\right)={latex(answer)}",
            },
        ])

    return verified_result(s, answer, steps, latex(answer))


def verified_result(s, answer, steps, display, real_domain_proven=False):
    if (answer.free_symbols or answer.has(s.Integral, s.Limit, s.Piecewise, s.Float)
            or answer.is_real is False or answer.is_finite is False
            or (not real_domain_proven and (answer.is_real is not True or answer.is_finite is not True))):
        return {"status": "exact real value not verified"}
    try:
        value = float(answer.evalf(24))
    except (TypeError, ValueError, OverflowError):
        return {"status": "numeric value not verified"}
    if not math.isfinite(value) or abs(value) > 2**53 - 1 or (value == 0 and answer != 0):
        return {"status": "numeric value out of range"}
    if any(len(step["math"]) > 1500 for step in steps):
        return {"status": "worked output too long"}
    return {"status": "solved", "answer": rf"\[{display}\]", "value": value, "steps": steps}


def serve_worker(connection, mode):
    from sympy.parsing.latex import parse_latex

    with connection:
        parse_latex("1", strict=True)
        connection.send("ready")
        while True:
            text = connection.recv()
            if text is None:
                return
            try:
                result = solve_integral(text, mode)
            except (NotImplementedError, RecursionError, ValueError, ZeroDivisionError) as error:
                result = {"status": f"math operation declined: {type(error).__name__}"}
            connection.send(result)


def run_batch(puzzles, timeout, mode):
    context = get_context("spawn")
    process = connection = None
    results = []
    try:
        for puzzle in puzzles:
            text = prepare_integral(puzzle["prompt"])
            if puzzle["category"] != "Integrals" or text is None:
                results.append((puzzle, {"status": "unsupported question format"}))
                continue
            if mode == "identity" and not re.search(r"\\(?:ln\b|lceil|lfloor|sum|exp\b)|K_|e\s*\^|\\sqrt\s*\{\s*1\s*-", text):
                results.append((puzzle, {"status": "outside identity scan"}))
                continue
            if process is None:
                connection, child_connection = context.Pipe()
                with child_connection:
                    child = context.Process(target=serve_worker, args=(child_connection, mode))
                    child.start()
                process = child
                if not connection.poll(30) or connection.recv() != "ready":
                    raise RuntimeError("Symbolic worker failed to initialize.")
            connection.send(text)
            if not connection.poll(timeout):
                results.append((puzzle, {"status": "timed out"}))
                process.kill()
                process.join()
                connection.close()
                process = connection = None
                continue
            try:
                results.append((puzzle, connection.recv()))
            except EOFError:
                print(f'{puzzle["id"]}: symbolic worker exited unexpectedly', file=sys.stderr, flush=True)
                results.append((puzzle, {"status": "worker exited unexpectedly"}))
                process.join()
                connection.close()
                process = connection = None
        if process is not None:
            connection.send(None)
            process.join(1)
    finally:
        if process is not None:
            if process.is_alive():
                process.kill()
            process.join()
        if connection is not None:
            connection.close()
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--timeout", type=float, default=3, help="seconds per puzzle after worker startup")
    parser.add_argument("--keep-existing", action="store_true", help="retry only questions without a current generated solution")
    parser.add_argument("--from-date", type=date.fromisoformat, help="only retry dates on or after YYYY-MM-DD")
    parser.add_argument("--through-date", type=date.fromisoformat, help="only retry dates on or before YYYY-MM-DD")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--identities-only", action="store_true", help="scan for the definite-integral identity methods without retrying general symbolic integration")
    modes.add_argument("--numerical-only", action="store_true", help="add numerically cross-checked estimates to unanswered definite integrals")
    modes.add_argument("--upgrade-numerical", action="store_true", help="retry numerical entries using exact integration rules")
    args = parser.parse_args()
    if args.workers < 1 or not math.isfinite(args.timeout) or args.timeout <= 0:
        parser.error("workers and timeout must be positive")
    if args.from_date and args.through_date and args.from_date > args.through_date:
        parser.error("--from-date must not be after --through-date")

    data = (ROOT / "builtin-puzzles.js").read_text(encoding="utf-8").strip()
    if not data.startswith(SCRIPT_PREFIX) or not data.endswith(";"):
        raise ValueError("Built-in archive does not contain the expected JSON assignment.")
    puzzles = json.loads(data[len(SCRIPT_PREFIX):-1])
    output = ROOT / "generated-solutions.js"
    output_prefix = "// Generated by generate_solutions.py.\nwindow.GENERATED_SOLUTIONS = "
    solutions = {}
    mode = "numerical" if args.numerical_only else "identity" if args.identities_only else "symbolic"
    if (args.keep_existing or args.upgrade_numerical or args.from_date or args.through_date
            or mode != "symbolic") and output.is_file():
        data = output.read_text(encoding="utf-8").strip()
        if not data.startswith(output_prefix) or not data.endswith(";"):
            raise ValueError("Generated solutions do not contain the expected JSON assignment.")
        previous = json.loads(data[len(output_prefix):-1])
        solutions = {
            puzzle["id"]: previous[puzzle["id"]]
            for puzzle in puzzles
            if previous.get(puzzle["id"], {}).get("prompt") == puzzle["prompt"]
        }
    statuses = Counter()
    remaining = [puzzle for puzzle in puzzles if puzzle["id"] not in solutions
                 or (mode != "numerical" and solutions[puzzle["id"]].get("approximate"))]
    if args.upgrade_numerical:
        remaining = [puzzle for puzzle in remaining if solutions.get(puzzle["id"], {}).get("approximate")]
    if args.from_date or args.through_date:
        remaining = sorted(
            (puzzle for puzzle in remaining
             if (not args.from_date or puzzle["date"] >= args.from_date.isoformat())
             and (not args.through_date or puzzle["date"] <= args.through_date.isoformat())),
            key=lambda puzzle: puzzle["date"], reverse=True,
        )
    batches = [remaining[index:index + 25] for index in range(0, len(remaining), 25)]
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        for index, batch in enumerate(executor.map(lambda items: run_batch(items, args.timeout, mode), batches), start=1):
            for puzzle, result in batch:
                status = result.pop("status")
                previous = solutions.get(puzzle["id"], {})
                if (status == "solved" and previous.get("approximate") and not result.get("approximate")
                        and not math.isclose(result["value"], previous["value"], rel_tol=1e-10, abs_tol=1e-12)):
                    status = "exact result disagreed with numerical estimate"
                statuses[status] += 1
                if status == "solved":
                    solutions[puzzle["id"]] = {"prompt": puzzle["prompt"], **result}
            if index % 4 == 0:
                print(f"Checked {min(index * 25, len(remaining))}/{len(remaining)} questions; solved {statuses['solved']} in this pass.", flush=True)
    if not solutions:
        raise RuntimeError(f"No verified solutions generated; existing output not replaced. Outcomes: {dict(statuses)}")
    ordered = {puzzle["id"]: solutions[puzzle["id"]] for puzzle in puzzles if puzzle["id"] in solutions}
    output.write_text(
        output_prefix + json.dumps(ordered, indent=2, allow_nan=False) + ";\n",
        encoding="utf-8",
    )
    approximate = sum(entry.get("approximate", False) for entry in solutions.values())
    print(f"Archive coverage: {len(solutions)-approximate} symbolic and {approximate} numerical solutions from {len(puzzles)} questions.")
    print("By difficulty:", dict(Counter(puzzle["difficulty"] for puzzle in puzzles if puzzle["id"] in solutions)))
    print("Outcomes:", dict(statuses))


if __name__ == "__main__":
    main()

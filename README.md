# The Daily Integral Archive

This is PURE Ai slop!!! But so is the daily integral so I dont care!

My Math Archive is a calendar-based website for practicing integrals and keeping your own mathematics problems.

## Features

- **Calendar archive:** Browse questions by date and difficulty, or filter by subject. Integrals are selected by default. Existing Engineering-category problems remain available under All.
- **Integration methods:** Switch to Methods for explanations ordered from foundational to advanced, with Wikipedia references and links to worked archive examples; select a subject to return to the calendar.
- **Decode:** Browse built-in questions by calendar date, difficulty, notation features, method and solution status. Select a date and difficulty to open a matching question. A selected method shows its matching count out of the entries passing the difficulty, feature and solution filters, including repeated Daily questions. Filter for recorded methods or unverified suggestions; recorded labels come from exact worked steps, and notation detection is not a full mathematical analysis. Personal questions remain in the regular archive.
- **Solver:** Enter an integrand in `x`, optional integer or infinite bounds, and a method. A live mathematical preview shows the integral and lists methods the solver can handle, not every mathematically possible method. It supports exact steps for selected power, logarithm, reverse-chain, substitution, integration-by-parts, partial-fraction, trigonometric-identity, trigonometric-substitution, improper-limit and symmetry patterns; unsupported inputs are reported rather than guessed. Examples include `\sin(2x+1)`, `x\sin(x^2)`, `x^3e^{-x}`, `x^{-2}`, `x\ln(x)`, `\frac{1}{2x+1}`, `\sin^2(x)`, `\frac{1}{x^2+4}` and `e^{-2x}` with bounds `0` and `inf`. Repeated integration by parts supports selected integer-coefficient products through `x^8`. Partial fractions support two or three distinct factors of the form `(x+a)` and finite bounds that avoid their poles. The tangent substitution example requires a positive perfect-square constant in the denominator and finite bounds. Use LaTeX for functions, such as `\sin(2x)`, and omit multiplication signs in coefficients.
- **Daily integral:** Each populated archive date has a fixed Daily question selected from an existing Easy integral. Its original date and difficulty appear on the practice page.
- **Worked solutions:** Reveal available steps and answers when you are ready. Exact answers are preferred; numerical estimates are labeled and include a two-decimal-place approximation.
- **Solution status:** A small yellow star marks questions with no worked solution or only a numerical one.
- **Answer checking:** Enter a supported exact expression or a rounded decimal to check your answer. Supported functions include `erfc` for complementary error-function answers. The checker compares numerical values and is not a symbolic equivalence proof.
- **Personal archive:** Add your own questions, hints, answers, and notes. Problems are saved in your browser; use JSON export and import to back them up or transfer them.
- **Display:** Mathematical notation is rendered with MathJax, and the site supports light and dark themes.

The Daily assignments and exact solution snapshots are pinned in `beginner-puzzles.js` and do not change on reload or when the main solver bundle is rebuilt. Preserve existing assignments when adding new dates. Not every archive question has a worked solution.

## Publishing

Publish `index.html`, `play.html`, `styles.css`, `app.js`, `decode.js`, `solver-core.js`, `play.js`, `math-renderer.js`, `builtin-puzzles.js`, `beginner-puzzles.js`, and `generated-solutions.js` together on any static host. Open `index.html` to browse the archive. No Python process or third-party solver is needed on the published site. Equation rendering uses MathJax from a CDN.

## Rebuild symbolic solutions

From the project folder, using Python 3.10 or later:

```powershell
python -m pip install -r requirements.txt
python .\generate_solutions.py
```

This scans the built-in archive and writes `generated-solutions.js`. It prints coverage by difficulty and the reasons questions were skipped. Increase `--timeout` to give difficult integrals longer, at the cost of a slower build. Add `--keep-existing` to retain generated solutions whose prompts have not changed and retry the rest. Deploy the regenerated file alongside `play.html` and `play.js`. The practice page shows the worked steps only when requested and keeps the more specific local rules and any manually saved solutions.

The engine accepts supported standalone, single-variable definite integrals. It verifies the integration domain, differentiates the antiderivative to check it, and checks finite one-sided limits when needed. Unsupported notation, word problems without a matching local rule, and symbolic calculations that cannot be verified within the time budget are left unanswered rather than guessed. Custom questions added only in browser storage continue to use the built-in local rules and any saved answer or solution.

The symbolic engine tries textbook rules and shows the steps it used, including substitution (the reverse chain rule), integration by parts, and the power rule. Run `python .\generate_solutions.py --upgrade-numerical` to retry just the numerical entries with the exact solver. It retains the numerical fallback if no verified exact result is found and reports any disagreement rather than replacing the existing answer.

The engine can also pair an integrand with its midpoint reflection when the sum is constant on a verified continuous interval. It reads supported explicit logarithm bases and differentials written in fraction numerators. Run `python .\generate_solutions.py --keep-existing` for an archive-wide exact pass that retains previous solutions and retries unresolved questions and numerical estimates.

For suitable rational trigonometric integrals, the engine can use the tangent half-angle substitution, verify the transformed antiderivative, and evaluate its endpoint limits. It also recognizes positive Gaussian-over-quadratic integrals on the real line using a Laplace integral and the complementary error function.

For convergent cosine integrals over infinite intervals, it also applies the Fourier transform of a positive quadratic denominator, including cosine differences and reciprocal-difference substitutions.

The solver recognizes selected named functions and Greek integration variables, and uses Fourier and beta integral identities for supported hyperbolic-secant integrals.

It can also use definite-integral identities directly: beta integrals for polynomial numerators over a quartic square root, and polylogarithm or series identities for selected logarithmic integrands. The recognized lemniscate preamble is treated as context, not as an extra integral to evaluate. Run `python .\generate_solutions.py --identities-only` to scan for these methods without retrying slower antiderivative searches or replacing existing answers.

The exact solver also handles floor-ceiling products over integer bounds, powers with reciprocal floor exponents on \([0,1]\), products of finite sine sums over a full period, and polynomial Gaussian and modified Bessel \(K\) moments on the positive half-line. The Bessel rule can read the archive's second synchrotron function definition. To work backward through a date range, run `python .\generate_solutions.py --from-date 2026-11-24 --through-date 2026-12-04 --workers 1 --timeout 10`. A date-limited run retains existing solutions and only retries questions within the selected dates.

After the symbolic build, run `python .\generate_solutions.py --numerical-only` to add estimates for unanswered definite integrals. For improper integrals the engine checks continuity in the interior, then maps the two endpoint regions to finite intervals and requires finite real limits of both transformed integrands. It does not use principal values to bypass divergent tails or interior poles. The engine checks agreement between tanh–sinh and Gauss–Legendre quadrature on different subdivisions and declines results when the rounded answer is uncertain. The site labels these as numerical answers; the agreement check is not a rigorous error bound. Exact solutions take precedence, and a later symbolic run with `--keep-existing` can upgrade a numerical entry to an exact one.

## Focused checks

```powershell
python -m unittest test_generate_solutions
node --test .\decode.test.js
node --test .\play.test.js
```

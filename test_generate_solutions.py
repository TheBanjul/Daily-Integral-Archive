import json
import math
import unittest

import mpmath

from generate_solutions import ROOT, SCRIPT_PREFIX, prepare_integral, run_batch, solve_integral


class SymbolicSolutionsTest(unittest.TestCase):
    def solve(self, prompt):
        return solve_integral(prepare_integral(prompt))

    def test_partial_fractions_of_an_unseen_rational_function(self):
        result = self.solve(r"\int_{0}^{1} \frac{3x+4}{(x+1)(x+2)}\,dx")
        self.assertEqual(result["status"], "solved")
        self.assertAlmostEqual(result["value"], math.log(2) + 2 * math.log(1.5))
        self.assertTrue(any(step["title"] == "Split into partial fractions" for step in result["steps"]))

    def test_trigonometric_bounds_and_reversed_orientation(self):
        result = self.solve(r"\[\displaystyle \int_{\pi/2}^{0} \sin^3(x)\cos(x)\,\mathrm{d}x \]")
        self.assertEqual(result["answer"], r"\[- \frac{1}{4}\]")

    def test_improper_integrals_with_finite_limits(self):
        self.assertEqual(self.solve(r"\int_{0}^{1} \frac{1}{\sqrt{x}}\,dx")["answer"], r"\[2\]")
        result = self.solve(r"\int_{0}^{\infty} e^{-x^2}\,dx")
        self.assertAlmostEqual(result["value"], math.sqrt(math.pi) / 2)

    def test_refuses_poles_and_ambiguous_question_shapes(self):
        self.assertNotEqual(self.solve(r"\int_{-1}^{1} \frac{1}{x}\,dx")["status"], "solved")
        self.assertNotEqual(self.solve(r"\int_{0}^{1} \frac{1}{x}\,dx")["status"], "solved")
        self.assertIsNone(prepare_integral(r"\text{Find }a \text{ if } a=\int_0^1 x\,dx"))
        self.assertIsNone(prepare_integral(r"\int_{0}^{1}x\,dx+\int_{0}^{1}y\,dy"))

    def test_reports_when_symbolic_domain_cannot_be_determined(self):
        prompt = r"\int_{\frac{\pi}{2}-1}^{\frac{\pi}{2}+1}\cos(\sin^{-1}(\cos^{-1}(\sin x)))\,dx"
        self.assertEqual(self.solve(prompt)["status"], "interior domain not verified")

    def test_archive_identity_solutions_match_independent_quadrature(self):
        data = (ROOT / "builtin-puzzles.js").read_text(encoding="utf-8").strip()
        prompts = {p["id"]: p["prompt"] for p in json.loads(data[len(SCRIPT_PREFIX):-1])}
        cases = {
            "source-day-443-easy": lambda t: (4*t**4-3*t**3-3*t-4)/mpmath.sqrt(1-t**4),
            "source-day-444-hard": lambda x: mpmath.log1p(x)**2/x,
            "source-day-264-hard": lambda x: mpmath.log(x)**2/(1+x**3),
        }
        for puzzle_id, integrand in cases.items():
            with self.subTest(puzzle_id=puzzle_id), mpmath.workdps(35):
                result = self.solve(prompts[puzzle_id])
                self.assertEqual(result["status"], "solved")
                self.assertAlmostEqual(result["value"], float(mpmath.quad(integrand, [0, 0.5, 1])), places=12)

    def test_identity_methods_handle_changed_coefficients_and_bounds(self):
        result = self.solve(r"\int_0^1 \frac{3t^{5}}{\sqrt{1-t^{4}}}\,dt")
        self.assertAlmostEqual(result["value"], 3*math.pi/8)
        result = self.solve(r"\int_0^2 \frac{\ln^2(1+x)}{x}\,dx")
        self.assertAlmostEqual(result["value"], float(mpmath.quad(lambda x: mpmath.log1p(x)**2/x, [0, 2])))
        self.assertIsNone(prepare_integral(r"\text{Find }a\text{ from }\int_0^1x\,dx"))

    def test_numerical_methods_agree_with_an_independent_series(self):
        prompt = r"\int_1^0 e^{x^3}\,dx"
        result = solve_integral(prepare_integral(prompt), mode="numerical")
        expected = -sum(1/(math.factorial(n)*(3*n+1)) for n in range(20))
        self.assertEqual(result["status"], "solved")
        self.assertTrue(result["approximate"])
        self.assertTrue(result["answer"].startswith(r"\[\approx"))
        self.assertAlmostEqual(result["value"], expected, places=14)

    def test_numerical_fallback_declines_unverified_domains_and_rounding(self):
        cases = {
            r"\int_0^1 \frac{1}{x-1/3}\,dx": "numerical convergence not established",
            r"\int_0^1 \ln(x-2)\,dx": "numerical convergence not established",
            r"\int_0^1 f(x)\,dx": "undefined function in integral",
            r"\int_0^1 \frac{1}{x}\,dx": "improper endpoint limit not established",
            r"\int_{-\infty}^{\infty} \frac{x}{1+x^2}\,dx": "improper endpoint limit not established",
            r"\int_0^1 \frac18\,dx": "numerical rounding boundary unresolved",
        }
        for prompt, status in cases.items():
            with self.subTest(prompt=prompt):
                self.assertEqual(solve_integral(prepare_integral(prompt), mode="numerical")["status"], status)

    def test_numerical_improper_substitutions_preserve_the_value_and_orientation(self):
        cases = {
            r"\int_1^0 \frac{1}{\sqrt{1-x}}\,dx": -2,
            r"\int_0^1 \frac{1}{\sqrt{x(1-x)}}\,dx": math.pi,
            r"\int_1^\infty \frac{1}{x^2}\,dx": 1,
            r"\int_{-\infty}^{\infty} \frac{1}{1+x^2}\,dx": math.pi,
        }
        for prompt, expected in cases.items():
            with self.subTest(prompt=prompt):
                result = solve_integral(prepare_integral(prompt), mode="numerical")
                self.assertEqual(result["status"], "solved")
                self.assertEqual(result["steps"][0]["title"], "Check both ends separately")
                self.assertAlmostEqual(result["value"], expected, places=14)

    def test_exact_solution_explains_substitution_and_integration_by_parts(self):
        cases = (
            (r"\int_0^1 2x\cos(x^2)\,dx", math.sin(1), "Use substitution (reverse chain rule)"),
            (r"\int_0^1 x e^x\,dx", 1, "Integrate by parts"),
            (r"\int_0^1 e^x\sin(x)\,dx", (math.e*(math.sin(1)-math.cos(1))+1)/2, "Repeat integration by parts"),
            (r"\int_0^{\pi/3} \sec^2(x)\tanh^{-1}(\sin(x))\,dx",
             math.sqrt(3)*math.atanh(math.sqrt(3)/2)-1, "Integrate by parts"),
        )
        for prompt, expected, method in cases:
            with self.subTest(prompt=prompt):
                result = self.solve(prompt)
                self.assertEqual(result["status"], "solved")
                self.assertNotIn("approximate", result)
                self.assertAlmostEqual(result["value"], expected, places=13)
                self.assertIn(method, [step["title"] for step in result["steps"]])

    def test_floor_ceiling_product_sums_constant_intervals(self):
        result = self.solve(r"\int_{3}^{-2} \lceil x \rceil \lfloor x \rfloor\,dx")
        self.assertEqual(result["answer"], r"\[-10\]")
        self.assertIsNone(prepare_integral(r"\int_{-2}^{3}\lceil x\rceil\lfloor 2x\rfloor\,dx"))

    def test_sine_sum_products_count_only_shared_frequencies(self):
        def solve_sums(c, d):
            return self.solve(rf"\int_{{0}}^{{2\pi}}(\sum_{{j=2}}^{{6}}\sin(jt))"
                              rf"(\sum_{{k={c}}}^{{{d}}}\sin(kt))\,dt")

        self.assertAlmostEqual(solve_sums(4, 9)["value"], 3*math.pi)
        self.assertEqual(solve_sums(7, 9)["value"], 0)

    def test_gaussian_moments_allow_removable_holes_but_not_poles(self):
        result = self.solve(r"\int_{0}^{\infty} \frac{x^3-8}{x-2}e^{-2x^2}\,dx")
        self.assertAlmostEqual(result["value"], 0.5 + 17*math.sqrt(2*math.pi)/16)
        self.assertIn("Evaluate the Gaussian moments", [step["title"] for step in result["steps"]])
        self.assertEqual(self.solve(r"\int_{0}^{\infty}\frac{e^{-2x^2}}{x-2}\,dx")["status"],
                         "interior domain not verified")

    def test_reciprocal_floor_sums_to_a_logarithm(self):
        result = self.solve(r"\int_{0}^{1}\left(\frac{2}{3}\right)^{\lfloor 1/t\rfloor}\,dt")
        expected = math.fsum((2/3)**n/(n*(n+1)) for n in range(1, 200))
        self.assertAlmostEqual(result["value"], expected, places=14)
        self.assertEqual(self.solve(r"\int_{0}^{1}(\frac{2}{1})^{\lfloor 1/t\rfloor}\,dt")["status"],
                         "unsupported reciprocal-floor base")

    def test_bessel_moment_reads_archive_definition_and_checks_convergence(self):
        data = (ROOT / "builtin-puzzles.js").read_text(encoding="utf-8").strip()
        prompt = next(p["prompt"] for p in json.loads(data[len(SCRIPT_PREFIX):-1])
                      if p["id"] == "source-day-445-hard")
        result = self.solve(prompt)
        with mpmath.workdps(25):
            order = mpmath.mpf(2)/3
            expected = mpmath.quad(lambda x: x*mpmath.besselk(order, x), [0, 1, mpmath.inf])
        self.assertAlmostEqual(result["value"], float(expected), places=14)
        self.assertAlmostEqual(result["value"], 2*math.pi/(3*math.sqrt(3)), places=14)
        self.assertIsNone(prepare_integral(prompt.replace("G(x)", "H(x)", 1)))
        self.assertEqual(self.solve(r"\int_{0}^{\infty}tK_{\frac{4}{2}}(t)\,dt")["status"],
                         "Bessel moment convergence or range not established")

    def test_reflection_pairs_a_constant_sum_with_reversed_limits(self):
        result = self.solve(r"\int_{\pi/2}^{0}\frac{\sin^4(x)}{\sin^4(x)+\cos^4(x)}\,dx")
        self.assertAlmostEqual(result["value"], -math.pi/4)
        self.assertIn("Integrate the constant sum", [step["title"] for step in result["steps"]])
        result = self.solve(r"\int_{\pi/2}^{0}\frac{1}{x-\pi/4}\,dx")
        self.assertEqual(result["status"], "interior domain not verified")

    def test_fourier_methods_solve_unanswered_archive_integrals(self):
        data = (ROOT / "builtin-puzzles.js").read_text(encoding="utf-8").strip()
        prompts = {p["id"]: p["prompt"] for p in json.loads(data[len(SCRIPT_PREFIX):-1])}
        with mpmath.workdps(30):
            zeros = lambda n: ((n-mpmath.mpf("0.5"))*mpmath.pi +
                               mpmath.sqrt(((n-mpmath.mpf("0.5"))*mpmath.pi)**2+4))/2
            expected = {
                "source-day-101-hard": mpmath.quad(
                    lambda x: 2*mpmath.sin(x/2)**2/(x*x*(x*x+1)), [0, 1])
                    + mpmath.quad(lambda x: 1/(x*x*(x*x+1)), [1, mpmath.inf])
                    - mpmath.quadosc(lambda x: mpmath.cos(x)/(x*x*(x*x+1)),
                                     [1, mpmath.inf], omega=1),
                "source-day-136-hard": 2*mpmath.quadosc(
                    lambda x: mpmath.cos(x)/(x*x+1), [0, mpmath.inf], omega=1),
                "source-day-160-hard": 2*mpmath.quadosc(
                    lambda x: mpmath.cos(x-1/x)/(1+x*x), [1, mpmath.inf], zeros=zeros),
            }
            for puzzle_id, value in expected.items():
                with self.subTest(puzzle_id=puzzle_id):
                    result = solve_integral(prepare_integral(prompts[puzzle_id]), mode="identity")
                    self.assertEqual(result["status"], "solved")
                    self.assertAlmostEqual(result["value"], float(value), places=8)

    def test_fourier_methods_check_parameters_and_variable_names(self):
        cases = (
            (r"\int_{0}^{\infty}\frac{3\cos(2x)}{x^2+4}\,dx", 3*math.pi*math.exp(-4)/4),
            (r"\int_{-\infty}^{\infty}\frac{3(1-\cos(2x))}{x^2(x^2+4)}\,dx",
             3*math.pi/4*(2-(1-math.exp(-4))/2)),
            (r"\int_{0}^{\infty}\frac{2\cos(3(u-4/u))}{u^2+4}\,du",
             math.pi*math.exp(-12)/2),
        )
        for prompt, expected in cases:
            with self.subTest(prompt=prompt):
                result = solve_integral(prepare_integral(prompt), mode="identity")
                self.assertEqual(result["status"], "solved")
                self.assertAlmostEqual(result["value"], expected, places=13)
        renamed = solve_integral(prepare_integral(cases[-1][0]), mode="identity")
        self.assertIn("t=u", renamed["steps"][0]["math"])
        for prompt in (
            r"\int_{0}^{\infty}\frac{\cos(x)}{x^2-1}\,dx",
            r"\int_{0}^{1}\frac{\cos(x)}{x^2+1}\,dx",
        ):
            self.assertNotEqual(solve_integral(prepare_integral(prompt), mode="identity")["status"], "solved")

    def test_identity_scan_includes_fourier_candidates(self):
        puzzle = {"id": "fourier-test", "category": "Integrals",
                  "prompt": r"\int_{-\infty}^{\infty}\frac{\cos x}{x^2+1}\,dx"}
        self.assertEqual(run_batch([puzzle], 10, "identity")[0][1]["status"], "solved")

    def test_hyperbolic_secant_transforms_match_quadrature(self):
        cases = (
            (r"\int_{-\infty}^{\infty}\frac{\operatorname{sech}(x)}{\sec(x)}\,dx",
             lambda x: mpmath.cos(x)/mpmath.cosh(x)),
            (r"\int_{-\infty}^{\infty} e^{(4x/5-\ln 2)}\text{sech}(x)\,dx",
             lambda x: mpmath.exp(4*x/5)/(2*mpmath.cosh(x))),
            (r"\int_{-\infty}^{\infty} 3e^{x}\operatorname{sech}(2x)\,dx",
             lambda x: 3*mpmath.exp(x)/mpmath.cosh(2*x)),
        )
        with mpmath.workdps(30):
            for prompt, integrand in cases:
                with self.subTest(prompt=prompt):
                    result = solve_integral(prepare_integral(prompt), mode="identity")
                    self.assertEqual(result["status"], "solved")
                    self.assertAlmostEqual(result["value"],
                                           float(mpmath.quad(integrand, [-mpmath.inf, 0, mpmath.inf])),
                                           places=12)
        divergent = r"\int_{-\infty}^{\infty}e^{2x}\operatorname{sech}(2x)\,dx"
        self.assertNotEqual(solve_integral(prepare_integral(divergent), mode="identity")["status"], "solved")

    def test_greek_variables_and_named_functions_are_parsed_safely(self):
        result = self.solve(r"\int_{0}^{1}\theta^2\,d\theta")
        self.assertEqual(result["answer"], r"\[\frac{1}{3}\]")
        result = self.solve(r"\int_{0}^{1}\operatorname{erf}(x)\,dx")
        self.assertEqual(result["status"], "solved")
        self.assertAlmostEqual(result["value"], float(mpmath.quad(mpmath.erf, [0, 1])), places=13)
        self.assertIsNone(prepare_integral(r"\int_0^1\operatorname{unknown}(x)\,dx"))
        self.assertNotEqual(self.solve(r"\int_0^1\frac{\operatorname{csch}(x)}{x}\,dx")["status"], "solved")

    def test_exact_solver_reads_log_bases_and_fraction_differentials(self):
        result = self.solve(r"I = \int_{0}^{1} \log_2(4)^2\,dx")
        self.assertEqual(result["answer"], r"\[4\]")
        self.assertIsNone(prepare_integral(r"\int_0^1\log_{01}(x)\,dx"))
        result = self.solve(r"\int_{0}^{\infty}\frac{\mathrm d x}{1+x^2}")
        self.assertAlmostEqual(result["value"], math.pi/2)

    def test_gaussian_reciprocal_integral_and_invalid_pole(self):
        result = self.solve(r"\int_{-\infty}^{\infty}\frac{3e^{-2x^2}}{x^2+4}\,dx")
        self.assertAlmostEqual(result["value"], 3*math.pi*math.exp(8)*math.erfc(math.sqrt(8))/2, places=12)
        self.assertEqual(result["steps"][0]["title"], "Represent the reciprocal as a Laplace integral")
        renamed = self.solve(r"\int_{-\infty}^{\infty}\frac{e^{-t^2}}{t^2+1}\,dt")
        self.assertIn(r"\,ds", renamed["steps"][0]["math"])
        self.assertNotEqual(self.solve(r"\int_{-\infty}^{\infty}\frac{e^{-x^2}}{x^2-1}\,dx")["status"], "solved")

    def test_tangent_half_angle_with_changed_bounds_and_poles(self):
        result = self.solve(r"\int_0^{\pi/2}\frac{1}{2+\sin(x)}\,dx")
        with mpmath.workdps(30):
            expected = mpmath.quad(lambda x: 1/(2+mpmath.sin(x)), [0, mpmath.pi/2])
        self.assertAlmostEqual(result["value"], float(expected), places=13)
        self.assertEqual(result["steps"][0]["title"], "Use the tangent half-angle substitution")
        reverse = self.solve(r"\int_{\pi/2}^0\frac{1}{2+\sin(x)}\,dx")
        self.assertAlmostEqual(reverse["value"], -float(expected), places=13)
        renamed = self.solve(r"\int_0^{\pi/2}\frac{1}{2+\sin(t)}\,dt")
        self.assertIn(r"u=\tan", renamed["steps"][0]["math"])
        self.assertNotEqual(self.solve(r"\int_0^{\pi}\frac{1}{\cos(x)}\,dx")["status"], "solved")


if __name__ == "__main__":
    unittest.main()

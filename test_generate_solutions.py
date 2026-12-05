import json
import math
import unittest

import mpmath

from generate_solutions import ROOT, SCRIPT_PREFIX, prepare_integral, solve_integral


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

    def test_exact_solver_reads_log_bases_and_fraction_differentials(self):
        result = self.solve(r"I = \int_{0}^{1} \log_2(4)^2\,dx")
        self.assertEqual(result["answer"], r"\[4\]")
        self.assertIsNone(prepare_integral(r"\int_0^1\log_{01}(x)\,dx"))
        result = self.solve(r"\int_{0}^{\infty}\frac{\mathrm d x}{1+x^2}")
        self.assertAlmostEqual(result["value"], math.pi/2)


if __name__ == "__main__":
    unittest.main()

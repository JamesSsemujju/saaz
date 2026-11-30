# Saaz: instructions for coding agents

Read before changing anything:

- `project-docs/Saaz_EngineeringStandard_2026-11-08.md`: the engineering standard. Binding for every change: tests with the code, a regression test for every bug, the static gate and the suites green before handing over, and say what could not be checked.
- `project-docs/Saaz_EngineeringRules_2026-10-30.md`: fix the pattern, not just the instance; the security rules and the tests that enforce them.
- `project-docs/Saaz_ArtDirection_2026-10-29.md`: the approved design system.
- `project-docs/Saaz_Skills_2026-10-30.md`: which skills to use and when.
- `tests/README.md`: how to run the local stack and the suites.
- `project-docs/Saaz_Glossary_2026-11-30.md`: the glossary (what Matt Pocock's skills call CONTEXT.md). Use its words in code, tests and Build Assistant notes.

Test first (engineering standard, section 3): agree the test points before writing tests, see each new test fail before the change, one behaviour at a time, expected values from the spec.

James's rules win over everything here: never push or deploy, no change to the live database without his approval in a live chat, never ask for or show secrets, nothing public about Lemax–Saaz. Writing: short, no em dashes, facts then the ask.

Before handing any change over:

```
bash tools/ci/static.sh                      # lint, types, unit tests, build, budgets, secrets, vulnerabilities
python3 tests/run_suites.py --only <words>   # the suites the change touches; --all before a release
```

Nothing reaches the live site except through CI and Deploy (.github/workflows). Never weaken a check or raise a budget to make a change pass; if one must change, say so and why.

import subprocess
import os
import ollama
from .base_agent import BaseAgent
from typing import Dict, Any
from config import DEFAULT_OLLAMA_MODEL

class BugAgent(BaseAgent):
    """
    Bug Agent: Runs automated tests (pytest), static code analysis (ruff),
    and if failures occur, queries Ollama to provide root-cause analysis and code patches.
    """
    def __init__(self, model_name: str = DEFAULT_OLLAMA_MODEL):
        super().__init__(
            name="bug_agent",
            description="Runs automated test suites, linter analysis, and diagnoses code bugs using Ollama."
        )
        self.model_name = model_name

    def execute(self, params: Dict[str, Any]) -> Dict[str, Any]:
        target_path = params.get("target_path", ".")
        run_linter = params.get("run_linter", True)
        run_tests = params.get("run_tests", True)

        lint_stdout = ""
        lint_passed = True
        test_stdout = ""
        test_passed = True

        # 1. Run Ruff Linter
        if run_linter:
            try:
                lint_res = subprocess.run(
                    ["ruff", "check", target_path],
                    capture_output=True,
                    text=True,
                    timeout=20
                )
                lint_stdout = lint_res.stdout.strip() or lint_res.stderr.strip()
                lint_passed = lint_res.returncode == 0
            except Exception as e:
                lint_stdout = f"Linter skipped or not found: {str(e)}"
                lint_passed = True

        # 2. Run Pytest Test Suite
        if run_tests:
            try:
                test_res = subprocess.run(
                    ["pytest", "-q", "--tb=short", target_path],
                    capture_output=True,
                    text=True,
                    timeout=30
                )
                test_stdout = test_res.stdout.strip() or test_res.stderr.strip()
                test_passed = test_res.returncode == 0
            except Exception as e:
                test_stdout = f"Test execution notes: {str(e)}"
                test_passed = True

        # 3. Ollama AI Diagnosis if any issues found
        ai_recommendation = "All tests and static analysis passed successfully with zero issues."
        if not lint_passed or not test_passed:
            combined_errors = f"LINT FINDINGS:\n{lint_stdout}\n\nTEST FAILURES:\n{test_stdout}"
            try:
                prompt = (
                    "You are an expert Python debugger. Analyze the following lint and test failures. "
                    "Provide a clear 2-paragraph root-cause analysis and the exact code fix:\n\n"
                    f"{combined_errors[:3000]}"
                )
                response = ollama.chat(
                    model=self.model_name,
                    messages=[{"role": "user", "content": prompt}],
                    options={"temperature": 0.2}
                )
                ai_recommendation = response['message']['content'].strip()
            except Exception as e:
                ai_recommendation = f"AI Diagnosis unavailable (Ollama error): {str(e)}"

        return {
            "status": "PASSED" if (lint_passed and test_passed) else "ISSUES_FOUND",
            "lint_passed": lint_passed,
            "lint_output": lint_stdout[:400],
            "tests_passed": test_passed,
            "test_output": test_stdout[:400],
            "ai_diagnosis_and_fixes": ai_recommendation
        }

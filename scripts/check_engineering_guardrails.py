#!/usr/bin/env python3
"""Fail pre-commit and continuous integration when engineering guardrails break.

Checks:
  (a) banned generic, numbered, or ticket-named test files
  (b) one-to-one source-to-test mirroring for unit tests under tests/
  (c) each unit test file imports the production module it mirrors
  (g) TypeScript unit tests must not live inside src/
  (d) banned suppression pragmas, shortcut markers, and silent error swallowing
  (e) banned arbitrary waits and numbered names in user interface specs
  (f) with --base --refactor: no deleted assertions, no skipped tests, and
      cyclomatic complexity, duplication, and function or file length stay
      lower or equal
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CHECKER_REL = Path("scripts/check_engineering_guardrails.py")
WAIVER_PATH = ROOT / "guardrail-waivers.json"
SKIP_DIR_NAMES = {
    ".git",
    ".hg",
    ".svn",
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    ".mypy_cache",
    ".ruff_cache",
    ".pytest_cache",
    "dist",
    "build",
    "coverage",
    "playwright-report",
    "test-results",
}
NON_UNIT_DIR_NAMES = {"integration", "e2e", "end-to-end", "ui"}
UI_DIR_NAMES = {"e2e", "ui", "end-to-end", "cypress", "playwright"}
SCAN_SUFFIXES = {".py", ".pyi", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs"}
UI_SUFFIXES = {".py", ".ts", ".tsx", ".js", ".jsx"}
SOURCE_ROOT_CANDIDATES = ("src", "lib", "app")
CONFIG_TS_NAMES = {
    "vitest.config.ts",
    "playwright.config.ts",
    "eslint.config.js",
}

BANNED_TEST_NAME = re.compile(
    r"^(?:"
    r"test_\d+.*"
    r"|test_misc\..*"
    r"|test_fix\..*"
    r"|test_bug\..*"
    r"|test_story_.*"
    r"|test_issue_.*"
    r"|test_pr_.*"
    r"|test_temp.*"
    r"|test_new.*"
    r"|test_extra.*"
    r"|test_edge_cases_\d+.*"
    r"|\d+\.test\..*"
    r"|test_\d+\.spec\..*"
    r"|\d+\.spec\..*"
    r")$",
    re.IGNORECASE,
)
UI_WAIT_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("wait-for-timeout", re.compile(r"\bwaitForTimeout\s*\(")),
    ("cy-wait-ms", re.compile(r"\bcy\.wait\s*\(\s*\d+")),
    ("time-sleep", re.compile(r"\btime\.sleep\s*\(")),
    ("sleep-call", re.compile(r"(?<![\w.])sleep\s*\(")),
)
ASSERTION_LINE = re.compile(
    r"\b(?:assert|expect\(|#expect|XCTAssert|XCTAssertEqual|t\.Fatal|require\.)\b"
)
SKIP_LINE = re.compile(
    r"(?:pytest\.mark\.(?:skip|xfail)|unittest\.skip|"
    r"\b(?:it|test|describe)\.skip\b|\bxit\s*\(|\bxdescribe\s*\(|\bt\.Skip\s*\()"
)
PRAGMA_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("noqa", re.compile(r"#\s*noqa\b")),
    ("type-ignore", re.compile(r"#\s*type:\s*ignore\b")),
    ("pylint-disable", re.compile(r"#\s*pylint:\s*disable\b")),
    ("eslint-disable", re.compile(r"eslint-disable")),
    ("ts-ignore", re.compile(r"@ts-ignore\b")),
    ("ts-expect-error", re.compile(r"@ts-expect-error\b")),
    ("nolint", re.compile(r"//\s*nolint\b")),
    ("allow-attr", re.compile(r"#\[allow\(")),
)
SHORTCUT_RULE = ("shortcut-marker", re.compile(r"\b(?:TODO|FIXME|HACK|XXX)\b"))
EMPTY_CATCH = re.compile(r"catch\s*(?:\([^)]*\))?\s*\{\s*\}")
TS_IMPORT = re.compile(
    r"""(?:from|import)\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)"""
)
TS_FUNCTION = re.compile(
    r"(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+\w+|"
    r"(?:^|\n)\s*(?:export\s+)?(?:const|let)\s+\w+\s*=\s*(?:async\s*)?\("
)


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def iter_files() -> list[Path]:
    files: list[Path] = []
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIR_NAMES for part in path.parts):
            continue
        files.append(path)
    return files


def load_waivers() -> tuple[list[dict[str, str]], list[str]]:
    findings: list[str] = []
    if not WAIVER_PATH.exists():
        return [], findings
    try:
        payload = json.loads(WAIVER_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [], [f"{rel(WAIVER_PATH)}: invalid waiver file ({exc})"]
    today = date.today()
    valid: list[dict[str, str]] = []
    for index, item in enumerate(payload.get("waivers", []), start=1):
        path = str(item.get("path", "")).strip()
        rule = str(item.get("rule", "")).strip()
        owner = str(item.get("owner", "")).strip()
        expiry_text = str(item.get("expiry", "")).strip()
        label = f"{rel(WAIVER_PATH)} waiver {index}"
        if not path or not rule or not owner or not expiry_text:
            findings.append(f"{label}: needs path, rule, owner, and expiry")
            continue
        try:
            expiry = date.fromisoformat(expiry_text)
        except ValueError:
            findings.append(f"{label}: expiry must be YYYY-MM-DD")
            continue
        if expiry < today:
            findings.append(f"{label}: expired on {expiry_text} ({path} / {rule})")
            continue
        valid.append({"path": path, "rule": rule, "owner": owner, "expiry": expiry_text})
    return valid, findings


def waived(waivers: list[dict[str, str]], path: str, rule: str) -> bool:
    return any(item["path"] == path and item["rule"] == rule for item in waivers)


def is_test_file(path: Path) -> bool:
    name = path.name
    return (
        name.startswith("test_")
        or name.endswith("_test.py")
        or ".test." in name
        or name.endswith("_test.go")
        or name.endswith(".spec.ts")
        or name.endswith(".spec.js")
        or name.endswith(".spec.tsx")
        or name.endswith(".cy.ts")
        or name.endswith(".cy.js")
    )


def is_ui_test_file(path: Path) -> bool:
    if path.suffix not in UI_SUFFIXES:
        return False
    if any(part in UI_DIR_NAMES for part in path.parts):
        return True
    name = path.name
    return name.endswith((".spec.ts", ".spec.js", ".spec.tsx", ".cy.ts", ".cy.js"))


def is_unit_python_test(path: Path) -> bool:
    if path.suffix != ".py" or not path.name.startswith("test_"):
        return False
    return not any(part in NON_UNIT_DIR_NAMES for part in path.parts)


def is_unit_ts_source(path: Path) -> bool:
    if path.suffix not in {".ts", ".tsx"}:
        return False
    if path.name in CONFIG_TS_NAMES:
        return False
    if is_test_file(path) or is_ui_test_file(path):
        return False
    if any(part in NON_UNIT_DIR_NAMES for part in path.parts):
        return False
    return "src" in path.parts


def is_unit_ts_test(path: Path) -> bool:
    if path.suffix not in {".ts", ".tsx"}:
        return False
    if ".test." not in path.name:
        return False
    if "tests" not in path.parts:
        return False
    return not any(part in NON_UNIT_DIR_NAMES for part in path.parts)


def is_src_ts_test_file(path: Path) -> bool:
    if "src" not in path.parts:
        return False
    name = path.name
    return name.endswith((".test.ts", ".spec.ts", ".test.tsx", ".spec.tsx"))


def source_roots() -> list[Path]:
    roots = [ROOT / name for name in SOURCE_ROOT_CANDIDATES if (ROOT / name).is_dir()]
    if not roots:
        roots = [ROOT]
    return roots


def mirrored_python_sources(test_path: Path) -> list[Path]:
    stem = test_path.name[len("test_") : -len(".py")]
    relative_parts = test_path.relative_to(ROOT).parts
    if "tests" in relative_parts:
        tests_index = relative_parts.index("tests")
        inner_dirs = relative_parts[tests_index + 1 : -1]
        inner_parent = Path(*inner_dirs) if inner_dirs else Path()
    else:
        inner_parent = test_path.parent.relative_to(ROOT)
    candidates: list[Path] = []
    sibling = test_path.with_name(f"{stem}.py")
    if sibling != test_path:
        candidates.append(sibling)
        candidates.append(test_path.parent / stem / "__init__.py")
    for root in source_roots():
        candidates.append(root / inner_parent / f"{stem}.py")
        candidates.append(root / inner_parent / stem / "__init__.py")
    return candidates


def mirrored_ts_source(test_path: Path) -> Path:
    name = test_path.name.replace(".test.", ".", 1)
    sibling = test_path.with_name(name)
    if sibling.is_file():
        return sibling
    relative_parts = test_path.relative_to(ROOT).parts
    if "tests" in relative_parts:
        tests_index = relative_parts.index("tests")
        inner = Path(*relative_parts[tests_index + 1 : -1], name)
        for root in source_roots():
            candidate = root / inner
            if candidate.is_file():
                return candidate
    return sibling


def mirrored_ts_test(source_path: Path) -> Path:
    relative = source_path.relative_to(ROOT / "src")
    return (ROOT / "tests" / relative).with_name(
        source_path.stem + ".test" + source_path.suffix
    )


def module_names_for(source: Path) -> set[str]:
    relative = source.relative_to(ROOT)
    parts = list(relative.with_suffix("").parts)
    if parts[-1] == "__init__":
        parts = parts[:-1]
    names = {".".join(parts)}
    if parts and parts[0] in SOURCE_ROOT_CANDIDATES:
        names.add(".".join(parts[1:]))
    return {name for name in names if name}


def imported_names(tree: ast.AST) -> set[str]:
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                names.add(alias.name)
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if module:
                names.add(module)
            for alias in node.names:
                if module and alias.name != "*":
                    names.add(f"{module}.{alias.name}")
                elif not module and alias.name != "*":
                    names.add(alias.name)
    return names


def imports_unit(imported: set[str], expected: set[str]) -> bool:
    for want in expected:
        for got in imported:
            if got == want or got.startswith(want + ".") or want.startswith(got + "."):
                return True
    return False


def ts_imported_modules(text: str) -> set[str]:
    names: set[str] = set()
    for match in TS_IMPORT.finditer(text):
        value = match.group(1) or match.group(2)
        if value:
            names.add(value)
    return names


def ts_imports_mirrored(test_path: Path, source_path: Path, imported: set[str]) -> bool:
    stem = source_path.stem
    expected = {
        f"./{stem}",
        f"./{stem}.js",
        f"./{stem}.ts",
        f"./{stem}.tsx",
        source_path.relative_to(ROOT).as_posix(),
        source_path.relative_to(ROOT).with_suffix("").as_posix(),
    }
    relative = posix_relpath(source_path, test_path.parent)
    expected.add(relative)
    expected.add(str(Path(relative).with_suffix("")))
    expected.add(str(Path(relative).with_suffix(".js")))
    for got in imported:
        cleaned = got[:-3] if got.endswith(".js") else got
        cleaned = cleaned[:-3] if cleaned.endswith(".ts") else cleaned
        if got in expected or cleaned in expected:
            return True
        if cleaned.endswith("/" + stem) or cleaned == stem:
            return True
    return False


def posix_relpath(target: Path, start: Path) -> str:
    target_parts = target.resolve().parts
    start_parts = start.resolve().parts
    index = 0
    while (
        index < len(target_parts)
        and index < len(start_parts)
        and target_parts[index] == start_parts[index]
    ):
        index += 1
    ups = [".."] * (len(start_parts) - index)
    downs = list(target_parts[index:])
    parts = ups + downs
    return "/".join(parts) if parts else "."


def silent_except_lines(tree: ast.AST) -> list[int]:
    lines: list[int] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.ExceptHandler):
            continue
        if len(node.body) != 1 or not isinstance(node.body[0], ast.Pass):
            continue
        if node.type is None:
            lines.append(node.lineno)
            continue
        if isinstance(node.type, ast.Name) and node.type.id in {"Exception", "BaseException"}:
            lines.append(node.lineno)
    return lines


def check_banned_test_names(files: list[Path]) -> list[str]:
    findings: list[str] = []
    for path in files:
        if is_test_file(path) and BANNED_TEST_NAME.match(path.name):
            findings.append(f"{rel(path)}: banned test filename")
        elif is_ui_test_file(path) and BANNED_TEST_NAME.match(path.name):
            findings.append(f"{rel(path)}: banned user interface spec filename")
    return findings


def check_ui_waits(files: list[Path], waivers: list[dict[str, str]]) -> list[str]:
    findings: list[str] = []
    for path in files:
        if not is_ui_test_file(path):
            continue
        relative = rel(path)
        text = path.read_text(encoding="utf-8")
        for line_no, line in enumerate(text.splitlines(), start=1):
            for rule, pattern in UI_WAIT_RULES:
                if pattern.search(line) and not waived(waivers, relative, rule):
                    findings.append(f"{relative}:{line_no}: banned arbitrary wait ({rule})")
    return findings


def git_output(args: list[str]) -> str:
    result = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "git command failed")
    return result.stdout


def python_health(text: str) -> dict[str, int]:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return {"max_complexity": 0, "max_function_lines": 0, "file_lines": len(text.splitlines())}
    max_complexity = 0
    max_function_lines = 0
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        complexity = 1
        for child in ast.walk(node):
            if isinstance(child, (ast.If, ast.For, ast.While, ast.ExceptHandler, ast.With, ast.Assert)):
                complexity += 1
            elif isinstance(child, ast.BoolOp):
                complexity += max(len(child.values) - 1, 0)
            elif isinstance(child, ast.IfExp):
                complexity += 1
            elif isinstance(child, ast.comprehension):
                complexity += 1
        max_complexity = max(max_complexity, complexity)
        end = getattr(node, "end_lineno", node.lineno) or node.lineno
        max_function_lines = max(max_function_lines, end - node.lineno + 1)
    return {
        "max_complexity": max_complexity,
        "max_function_lines": max_function_lines,
        "file_lines": len(text.splitlines()),
    }


def ts_health(text: str) -> dict[str, int]:
    lines = text.splitlines()
    max_function_lines = 0
    starts = [index for index, line in enumerate(lines) if TS_FUNCTION.search("\n" + line)]
    for start in starts:
        depth = 0
        seen_brace = False
        end = start
        for index in range(start, len(lines)):
            depth += lines[index].count("{") - lines[index].count("}")
            if "{" in lines[index]:
                seen_brace = True
            end = index
            if seen_brace and depth <= 0:
                break
        max_function_lines = max(max_function_lines, end - start + 1)
    complexity = 1 + len(re.findall(r"\b(?:if|for|while|catch|case)\b", text))
    return {
        "max_complexity": complexity,
        "max_function_lines": max_function_lines,
        "file_lines": len(lines),
    }


def duplicate_block_count(text: str, window: int = 6) -> int:
    lines = [
        line.strip()
        for line in text.splitlines()
        if line.strip() and not line.strip().startswith("#") and not line.strip().startswith("//")
    ]
    counts: dict[tuple[str, ...], int] = {}
    for index in range(0, max(len(lines) - window + 1, 0)):
        key = tuple(lines[index : index + window])
        counts[key] = counts.get(key, 0) + 1
    return sum(count - 1 for count in counts.values() if count > 1)


def collect_health(base: str | None) -> tuple[dict[str, dict[str, int]], int]:
    health: dict[str, dict[str, int]] = {}
    duplication = 0
    if base is None:
        paths = [path for path in iter_files() if path.suffix in {".py", ".ts", ".tsx"}]
        for path in paths:
            text = path.read_text(encoding="utf-8")
            duplication += duplicate_block_count(text)
            health[rel(path)] = python_health(text) if path.suffix == ".py" else ts_health(text)
        return health, duplication
    names = [
        name
        for name in git_output(["ls-tree", "-r", "--name-only", base]).splitlines()
        if name.endswith((".py", ".ts", ".tsx"))
    ]
    for name in names:
        if any(part in SKIP_DIR_NAMES for part in Path(name).parts):
            continue
        try:
            text = git_output(["show", f"{base}:{name}"])
        except RuntimeError:
            continue
        duplication += duplicate_block_count(text)
        health[name] = python_health(text) if name.endswith(".py") else ts_health(text)
    return health, duplication


def check_refactor_gates(base: str) -> list[str]:
    findings: list[str] = []
    try:
        diff = git_output(["diff", "--unified=0", f"{base}...HEAD"])
    except RuntimeError as exc:
        return [f"refactor gate: cannot diff against {base} ({exc})"]
    current_path = ""
    deleted_assertions: list[tuple[str, str]] = []
    added_assertions: set[str] = set()
    for line in diff.splitlines():
        if line.startswith("+++ b/"):
            current_path = line[6:]
            continue
        if not current_path:
            continue
        path = Path(current_path)
        if line.startswith("-") and not line.startswith("---"):
            deleted = line[1:]
            if is_test_file(path) and ASSERTION_LINE.search(deleted):
                deleted_assertions.append((current_path, deleted.strip()))
        if line.startswith("+") and not line.startswith("+++"):
            added = line[1:]
            if is_test_file(path) and ASSERTION_LINE.search(added):
                added_assertions.add(added.strip())
            if is_test_file(path) and SKIP_LINE.search(added):
                findings.append(f"{current_path}: skipped or weakened test")
    for path_name, assertion in deleted_assertions:
        if assertion not in added_assertions:
            findings.append(f"{path_name}: deleted test assertion")
    try:
        before_health, before_dup = collect_health(base)
    except RuntimeError as exc:
        return findings + [f"refactor gate: cannot list {base} ({exc})"]
    after_health, after_dup = collect_health(None)
    for name, after in after_health.items():
        before = before_health.get(name)
        if before is None:
            continue
        for key, label in (
            ("max_complexity", "cyclomatic complexity"),
            ("max_function_lines", "function length"),
            ("file_lines", "file length"),
        ):
            if after[key] > before[key]:
                findings.append(f"{name}: {label} rose from {before[key]} to {after[key]}")
    before_max = max((item["max_complexity"] for item in before_health.values()), default=0)
    after_max = max((item["max_complexity"] for item in after_health.values()), default=0)
    if after_max > before_max:
        findings.append(
            f"repository cyclomatic complexity rose from {before_max} to {after_max}"
        )
    if after_dup > before_dup:
        findings.append(f"duplication rose from {before_dup} to {after_dup} duplicate blocks")
    return findings


def check_python_unit_mirrors(files: list[Path]) -> list[str]:
    findings: list[str] = []
    for path in files:
        if not is_unit_python_test(path):
            continue
        sources = [candidate for candidate in mirrored_python_sources(path) if candidate.is_file()]
        if not sources:
            findings.append(
                f"{rel(path)}: no mirrored production module "
                f"(expected a source file named after this test)"
            )
            continue
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        except SyntaxError as exc:
            findings.append(f"{rel(path)}: cannot parse test file ({exc})")
            continue
        imported = imported_names(tree)
        expected: set[str] = set()
        for source in sources:
            expected.update(module_names_for(source))
            if source.parent == path.parent:
                expected.add(source.stem if source.name != "__init__.py" else source.parent.name)
        if not imports_unit(imported, expected):
            findings.append(
                f"{rel(path)}: does not import mirrored unit under test "
                f"({', '.join(sorted(expected))})"
            )
    return findings


def check_src_ts_tests_forbidden(files: list[Path]) -> list[str]:
    findings: list[str] = []
    for path in files:
        if is_src_ts_test_file(path):
            findings.append(f"{rel(path)}: TypeScript tests must live under tests/, not src/")
    return findings


def check_ts_unit_mirrors(files: list[Path]) -> list[str]:
    findings: list[str] = []
    for path in files:
        if is_unit_ts_source(path):
            test_path = mirrored_ts_test(path)
            if not test_path.is_file():
                findings.append(
                    f"{rel(path)}: missing mirrored unit test {rel(test_path)}"
                )
        if not is_unit_ts_test(path):
            continue
        source = mirrored_ts_source(path)
        if not source.is_file():
            findings.append(
                f"{rel(path)}: no mirrored production module "
                f"(expected {source.relative_to(ROOT).as_posix()})"
            )
            continue
        imported = ts_imported_modules(path.read_text(encoding="utf-8"))
        if not ts_imports_mirrored(path, source, imported):
            findings.append(
                f"{rel(path)}: does not import mirrored unit under test ({source.name})"
            )
    return findings


def check_source_bans(files: list[Path], waivers: list[dict[str, str]]) -> list[str]:
    findings: list[str] = []
    for path in files:
        if path.suffix not in SCAN_SUFFIXES:
            continue
        relative = rel(path)
        if path.resolve() == (ROOT / CHECKER_REL).resolve():
            continue
        text = path.read_text(encoding="utf-8")
        for line_no, line in enumerate(text.splitlines(), start=1):
            for rule, pattern in PRAGMA_RULES:
                if pattern.search(line) and not waived(waivers, relative, rule):
                    findings.append(f"{relative}:{line_no}: banned suppression ({rule})")
            if SHORTCUT_RULE[1].search(line) and not waived(waivers, relative, SHORTCUT_RULE[0]):
                findings.append(f"{relative}:{line_no}: banned shortcut marker")
            if path.suffix in {".ts", ".tsx", ".js", ".jsx"} and EMPTY_CATCH.search(line):
                if not waived(waivers, relative, "silent-except"):
                    findings.append(f"{relative}:{line_no}: silent empty catch")
        if path.suffix == ".py":
            try:
                tree = ast.parse(text, filename=str(path))
            except SyntaxError as exc:
                findings.append(f"{relative}: cannot parse ({exc})")
                continue
            if not waived(waivers, relative, "silent-except"):
                for line_no in silent_except_lines(tree):
                    findings.append(f"{relative}:{line_no}: silent except/pass")
    return findings


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Engineering guardrail checks")
    parser.add_argument("--base", default="", help="Base commit or branch for refactor gates")
    parser.add_argument(
        "--refactor",
        action="store_true",
        help="Enable deleted-assertion, skipped-test, and code-health non-regression checks",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    files = iter_files()
    waivers, findings = load_waivers()
    findings.extend(check_banned_test_names(files))
    findings.extend(check_src_ts_tests_forbidden(files))
    findings.extend(check_python_unit_mirrors(files))
    findings.extend(check_ts_unit_mirrors(files))
    findings.extend(check_source_bans(files, waivers))
    findings.extend(check_ui_waits(files, waivers))
    if args.refactor:
        if not args.base:
            findings.append("refactor gate: --refactor requires --base")
        else:
            findings.extend(check_refactor_gates(args.base))
    if findings:
        sys.stderr.write("engineering guardrails failed:\n")
        for item in findings:
            sys.stderr.write(f"- {item}\n")
        return 1
    print("engineering guardrails passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

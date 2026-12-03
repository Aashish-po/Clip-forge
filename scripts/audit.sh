#!/usr/bin/env bash
set -uo pipefail

# Run the repository's backend and frontend checks without changing user data.
# Usage: bash scripts/audit.sh [--verbose]

VERBOSE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --verbose|-v)
      VERBOSE=1
      shift
      ;;
    -h|--help)
      echo "Usage: bash scripts/audit.sh [--verbose]"
      exit 0
      ;;
    *)
      printf "[audit][error] Unknown option: %s\n" "$1" >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT" || exit 1

log_info() { printf "[audit] %s\n" "$*"; }
log_err() { printf "[audit][error] %s\n" "$*" >&2; }
log_ok() { printf "[audit][ok] %s\n" "$*"; }

FAILED_CHECKS=()

run_check() {
  local name="$1"
  shift

  log_info "Running $name..."
  if [[ "$VERBOSE" -eq 1 ]]; then
    printf "[audit] Command:"
    printf " %q" "$@"
    printf "\n"
  fi

  if "$@"; then
    log_ok "$name passed"
  else
    local status=$?
    log_err "$name failed (exit code $status)"
    FAILED_CHECKS+=("$name")
  fi
}

PYTHON_BIN=""
for candidate in \
  "$REPO_ROOT/.venv/Scripts/python.exe" \
  "$REPO_ROOT/.venv/bin/python" \
  python3 \
  python
do
  if [[ "$candidate" == */* || "$candidate" == *\\* ]]; then
    [[ -x "$candidate" ]] || continue
  else
    command -v "$candidate" >/dev/null 2>&1 || continue
  fi
  if "$candidate" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' >/dev/null 2>&1; then
    PYTHON_BIN="$candidate"
    break
  fi
done

if [[ -z "$PYTHON_BIN" ]]; then
  log_err "Python 3.10+ is required to run the repository audit."
  exit 1
fi

log_info "Using $("$PYTHON_BIN" --version 2>&1)"

if [[ ! -d "$REPO_ROOT/ui/node_modules" ]]; then
  log_err "Frontend dependencies are missing; install them with 'npm ci' from ui/."
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  log_err "npm is required to run frontend checks."
  exit 1
fi

# Collect existing Python directories dynamically so missing optional folders don't break the run
PY_TARGETS=()
for dir in app src tests alembic; do
  [[ -d "$REPO_ROOT/$dir" ]] && PY_TARGETS+=("$dir")
done

# Backend tests
run_check "Backend test suite" "$PYTHON_BIN" tests/run.py

# Ruff: full lint rules across all Python code + format verification
run_check "Python lint (Ruff)" "$PYTHON_BIN" -m ruff check "${PY_TARGETS[@]}"
run_check "Python formatting (Ruff format)" "$PYTHON_BIN" -m ruff format --check "${PY_TARGETS[@]}"

# Mypy: uses [tool.mypy] settings in pyproject.toml (strict = true, exclude = ["^alembic/"])
MYPY_TARGETS=()
for dir in app src tests; do
  [[ -d "$REPO_ROOT/$dir" ]] && MYPY_TARGETS+=("$dir")
done
run_check "Python type checks (mypy)" "$PYTHON_BIN" -m mypy "${MYPY_TARGETS[@]}"

# Frontend checks (TypeScript typecheck if script exists, lint, production build)
if node -e 'const p=require("./ui/package.json"); process.exit(p.scripts && p.scripts.typecheck ? 0 : 1)' 2>/dev/null; then
  run_check "Frontend typecheck" npm --prefix "$REPO_ROOT/ui" run typecheck
fi
run_check "Frontend lint" npm --prefix "$REPO_ROOT/ui" run lint
run_check "Frontend production build" npm --prefix "$REPO_ROOT/ui" run build

# Shell script syntax check
shopt -s nullglob
SH_FILES=("$REPO_ROOT"/scripts/*.sh)
if [[ "${#SH_FILES[@]}" -gt 0 ]]; then
  run_check "Shell script syntax" "$BASH" -n "${SH_FILES[@]}"
fi

echo
log_info "Repository audit complete."
if [[ "${#FAILED_CHECKS[@]}" -eq 0 ]]; then
  log_ok "All codebase checks passed."
else
  log_err "${#FAILED_CHECKS[@]} check(s) failed:"
  for check in "${FAILED_CHECKS[@]}"; do
    printf "  - %s\n" "$check" >&2
  done
  exit 1
fi
#!/usr/bin/env bash

set -euo pipefail

###############################################################################
# Configuration
###############################################################################

VERBOSE=0
QUIET=0
JOBS=1
AUTO_FIX=0

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$REPO_ROOT"

###############################################################################
# Colors
###############################################################################

if [[ -t 1 ]] && [[ -z "${NO_COLOR:-}" ]]; then
    C_RESET=$'\033[0m'
    C_RED=$'\033[31m'
    C_GREEN=$'\033[32m'
    C_YELLOW=$'\033[33m'
    C_BLUE=$'\033[34m'
    C_BOLD=$'\033[1m'
else
    C_RESET=""
    C_RED=""
    C_GREEN=""
    C_YELLOW=""
    C_BLUE=""
    C_BOLD=""
fi

###############################################################################
# Logging
###############################################################################

log() {
    [[ "$QUIET" -eq 1 ]] && return
    echo "$@"
}

verbose() {
    [[ "$VERBOSE" -eq 1 ]] && echo "$@"
}

ok() {
    [[ "$QUIET" -eq 1 ]] && return
    printf "%s✓%s %s\n" "$C_GREEN" "$C_RESET" "$1"
}

warn() {
    [[ "$QUIET" -eq 1 ]] && return
    printf "%s!%s %s\n" "$C_YELLOW" "$C_RESET" "$1"
}

fail() {
    printf "%s✗%s %s\n" "$C_RED" "$C_RESET" "$1" >&2
}

###############################################################################
# Help
###############################################################################

print_help() {
cat <<'EOF'
ClipGrid Repository Audit Script

Usage:
  bash scripts/audit.sh [OPTIONS]

Options:
  -v, --verbose     Show commands
  -q, --quiet       Minimal output
  -j, --jobs N      Parallel workers
  --fix             Apply Ruff auto-fixes
  -h, --help        Show help

Checks:
  backend
  ruff
  format
  mypy
  typecheck
  lint
  build
  shell

Examples:

  bash scripts/audit.sh

  bash scripts/audit.sh --fix

  bash scripts/audit.sh -j 4

  bash scripts/audit.sh -v
EOF
}

###############################################################################
# Parse args
###############################################################################

while [[ $# -gt 0 ]]
do
    case "$1" in

        -v|--verbose)
            VERBOSE=1
            shift
            ;;

        -q|--quiet)
            QUIET=1
            shift
            ;;

        -j|--jobs)

            shift

            if [[ $# -eq 0 || ! "$1" =~ ^[1-9][0-9]*$ ]]
            then
                echo "--jobs requires positive integer"
                exit 1
            fi

            JOBS="$1"
            shift
            ;;

        --fix)
            AUTO_FIX=1
            shift
            ;;

        -h|--help)
            print_help
            exit 0
            ;;

        *)
            echo "Unknown argument: $1"
            exit 1
            ;;
    esac
done

###############################################################################
# Detect Python
###############################################################################

detect_python() {

    local candidates=(
        "$REPO_ROOT/.venv/Scripts/python.exe"
        "$REPO_ROOT/.venv/bin/python"
        python3
        python
    )

    for py in "${candidates[@]}"
    do

        if [[ "$py" == */* ]]
        then
            [[ -x "$py" ]] || continue
        else
            command -v "$py" >/dev/null 2>&1 || continue
        fi

        if "$py" -c \
            "import sys; exit(0 if sys.version_info >= (3,10) else 1)" \
            >/dev/null 2>&1
        then
            echo "$py"
            return 0
        fi
    done

    return 1
}

PYTHON_BIN="$(detect_python)" || {
    echo "Python 3.10+ required"
    exit 1
}

log "Using $($PYTHON_BIN --version)"

###############################################################################
# Targets
###############################################################################

PY_TARGETS=()

for d in app src tests alembic
do
    [[ -d "$d" ]] && PY_TARGETS+=("$d")
done

MYPY_TARGETS=()

for d in app src tests
do
    [[ -d "$d" ]] && MYPY_TARGETS+=("$d")
done

mapfile -t SHELL_FILES < <(
    find "$REPO_ROOT" -type f -name "*.sh"
)

###############################################################################
# Helpers
###############################################################################

run() {

    local title="$1"
    shift

    echo
    echo "=== $title ==="

    if [[ "$VERBOSE" -eq 1 ]]
    then
        printf 'CMD: '
        printf '%q ' "$@"
        echo
    fi

    "$@"

    ok "$title"
}

###############################################################################
# Backend
###############################################################################

check_backend() {

    if [[ -f tests/run.py ]]
    then
        run "Backend Tests" \
            "$PYTHON_BIN" tests/run.py
    else
        warn "tests/run.py not found"
    fi
}

###############################################################################
# Ruff
###############################################################################

check_ruff() {

    run "Ruff Lint" \
        "$PYTHON_BIN" -m ruff check "${PY_TARGETS[@]}"
}

check_format() {

    run "Ruff Format Check" \
        "$PYTHON_BIN" -m ruff format --check "${PY_TARGETS[@]}"
}

check_fix() {

    run "Ruff Auto Fix" \
        "$PYTHON_BIN" -m ruff check \
        --fix \
        "${PY_TARGETS[@]}"

    run "Ruff Format" \
        "$PYTHON_BIN" -m ruff format \
        "${PY_TARGETS[@]}"
}

###############################################################################
# Mypy
###############################################################################

check_mypy() {

    if [[ ${#MYPY_TARGETS[@]} -eq 0 ]]
    then
        warn "No mypy targets found"
        return
    fi

    run "Mypy" \
        "$PYTHON_BIN" -m mypy \
        "${MYPY_TARGETS[@]}"
}

###############################################################################
# Frontend
###############################################################################

check_typecheck() {

    [[ -d ui ]] || return 0

    run "Frontend Typecheck" \
        npm --prefix ui run typecheck
}

check_lint() {

    [[ -d ui ]] || return 0

    run "Frontend Lint" \
        npm --prefix ui run lint
}

check_build() {

    [[ -d ui ]] || return 0

    run "Frontend Build" \
        npm --prefix ui run build
}

###############################################################################
# Shell
###############################################################################

check_shell() {

    if [[ ${#SHELL_FILES[@]} -eq 0 ]]
    then
        warn "No shell files found"
        return
    fi

    run "Shell Syntax" \
        bash -n "${SHELL_FILES[@]}"
}

###############################################################################
# Execute
###############################################################################

START_TIME=$(date +%s)

if [[ "$AUTO_FIX" -eq 1 ]]
then
    check_fix
fi

check_backend
check_ruff
check_format
check_mypy
check_typecheck
check_lint
check_build
check_shell

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))

###############################################################################
# Summary
###############################################################################

echo
echo "================================================="
echo "Audit completed successfully"
echo "Duration: ${DURATION}s"
echo "================================================="
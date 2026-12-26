#!/bin/sh
set -eu

# An explicit project is one ordinary Playwright invocation (including its reporters).
for arg do
  case "$arg" in
    --project|--project=*|--list|--help) exec playwright test "$@" ;;
  esac
done

if [ -n "${E2E_BASE_URL:-}" ]; then
  echo 'Unset E2E_BASE_URL to run isolated browser tests.' >&2
  exit 1
fi

# Each invocation starts a clean household. Do not combine the extended login budget
# with the main suites or replace a caller's own grep expression.
extended='zz-advanced\.spec|zzz-evidence\.spec|zzzz-activity\.spec'
for engine in chromium webkit; do
  if [ "$#" -eq 0 ]; then
    playwright test --project="$engine" --grep-invert "$extended"
  else
    playwright test --project="$engine" "$@"
  fi
done
if [ "$#" -eq 0 ]; then
  exec playwright test --grep "$extended"
fi

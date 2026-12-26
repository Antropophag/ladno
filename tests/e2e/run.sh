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

# The two established CI suites each publish one JUnit report. Only the household
# requires a second server; keep every other browser check in its original suite.
extended='zz-advanced\.spec|zzz-evidence\.spec|zzzz-activity\.spec'
if [ "$#" -eq 0 ]; then
  E2E_SHARED_SERVER=1 playwright test --grep-invert "$extended"
  playwright test --project=webkit tests/e2e/scenarios.spec.ts
  exec playwright test --grep "$extended"
fi
previous=''
for arg do
  case "$previous:$arg" in
    "--grep-invert:$extended") export E2E_SHARED_SERVER=1; exec playwright test "$@" ;;
    "--grep:$extended") exec playwright test "$@" ;;
  esac
  previous=$arg
done

# Preserve arbitrary caller filters and isolate household setup for either browser.
playwright test --project=chromium "$@"
exec playwright test --project=webkit "$@"

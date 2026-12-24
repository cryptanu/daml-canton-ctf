#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
./damlw build
printf '\nThe contract package builds.\n'

# The solution tests are not in this repository. With the private repository
# checked out at private/, run them against the package just built.
if [ -d private/daml ]; then
  (cd private/daml && ../../damlw test)
  printf '\nAll Daml scripts passed.\n'
else
  printf 'No private/ checkout: the solution tests were not run.\n'
fi

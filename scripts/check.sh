#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
./damlw test
printf '\nAll Daml scripts passed.\n'

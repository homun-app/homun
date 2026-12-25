#!/bin/bash
set -eu

[[ "$PWD" == "${HOMUN_BUILD_ROOT:?}/work" ]] || {
  echo "run.sh: PWD must equal \$HOMUN_BUILD_ROOT/work (got: $PWD)" >&2
  exit 1
}

CASE="$HOMUN_BUILD_ROOT/dual-case"
mkdir "$CASE" || {
  echo "run.sh: CASE already exists: $CASE" >&2
  exit 1
}
export CASE

file="src/daemon/__tests__/dual-objective.test.ts"
if [[ -e "$file" || -L "$file" ]]; then
  echo "run.sh: refusing to overwrite existing file or link: $file" >&2
  exit 1
fi

trap 'rm -f "$file"' EXIT
cp scripts/dual-objective/phase.ts "$file"

for PHASE in 1 2 3; do
  PHASE="$PHASE" node_modules/.bin/vitest run "$file" --disableConsoleIntercept --maxWorkers=1
done

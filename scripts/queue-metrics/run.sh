set -eu
test "$PWD" = "${HOMUN_BUILD_ROOT:?}/work"
mkdir "$HOMUN_BUILD_ROOT/queue-case"
f=scripts/__tests__/queue-metrics.test.ts
test ! -e "$f"
cp scripts/queue-metrics/phase.ts "$f"
trap 'rm -f "$f"' EXIT
for PHASE in 1 2 3 4 5 6; do
  export PHASE
  node_modules/.bin/vitest run "$f" > "$TMPDIR/phase.log" 2>&1 || { tail -50 "$TMPDIR/phase.log" >&2; exit 1; }
done
python3 -B scripts/queue-metrics/check.py

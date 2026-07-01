#!/usr/bin/env bash
# Caspiy-MES — UNIFIED runtime regression. Single entry point, one honest count.
#
# Runs every suite in verify/ against the LIVE stack (:3000 + docker caspiy-pg)
# and aggregates their PASS/FAIL into ONE total + ONE verdict — so "GO" means the
# WHOLE system passed, not one slice. The individual suites stay runnable on their
# own for focused debugging (bash verify/slice2-bom-machine.sh).
#
#   Suites:
#     slice1-runtime.sh           M1 Orders · M2 Tasks · M4 QC-gate · M8 Dashboard
#     slice2-bom-machine.sh       BOM auto-reserve · idempotency · runningHours · BOM API
#     slice3-passport-shipment.sh M3 Passports (traceability) · M7 Shipments (RK waybill)
#
# Usage:  bash verify/all.sh
# Env:    BASE (default http://localhost:3000)
# Exit:   0 = GO (all suites clean) · 1 = NO-GO (≥1 failure) · 2 = preflight failed
set -uo pipefail
cd "$(dirname "$0")/.."

BASE="${BASE:-http://localhost:3000}"
sql(){ docker exec caspiy-pg psql -U caspiy -d caspiy_mes -tA -c "$1"; }
bold(){ printf '\033[1m%s\033[0m\n' "$1"; }

# ---- ordered list of suites (add new ones here — they auto-aggregate) ----
SUITES=(slice1-runtime.sh slice2-bom-machine.sh slice3-passport-shipment.sh)

############################################################
# PREFLIGHT — fail fast with a clear reason, never a confusing mid-suite error.
############################################################
echo "== preflight =="

# 1) Live server reachable?
CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/auth/me" 2>/dev/null || echo 000)
if [ "$CODE" != "401" ] && [ "$CODE" != "200" ]; then
  echo "PREFLIGHT FAIL: server not reachable at $BASE (got $CODE). Start it: npm run start"
  exit 2
fi
echo "ok: server up at $BASE ($CODE)"

# 2) Docker PG reachable + seeded?
if ! sql "SELECT 1" >/dev/null 2>&1; then
  echo "PREFLIGHT FAIL: cannot reach postgres in docker 'caspiy-pg'."
  exit 2
fi
echo "ok: postgres reachable (caspiy-pg)"

# 3) Seed-drift guard. The suites pin seeded cuids (PROD_FULL, OPERATOR_ID, …) for
#    speed. A fresh `db:seed` mints NEW cuids → those pins go stale and every suite
#    fails for the WRONG reason. Catch it here with one representative sentinel.
EXPECT_VOR="cmqs0nqq5000dmcnx6iaq80eg"   # keep in sync with slice*.sh PROD_FULL
GOT_VOR=$(sql "SELECT id FROM \"ProductCatalog\" WHERE code='VOR-NKT';")
if [ -z "$GOT_VOR" ]; then
  echo "PREFLIGHT FAIL: no seed data (VOR-NKT missing). Run: npm run db:seed"
  exit 2
fi
if [ "$GOT_VOR" != "$EXPECT_VOR" ]; then
  echo "PREFLIGHT FAIL: SEED DRIFT — VOR-NKT id is '$GOT_VOR', suites pin '$EXPECT_VOR'."
  echo "  The DB was reseeded with fresh cuids. Either restore the original seed"
  echo "  snapshot, or update the pinned ids (PROD_FULL/PROD_FLN/CP/*_ID) in"
  echo "  verify/slice1-runtime.sh + slice2-bom-machine.sh + EXPECT_VOR here."
  exit 2
fi
echo "ok: seed ids in sync (VOR-NKT)"

# 4) BOM seed present (slice2 needs it).
BOMN=$(sql "SELECT count(*) FROM \"BomLine\";")
if [ "${BOMN:-0}" -lt 1 ]; then
  echo "PREFLIGHT FAIL: no BOM rows. Run: npm run db:seed"
  exit 2
fi
echo "ok: BOM seeded ($BOMN lines)"

############################################################
# RUN + AGGREGATE
############################################################
TP=0; TF=0; FAILED_SUITES=()
for s in "${SUITES[@]}"; do
  echo
  bold "######################## $s ########################"
  out=$(bash "verify/$s"); rc=$?
  echo "$out"
  line=$(grep -oE 'TOTAL: PASS=[0-9]+ FAIL=[0-9]+' <<<"$out" | tail -1)
  p=$(grep -oE 'PASS=[0-9]+' <<<"$line" | grep -oE '[0-9]+'); p=${p:-0}
  f=$(grep -oE 'FAIL=[0-9]+' <<<"$line" | grep -oE '[0-9]+'); f=${f:-0}
  # A suite that crashed without printing a TOTAL still counts as a failure.
  if [ -z "$line" ] && [ "$rc" -ne 0 ]; then f=$((f + 1)); fi
  TP=$((TP + p)); TF=$((TF + f))
  [ "$f" -eq 0 ] && [ "$rc" -eq 0 ] || FAILED_SUITES+=("$s")
done

############################################################
echo
echo "=================================================="
bold "CASPIY-MES FULL REGRESSION — ${#SUITES[@]} suites"
echo "TOTAL: PASS=$TP FAIL=$TF"
if [ "$TF" -eq 0 ] && [ "${#FAILED_SUITES[@]}" -eq 0 ]; then
  bold "VERDICT: GO"
  exit 0
else
  echo "failed suites: ${FAILED_SUITES[*]:-none}"
  bold "VERDICT: NO-GO"
  exit 1
fi

#!/usr/bin/env bash
# Caspiy-MES — Slice #2 runtime regression for the NEW work in this session:
#   B1  BOM auto-reservation when an order enters IN_WORK (derived от BOM × qty)
#   B2  auto-reserve idempotency (re-entering IN_WORK never double-reserves)
#   B3  machine runningHours accrual on task finish (minutes → hours)
#   B4  BOM API CRUD + RBAC (TECHNOLOGIST/ADMIN write, validation, any-auth read)
#
# Drives the real HTTP path on :3000 + asserts state in PostgreSQL (docker caspiy-pg).
# Re-runnable (fresh orders/batches each run). Exit non-zero on first violation.
#
# Usage:  bash verify/slice2-bom-machine.sh
set -uo pipefail

BASE="${BASE:-http://localhost:3000}"
PASS=0; FAIL=0
green(){ printf '\033[32mPASS\033[0m %s\n' "$1"; PASS=$((PASS+1)); }
red(){ printf '\033[31mFAIL\033[0m %s\n' "$1"; FAIL=$((FAIL+1)); }
sql(){ docker exec caspiy-pg psql -U caspiy -d caspiy_mes -tA -c "$1"; }

# ---- seeded ids (stable from seed) ----
PROD_FULL="cmqs0nqq5000dmcnx6iaq80eg"   # VOR-NKT  — BOM: ST-09G2S 12, ELEC-UONI 0.4, PAINT-EP 0.3 /unit
PROD_FLN="cmqs0nqqk000fmcnxafuqswev"    # FLN-100  — BOM: ST-40X 3.5 /unit; route BLANKING+MACHINING
CP="cmqs0nqst000pmcnxl8782pcf"          # ТОО Тенгизшевройл
MGR_ID="cmqs0nqlr0001mcnxj114dgia"
OPERATOR_ID="cmqs0nqm40003mcnxn72bukx0"

login(){ curl -s -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"procasting123\"}" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p'; }
req(){ local tok="$1" method="$2" path="$3" body="${4:-}"
  if [ -n "$body" ]; then
    curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "Authorization: Bearer $tok" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "Authorization: Bearer $tok"
  fi; }
code(){ tail -n1 <<<"$1"; }
bodyof(){ sed '$d' <<<"$1"; }
jget(){ grep -o "\"$2\":\"[^\"]*\"" <<<"$1" | head -n1 | sed "s/\"$2\":\"\([^\"]*\)\"/\1/"; }
# numeric approx-equal within tolerance: aeq A B TOL
aeq(){ awk -v a="$1" -v b="$2" -v t="$3" 'BEGIN{d=a-b; if(d<0)d=-d; exit !(d<=t)}'; }

echo "== auth =="
MGR=$(login manager@caspiy.kz); TECH=$(login tech@caspiy.kz); DIR=$(login director@caspiy.kz)
OP=$(login operator@caspiy.kz); WH=$(login warehouse@caspiy.kz)
[ -n "$MGR" ] && [ -n "$WH" ] && [ -n "$TECH" ] && green "logins issue tokens" || { red "login failed"; exit 1; }

ST_STEEL=$(sql "SELECT id FROM \"StockItem\" WHERE code='ST-09G2S';")
ST_40X=$(sql "SELECT id FROM \"StockItem\" WHERE code='ST-40X';")
[ -n "$ST_STEEL" ] && green "BOM stock items seeded (ST-09G2S=$ST_STEEL)" || { red "stock items not seeded — run db:seed"; exit 1; }

############################################################
echo; echo "== [B1] BOM AUTO-RESERVE on IN_WORK =="
# Receive plenty of steel so the steel line fully reserves (electrodes/paint have
# no batch → expected partial shortfall, which must NOT block the transition).
RB="B-S2-$RANDOM"
R=$(req "$WH" POST /api/stock/receipt \
  '{"stockItemId":"'"$ST_STEEL"'","batchNo":"'"$RB"'","qtyReceived":1000,"receivedAt":"2026-06-01"}')
RC=$(code "$R"); { [ "$RC" = "201" ] || [ "$RC" = "200" ]; } && green "receipt 1000 kg steel ($RC)" || red "receipt code=$RC body=$(bodyof "$R")"

# Order: VOR-NKT qty=2 → BOM steel required = 2 × 12 = 24
OID=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":2,"unitPrice":100000}]}')")" id)
[ -n "$OID" ] && green "order VOR-NKT×2 created: $OID" || red "order create returned no id"

RESV_BEFORE=$(sql "SELECT COUNT(*) FROM \"StockReservation\" WHERE \"orderId\"='$OID' AND \"releasedAt\" IS NULL;")
# NEW → IN_WORK fires the auto-reserve hook in the SAME tx
R=$(req "$MGR" POST "/api/orders/$OID/transition" '{"to":"IN_WORK"}')
[ "$(code "$R")" = "200" ] && green "NEW→IN_WORK (200)" || red "transition code=$(code "$R") body=$(bodyof "$R")"

STEEL_RESV=$(sql "SELECT COALESCE(SUM(r.qty),0) FROM \"StockReservation\" r JOIN \"StockBatch\" b ON b.id=r.\"batchId\" WHERE r.\"orderId\"='$OID' AND b.\"stockItemId\"='$ST_STEEL' AND r.\"releasedAt\" IS NULL;")
aeq "$STEEL_RESV" "24" "0.001" \
  && green "auto-reserved steel = 24 kg (2 units × 12 BOM norm)" \
  || red "steel reserved=$STEEL_RESV (expected 24 from BOM × qty)"

MOVE_N=$(sql "SELECT count(*) FROM \"StockMove\" WHERE \"orderId\"='$OID' AND kind='RESERVE';")
[ "$MOVE_N" -ge 1 ] && green "RESERVE ledger move written ($MOVE_N)" || red "no RESERVE move for order"

# Insufficient items (electrodes/paint, no batch) must surface as shortfall, NOT block.
ORD_ST=$(sql "SELECT status FROM \"Order\" WHERE id='$OID';")
[ "$ORD_ST" = "IN_WORK" ] && green "transition NOT blocked by shortfall (order=IN_WORK)" || red "order status=$ORD_ST (expected IN_WORK despite shortfall)"

############################################################
echo; echo "== [B2] AUTO-RESERVE IDEMPOTENCY (no double-reserve) =="
CNT1=$(sql "SELECT count(*) FROM \"StockReservation\" WHERE \"orderId\"='$OID' AND \"releasedAt\" IS NULL;")
# Round-trip IN_WORK → ON_HOLD → IN_WORK (FSM allows it) → hook fires again.
req "$MGR" POST "/api/orders/$OID/transition" '{"to":"ON_HOLD"}' >/dev/null
R=$(req "$MGR" POST "/api/orders/$OID/transition" '{"to":"IN_WORK"}')
CNT2=$(sql "SELECT count(*) FROM \"StockReservation\" WHERE \"orderId\"='$OID' AND \"releasedAt\" IS NULL;")
{ [ "$(code "$R")" = "200" ] && [ "$CNT1" = "$CNT2" ]; } \
  && green "re-enter IN_WORK reserved nothing new (active reservations $CNT1 = $CNT2)" \
  || red "double-reserve: active reservations $CNT1 → $CNT2 (idempotency guard failed), code=$(code "$R")"

############################################################
echo; echo "== [B3] MACHINE runningHours ACCRUAL on finish =="
MID=$(sql "SELECT id FROM \"Machine\" ORDER BY \"createdAt\" LIMIT 1;")
[ -n "$MID" ] && green "machine present ($MID)" || { red "no machine seeded"; }
RH_BEFORE=$(sql "SELECT \"runningHours\" FROM \"Machine\" WHERE id='$MID';")

OID3=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FLN"'","qty":1,"unitPrice":50000}]}')")" id)
req "$TECH" POST "/api/orders/$OID3/tasks" '{}' >/dev/null
T1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID3' ORDER BY t.seq LIMIT 1;")
# Assign BOTH operator and the machine, then start.
req "$TECH" PATCH "/api/tasks/$T1/assign" '{"assigneeId":"'"$OPERATOR_ID"'","machineId":"'"$MID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T1/start" '{}' >/dev/null
# Backdate startedAt by 90 min so elapsedMinutes(=Math.round(ms/60000)) = 90 → +1.5h.
sql "UPDATE \"ProductionTask\" SET \"startedAt\" = now() - interval '90 minutes' WHERE id='$T1';" >/dev/null
R=$(req "$OP" POST "/api/tasks/$T1/finish" '{}')
TST=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T1';")
AM=$(sql "SELECT \"actualMinutes\" FROM \"ProductionTask\" WHERE id='$T1';")
RH_AFTER=$(sql "SELECT \"runningHours\" FROM \"Machine\" WHERE id='$MID';")
MST=$(sql "SELECT status FROM \"Machine\" WHERE id='$MID';")

[ "$TST" = "DONE" ] && green "BLANKING task finished → DONE" || red "task status=$TST (expected DONE)"
aeq "$AM" "90" "1" && green "actualMinutes ≈ 90 (from backdated startedAt)" || red "actualMinutes=$AM (expected ~90)"
DELTA=$(awk -v a="$RH_AFTER" -v b="$RH_BEFORE" 'BEGIN{printf "%.4f", a-b}')
aeq "$DELTA" "1.5" "0.02" \
  && green "runningHours accrued +1.5h (90 min): $RH_BEFORE → $RH_AFTER" \
  || red "runningHours delta=$DELTA (expected +1.5), before=$RH_BEFORE after=$RH_AFTER"
[ "$MST" = "IDLE" ] && green "machine freed → IDLE on finish" || red "machine status=$MST (expected IDLE)"

############################################################
echo; echo "== [B4] BOM API — CRUD + RBAC + validation =="
# Read: any authenticated role sees the seeded VOR-NKT BOM (3 lines).
R=$(req "$DIR" GET "/api/products/$PROD_FULL/bom")
BOM_TOTAL=$(grep -o '"total":[0-9]*' <<<"$(bodyof "$R")" | head -1 | grep -o '[0-9]*')
{ [ "$(code "$R")" = "200" ] && [ "${BOM_TOTAL:-0}" -ge 3 ]; } \
  && green "GET BOM (director, read) → 200 with $BOM_TOTAL lines" \
  || red "GET BOM code=$(code "$R") total=$BOM_TOTAL (expected ≥3)"

# RBAC: manager (not TECHNOLOGIST/ADMIN) cannot write BOM → 403.
R=$(req "$MGR" POST "/api/products/$PROD_FLN/bom" '{"stockItemId":"'"$ST_STEEL"'","qtyPerUnit":5}')
{ [ "$(code "$R")" = "403" ] && grep -q FORBIDDEN <<<"$(bodyof "$R")"; } \
  && green "manager POST BOM → 403 FORBIDDEN (write gated)" \
  || red "manager POST BOM code=$(code "$R") body=$(bodyof "$R") (expected 403)"

# Validation: zero/negative norm rejected → 400.
R=$(req "$TECH" POST "/api/products/$PROD_FLN/bom" '{"stockItemId":"'"$ST_STEEL"'","qtyPerUnit":0}')
[ "$(code "$R")" = "400" ] && green "qtyPerUnit=0 → 400 (validation)" || red "zero norm code=$(code "$R") (expected 400)"

# Tech upsert a real line → 201, then GET sees it, then DELETE → 200.
R=$(req "$TECH" POST "/api/products/$PROD_FLN/bom" '{"stockItemId":"'"$ST_STEEL"'","qtyPerUnit":7.5}')
LINE_ID=$(jget "$(bodyof "$R")" id)
{ [ "$(code "$R")" = "201" ] && [ -n "$LINE_ID" ]; } && green "tech POST BOM line → 201 id=$LINE_ID" || red "tech POST code=$(code "$R") body=$(bodyof "$R")"
PERSIST=$(sql "SELECT \"qtyPerUnit\" FROM \"BomLine\" WHERE id='$LINE_ID';")
aeq "$PERSIST" "7.5" "0.001" && green "BOM line persisted (qtyPerUnit=7.5)" || red "persisted qtyPerUnit=$PERSIST (expected 7.5)"
# Upsert again (same product+item) updates, не дублирует.
req "$TECH" POST "/api/products/$PROD_FLN/bom" '{"stockItemId":"'"$ST_STEEL"'","qtyPerUnit":9}' >/dev/null
DUP=$(sql "SELECT count(*) FROM \"BomLine\" WHERE \"productId\"='$PROD_FLN' AND \"stockItemId\"='$ST_STEEL';")
UPD=$(sql "SELECT \"qtyPerUnit\" FROM \"BomLine\" WHERE \"productId\"='$PROD_FLN' AND \"stockItemId\"='$ST_STEEL';")
{ [ "$DUP" = "1" ] && { aeq "$UPD" "9" "0.001"; }; } && green "re-POST upserts (1 row, qty=9), no duplicate" || red "upsert: rows=$DUP qty=$UPD (expected 1 row, qty 9)"
# DELETE
R=$(req "$TECH" DELETE "/api/products/$PROD_FLN/bom/$LINE_ID")
GONE=$(sql "SELECT count(*) FROM \"BomLine\" WHERE id='$LINE_ID';")
{ [ "$(code "$R")" = "200" ] && [ "$GONE" = "0" ]; } && green "DELETE BOM line → 200, row gone" || red "delete code=$(code "$R") remaining=$GONE"

############################################################
echo; echo "== [B5] ORDER MATERIAL READINESS (BOM shortfall visibility) =="
# Reuse the VOR-NKT×2 order from [B1]: steel fully reserved (24/24 → shortfall 0),
# electrodes (0.8) + paint (0.6) have NO stock → shortfall > 0. The endpoint must
# surface that deficit (the gap auto-reserve previously only wrote to the audit log).
R=$(req "$DIR" GET "/api/orders/$OID/material")
MBODY=$(bodyof "$R")
MAT_TOTAL=$(grep -o '"total":[0-9]*' <<<"$MBODY" | head -1 | grep -o '[0-9]*')
{ [ "$(code "$R")" = "200" ] && [ "${MAT_TOTAL:-0}" = "3" ]; } \
  && green "material readiness → 200 with 3 BOM lines" \
  || red "material total=$MAT_TOTAL (expected 3) code=$(code "$R")"
DEFICIT_N=$(grep -o '"shortfall":[0-9.]*' <<<"$MBODY" | sed 's/.*://' | awk '$1>0{c++} END{print c+0}')
[ "$DEFICIT_N" = "2" ] && green "2 deficit positions surfaced (electrodes + paint)" || red "deficit positions=$DEFICIT_N (expected 2)"
# steel line must show shortfall 0 (fully reserved) — readiness reflects reservations
STEEL_SF=$(grep -o "\"code\":\"ST-09G2S\"[^}]*\"shortfall\":[0-9.]*" <<<"$MBODY" | grep -o '"shortfall":[0-9.]*' | sed 's/.*://')
awk -v v="${STEEL_SF:-99}" 'BEGIN{exit !(v==0)}' && green "steel shortfall = 0 (24/24 reserved)" || red "steel shortfall=$STEEL_SF (expected 0)"

############################################################
echo
echo "=================================================="
echo "TOTAL: PASS=$PASS FAIL=$FAIL"
if [ "$FAIL" -eq 0 ]; then echo "VERDICT: GO"; exit 0; else echo "VERDICT: NO-GO"; exit 1; fi

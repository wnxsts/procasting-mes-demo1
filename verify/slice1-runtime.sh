#!/usr/bin/env bash
# Caspiy-MES — Slice #1 runtime regression/smoke against a LIVE stack.
# Drives the real HTTP path on :3000 + asserts state in PostgreSQL (docker caspiy-pg).
# Exit non-zero on the first contract violation. Re-runnable (creates fresh orders).
#
# Usage:  bash verify/slice1-runtime.sh
# Env:    BASE (default http://localhost:3000), PGC (psql exec prefix)
set -uo pipefail

BASE="${BASE:-http://localhost:3000}"
PGEXEC="docker exec caspiy-pg psql -U caspiy -d caspiy_mes -tA -c"
PASS=0; FAIL=0
green(){ printf '\033[32mPASS\033[0m %s\n' "$1"; PASS=$((PASS+1)); }
red(){ printf '\033[31mFAIL\033[0m %s\n' "$1"; FAIL=$((FAIL+1)); }
sql(){ docker exec caspiy-pg psql -U caspiy -d caspiy_mes -tA -c "$1"; }

# ---- seeded ids (stable from seed) ----
PROD_FULL="cmqs0nqq5000dmcnx6iaq80eg"   # VOR-NKT — full BLANKING/MACHINING/WELDING/PAINTING route
PROD_FLN="cmqs0nqqk000fmcnxafuqswev"    # FLN-100 — BLANKING+MACHINING
CP="cmqs0nqst000pmcnxl8782pcf"          # ТОО Тенгизшевройл
MGR_ID="cmqs0nqlr0001mcnxj114dgia"
CKPT_MACHINING="cmqs0nqp1000bmcnxgvhfym6k"
CKPT_WELDING="cmqs0nqpx000cmcnxcu6a62o7"
OPERATOR_ID="cmqs0nqm40003mcnxn72bukx0"

login(){ curl -s -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"procasting123\"}" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p'; }
# auth'd curl that prints "<httpcode>\n<body>"
req(){ local tok="$1" method="$2" path="$3" body="${4:-}"
  if [ -n "$body" ]; then
    curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "Authorization: Bearer $tok" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "Authorization: Bearer $tok"
  fi; }
code(){ tail -n1 <<<"$1"; }
bodyof(){ sed '$d' <<<"$1"; }
# First value of a top-level string field. grep -o avoids greedy .* grabbing the LAST id.
jget(){ grep -o "\"$2\":\"[^\"]*\"" <<<"$1" | head -n1 | sed "s/\"$2\":\"\([^\"]*\)\"/\1/"; }

echo "== auth =="
DIR=$(login director@caspiy.kz); MGR=$(login manager@caspiy.kz); TECH=$(login tech@caspiy.kz)
OP=$(login operator@caspiy.kz); QC=$(login qc@caspiy.kz); WH=$(login warehouse@caspiy.kz)
[ -n "$DIR" ] && [ -n "$QC" ] && green "logins issue tokens" || { red "login failed"; exit 1; }

############################################################
# Helper: build an order (2 items by default) and generate route, return order id
make_order(){ # $1 token(manager) ; echoes orderId
  local items='[{"productId":"'"$PROD_FULL"'","qty":2,"unitPrice":100000},{"productId":"'"$PROD_FLN"'","qty":1,"unitPrice":50000}]'
  local r; r=$(req "$1" POST /api/orders \
    '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":'"$items"'}')
  jget "$(bodyof "$r")" id; }

############################################################
echo; echo "== [1] HAPPY PATH =="
OID=$(make_order "$MGR")
[ -n "$OID" ] && green "order created: $OID" || red "order create returned no id"
# generate route (tech)
R=$(req "$TECH" POST "/api/orders/$OID/tasks" '{}'); [ "$(code "$R")" = "200" ] && green "route generated (200)" || red "route gen code=$(code "$R")"
# first task of full-route item that requiresQc=MACHINING
T_MACH=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID' AND t.\"requiresQc\"=true ORDER BY t.seq LIMIT 1;")
# first task overall (BLANKING seq1, RESERVED)
T1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID' AND i.\"productId\"='$PROD_FULL' ORDER BY t.seq LIMIT 1;")
echo "  seq1 task=$T1  first-QC task=$T_MACH"
# assign operator to seq1 task
R=$(req "$TECH" PATCH "/api/tasks/$T1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}'); [ "$(code "$R")" = "200" ] && green "assign (200)" || red "assign code=$(code "$R")"
# start & finish seq1 (BLANKING, no QC -> DONE) as operator
R=$(req "$OP" POST "/api/tasks/$T1/start" '{}'); [ "$(code "$R")" = "200" ] && green "start seq1 (200)" || red "start code=$(code "$R") body=$(bodyof "$R")"
R=$(req "$OP" POST "/api/tasks/$T1/finish" '{}'); ST1=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T1';")
[ "$ST1" = "DONE" ] && green "seq1 BLANKING -> DONE (no QC)" || red "seq1 status=$ST1 (expected DONE)"
# now seq2 MACHINING should be RESERVED; assign+start+finish -> requiresQc -> QC_HOLD
R=$(req "$TECH" PATCH "/api/tasks/$T_MACH/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}')
R=$(req "$OP" POST "/api/tasks/$T_MACH/start" '{}')
R=$(req "$OP" POST "/api/tasks/$T_MACH/finish" '{}')
STM=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T_MACH';")
[ "$STM" = "QC_HOLD" ] && green "MACHINING (requiresQc) -> QC_HOLD" || red "MACHINING status=$STM (expected QC_HOLD)"
# QC opens inspection
R=$(req "$QC" POST "/api/tasks/$T_MACH/inspection" '{"checkpointId":"'"$CKPT_MACHINING"'"}')
INS=$(jget "$(bodyof "$R")" id)
[ "$(code "$R")" = "201" ] && [ -n "$INS" ] && green "QC inspection opened (201) id=$INS" || red "open inspection code=$(code "$R")"
# close PASS with photo
R=$(req "$QC" PATCH "/api/inspections/$INS" '{"result":"PASS","photoUrls":["data:image/png;base64,iVBORw0KGgo="]}')
STM2=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T_MACH';")
# MACHINING is not last op -> stays QC_PASSED; next (WELDING) becomes RESERVED
[ "$(code "$R")" = "200" ] && green "close PASS (200)" || red "close PASS code=$(code "$R") body=$(bodyof "$R")"
[ "$STM2" = "QC_PASSED" ] && green "MACHINING after PASS -> QC_PASSED (mid-route)" || red "MACHINING post-PASS status=$STM2 (expected QC_PASSED)"

############################################################
echo; echo "== [2] CENTRAL QC GATE (negative then positive) =="
# Fresh single-item order, full route, drive item to all-DONE EXCEPT leave QC steps unconfirmed
OID2=$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')
OID2=$(jget "$(bodyof "$OID2")" id)
req "$TECH" POST "/api/orders/$OID2/tasks" '{}' >/dev/null
# manually push order NEW->IN_WORK->PRODUCTION->QC so READY is structurally allowed
req "$MGR" POST "/api/orders/$OID2/transition" '{"to":"IN_WORK"}'  >/dev/null
req "$MGR" POST "/api/orders/$OID2/transition" '{"to":"PRODUCTION"}' >/dev/null
req "$MGR" POST "/api/orders/$OID2/transition" '{"to":"QC"}' >/dev/null
ST_BEFORE=$(sql "SELECT status FROM \"Order\" WHERE id='$OID2';")
# attempt READY with QC tasks NOT passed -> expect 403 QC_GATE_BLOCKED + no state change
R=$(req "$MGR" POST "/api/orders/$OID2/transition" '{"to":"READY"}')
CC=$(code "$R"); BB=$(bodyof "$R")
ST_AFTER=$(sql "SELECT status FROM \"Order\" WHERE id='$OID2';")
{ [ "$CC" = "403" ] && grep -q QC_GATE_BLOCKED <<<"$BB"; } && green "READY blocked: 403 QC_GATE_BLOCKED" || red "expected 403 QC_GATE_BLOCKED, got $CC body=$BB"
[ "$ST_BEFORE" = "$ST_AFTER" ] && green "state unchanged after block ($ST_AFTER) — tx rollback" || red "state changed $ST_BEFORE->$ST_AFTER on blocked transition"
# Now clear BOTH QC tasks (MACHINING + WELDING) via full operate+PASS, then READY should pass.
clear_qc_task(){ # $1 taskId  $2 checkpointId
  req "$TECH" PATCH "/api/tasks/$1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
  req "$OP" POST "/api/tasks/$1/start" '{}' >/dev/null
  req "$OP" POST "/api/tasks/$1/finish" '{}' >/dev/null
  local ins; ins=$(jget "$(bodyof "$(req "$QC" POST "/api/tasks/$1/inspection" '{"checkpointId":"'"$2"'"}')")" id)
  req "$QC" PATCH "/api/inspections/$ins" '{"result":"PASS","photoUrls":["data:image/png;base64,iVBORw0KGgo="]}' >/dev/null; }
# operate route in seq order for the single item
mapfile -t ALLT < <(sql "SELECT t.id||':'||t.\"requiresQc\"||':'||t.\"workCenterId\" FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID2' ORDER BY t.seq;")
for row in "${ALLT[@]}"; do
  tid="${row%%:*}"; rest="${row#*:}"; rq="${rest%%:*}"; wc="${rest##*:}"
  cur=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$tid';")
  if [ "$cur" = "QC_PASSED" ] || [ "$cur" = "DONE" ]; then continue; fi
  if [ "$rq" = "true" ]; then
    ck=$CKPT_MACHINING; [ "$wc" = "cmqs0nqoe0009mcnx13smo28p" ] && ck=$CKPT_WELDING
    clear_qc_task "$tid" "$ck"
  else
    req "$TECH" PATCH "/api/tasks/$tid/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
    req "$OP" POST "/api/tasks/$tid/start" '{}' >/dev/null
    req "$OP" POST "/api/tasks/$tid/finish" '{}' >/dev/null
  fi
done
# order auto-recomputed. EXPECTED (contract): every task DONE/QC_PASSED -> item READY
# -> order recomputes to (or stays advanceable to) READY, and READY transition passes.
# OBSERVED (BUG-1): item stuck at PRODUCTION because recomputeItemStatus treats
# mid-route QC_PASSED as "still production" and requires tasks.every(DONE) for READY,
# but mid-route QC steps stay QC_PASSED forever -> READY is UNREACHABLE.
CURO=$(sql "SELECT status FROM \"Order\" WHERE id='$OID2';")
ITEMO=$(sql "SELECT status FROM \"OrderItem\" WHERE \"orderId\"='$OID2';")
TASKSO=$(sql "SELECT string_agg(t.status::text,',' ORDER BY t.seq) FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID2';")
echo "  after full operate: tasks=[$TASKSO] item=$ITEMO order=$CURO"
# CONTRACT (INV-2): Order.status is auto-computed from item aggregate. After every
# mandatory QC step PASSes, the item -> READY and the order -> READY AUTOMATICALLY.
# A manual /transition to READY is therefore redundant: it returns 200 (no-op) OR
# 409 "READY->READY" (already there) — both prove the gate opened. The real assertion
# is that the order reached READY by itself once QC cleared.
STR=$(sql "SELECT status FROM \"Order\" WHERE id='$OID2';")
ITEMR=$(sql "SELECT status FROM \"OrderItem\" WHERE \"orderId\"='$OID2';")
{ [ "$STR" = "READY" ] && [ "$ITEMR" = "READY" ]; } \
  && green "positive control: after all-PASS, QC gate opens — item+order auto-reach READY (item=$ITEMR order=$STR)" \
  || red "BUG-1: after all-PASS, order did not reach READY. tasks=[$TASKSO] item=$ITEMR order=$STR"

############################################################
echo; echo "== [3] PHOTO INVARIANT =="
# new order, drive a MACHINING task to QC_HOLD, open inspection, close PASS w/o photo -> 422
OID3=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
req "$TECH" POST "/api/orders/$OID3/tasks" '{}' >/dev/null
T3_1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID3' ORDER BY t.seq LIMIT 1;")
T3_M=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID3' AND t.\"requiresQc\"=true ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$T3_1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T3_1/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T3_1/finish" '{}' >/dev/null
req "$TECH" PATCH "/api/tasks/$T3_M/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T3_M/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T3_M/finish" '{}' >/dev/null
INS3=$(jget "$(bodyof "$(req "$QC" POST "/api/tasks/$T3_M/inspection" '{"checkpointId":"'"$CKPT_MACHINING"'"}')")" id)
R=$(req "$QC" PATCH "/api/inspections/$INS3" '{"result":"PASS"}')
RES3=$(sql "SELECT COALESCE(result::text,'null') FROM \"QcInspection\" WHERE id='$INS3';")
{ [ "$(code "$R")" = "422" ] && grep -q PHOTO_REQUIRED <<<"$(bodyof "$R")"; } && green "PASS w/o photo -> 422 PHOTO_REQUIRED" || red "expected 422 PHOTO_REQUIRED, got $(code "$R") body=$(bodyof "$R")"
[ "$RES3" = "null" ] && green "inspection NOT closed (result still null)" || red "inspection result=$RES3 (should be null)"

############################################################
echo; echo "== [4a] FAIL_SCRAP -> Defect + task CANCELLED =="
# Fresh order/inspection so this isolates the SCRAP path (independent of [3]'s 422 state).
OID4A=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
req "$TECH" POST "/api/orders/$OID4A/tasks" '{}' >/dev/null
T4A_1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID4A' ORDER BY t.seq LIMIT 1;")
T4A_M=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID4A' AND t.\"requiresQc\"=true ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$T4A_1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T4A_1/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T4A_1/finish" '{}' >/dev/null
req "$TECH" PATCH "/api/tasks/$T4A_M/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T4A_M/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T4A_M/finish" '{}' >/dev/null
INS4A=$(jget "$(bodyof "$(req "$QC" POST "/api/tasks/$T4A_M/inspection" '{"checkpointId":"'"$CKPT_MACHINING"'"}')")" id)
R=$(req "$QC" PATCH "/api/inspections/$INS4A" '{"result":"FAIL_SCRAP","photoUrls":["data:image/png;base64,iVBORw0KGgo="],"defects":[{"type":"WELD","description":"трещина шва"}]}')
STSC=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T4A_M';")
DEFN=$(sql "SELECT count(*) FROM \"Defect\" WHERE \"inspectionId\"='$INS4A';")
# EXPECTED: 200, task CANCELLED, >=1 Defect. OBSERVED (BUG-2): 409 INVALID_TRANSITION
# because task-fsm has NO QC_HOLD->CANCELLED edge; FAIL_SCRAP can never be recorded.
{ [ "$(code "$R")" = "200" ] && [ "$STSC" = "CANCELLED" ] && [ "$DEFN" -ge 1 ]; } \
  && green "FAIL_SCRAP: task CANCELLED + Defect created ($DEFN)" \
  || red "BUG-2 [CRITICAL architecture]: FAIL_SCRAP impossible. code=$(code "$R") taskStatus=$STSC defects=$DEFN body=$(bodyof "$R"). Root: task-fsm.ts:16 QC_HOLD has no CANCELLED edge, but qc.service.ts:229 asserts QC_HOLD->CANCELLED -> INVALID_TRANSITION. Add CANCELLED to QC_HOLD transitions."

echo "== [4b] FAIL_REWORK -> task REWORK =="
OID4=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
req "$TECH" POST "/api/orders/$OID4/tasks" '{}' >/dev/null
T4_1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID4' ORDER BY t.seq LIMIT 1;")
T4_M=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID4' AND t.\"requiresQc\"=true ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$T4_1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T4_1/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T4_1/finish" '{}' >/dev/null
req "$TECH" PATCH "/api/tasks/$T4_M/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T4_M/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T4_M/finish" '{}' >/dev/null
INS4=$(jget "$(bodyof "$(req "$QC" POST "/api/tasks/$T4_M/inspection" '{"checkpointId":"'"$CKPT_MACHINING"'"}')")" id)
R=$(req "$QC" PATCH "/api/inspections/$INS4" '{"result":"FAIL_REWORK","defects":[{"type":"SURFACE","description":"царапина"}]}')
STRW=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T4_M';")
{ [ "$(code "$R")" = "200" ] && [ "$STRW" = "REWORK" ]; } && green "FAIL_REWORK: task -> REWORK" || red "FAIL_REWORK: code=$(code "$R") status=$STRW"

echo "== [4c] CONDITIONAL stays blocked; override opens gate =="
OID5=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
req "$TECH" POST "/api/orders/$OID5/tasks" '{}' >/dev/null
T5_1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID5' ORDER BY t.seq LIMIT 1;")
T5_M=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID5' AND t.\"requiresQc\"=true ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$T5_1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T5_1/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T5_1/finish" '{}' >/dev/null
req "$TECH" PATCH "/api/tasks/$T5_M/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$T5_M/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$T5_M/finish" '{}' >/dev/null
INS5=$(jget "$(bodyof "$(req "$QC" POST "/api/tasks/$T5_M/inspection" '{"checkpointId":"'"$CKPT_MACHINING"'"}')")" id)
req "$QC" PATCH "/api/inspections/$INS5" '{"result":"CONDITIONAL","photoUrls":["data:image/png;base64,iVBORw0KGgo="]}' >/dev/null
STC=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T5_M';")
[ "$STC" = "QC_HOLD" ] && green "CONDITIONAL: task stays QC_HOLD (gate still closed)" || red "CONDITIONAL task status=$STC (expected QC_HOLD)"
# operator (no override right) -> 403
R=$(req "$OP" POST "/api/inspections/$INS5/override" '{"reason":"x"}'); [ "$(code "$R")" = "403" ] && green "operator override -> 403" || red "operator override code=$(code "$R")"
# director override
R=$(req "$DIR" POST "/api/inspections/$INS5/override" '{"reason":"допустимое отклонение в пределах допуска"}')
STCO=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T5_M';")
{ [ "$(code "$R")" = "200" ] && [ "$STCO" != "QC_HOLD" ]; } && green "director override opens gate (task -> $STCO)" || red "override: code=$(code "$R") status=$STCO"

############################################################
echo; echo "== [5] PER-ITEM AGGREGATION =="
# Fresh 2-item order. Drive item-A (full route) into production (start its first task)
# and leave item-B (FLN) untouched (NEW). Invariant: Order.status is a FUNCTION of
# BOTH item statuses (aggregate), the two items hold INDEPENDENT statuses, and the
# order is NOT collapsed to a single line. (Decoupled from BUG-1: does not need READY.)
OID5A=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000},{"productId":"'"$PROD_FLN"'","qty":1,"unitPrice":50000}]}')")" id)
req "$TECH" POST "/api/orders/$OID5A/tasks" '{}' >/dev/null
# item-A: drive its first QC step to QC_HOLD (item-A -> QC). Leave item-B at PRODUCTION
# (route generated, seq1 RESERVED). Aggregate: order must reflect the QC item (most
# blocking), proving status is computed across BOTH items, not from a single line.
A1=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID5A' AND i.\"productId\"='$PROD_FULL' ORDER BY t.seq LIMIT 1;")
AM=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID5A' AND i.\"productId\"='$PROD_FULL' AND t.\"requiresQc\"=true ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$A1/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$A1/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$A1/finish" '{}' >/dev/null
req "$TECH" PATCH "/api/tasks/$AM/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
req "$OP" POST "/api/tasks/$AM/start" '{}' >/dev/null; req "$OP" POST "/api/tasks/$AM/finish" '{}' >/dev/null  # AM -> QC_HOLD
ITEM_A_ST=$(sql "SELECT status FROM \"OrderItem\" WHERE \"orderId\"='$OID5A' AND \"productId\"='$PROD_FULL';")
ITEM_B_ST=$(sql "SELECT status FROM \"OrderItem\" WHERE \"orderId\"='$OID5A' AND \"productId\"='$PROD_FLN';")
ORD_ST=$(sql "SELECT status FROM \"Order\" WHERE id='$OID5A';")
echo "  itemA(QC-hold)=$ITEM_A_ST  itemB(production)=$ITEM_B_ST  order=$ORD_ST"
# Invariant: A is QC, B is PRODUCTION (independent), and Order aggregates to QC (the
# most-blocking item) — NOT silently equal to just one line's status by accident.
{ [ "$ITEM_A_ST" = "QC" ] && [ "$ITEM_B_ST" = "PRODUCTION" ] && [ "$ORD_ST" = "QC" ]; } \
  && green "aggregate: A=QC, B=PRODUCTION independent; order=QC (computed from BOTH items)" \
  || red "aggregation off: itemA=$ITEM_A_ST itemB=$ITEM_B_ST order=$ORD_ST (expected A=QC B=PRODUCTION order=QC)"

############################################################
echo; echo "== [6] START IDEMPOTENCY (race) =="
OID6=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
req "$TECH" POST "/api/orders/$OID6/tasks" '{}' >/dev/null
T6=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID6' ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$T6/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
# fire two starts in parallel
( req "$OP" POST "/api/tasks/$T6/start" '{}' >/tmp/r6a ) &
( req "$OP" POST "/api/tasks/$T6/start" '{}' >/tmp/r6b ) &
wait
C6A=$(code "$(cat /tmp/r6a)"); C6B=$(code "$(cat /tmp/r6b)")
ST6=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$T6';")
NSTARTS=$(sql "SELECT count(*) FROM \"AuditLog\" WHERE action='TASK_START' AND \"entityId\"='$T6';")
echo "  parallel start codes: $C6A / $C6B  status=$ST6  TASK_START audits=$NSTARTS"
{ [ "$C6A" = "200" ] && [ "$C6B" = "200" ] && [ "$ST6" = "IN_PROGRESS" ]; } && green "double-start: both 200, status IN_PROGRESS once" || red "race: codes $C6A/$C6B status=$ST6"
[ "$NSTARTS" = "1" ] && green "startedAt written once (1 TASK_START audit)" || red "TASK_START logged $NSTARTS times (expected 1) — startedAt may be overwritten"

############################################################
echo; echo "== [7] RBAC GATES =="
R=$(req "$MGR" GET /api/dashboard/revenue); [ "$(code "$R")" = "403" ] && green "manager revenue -> 403" || red "manager revenue code=$(code "$R")"
R=$(req "$OP" GET /api/dashboard/revenue); [ "$(code "$R")" = "403" ] && green "operator revenue -> 403" || red "operator revenue code=$(code "$R")"
R=$(req "$DIR" GET /api/dashboard/revenue); [ "$(code "$R")" = "200" ] && green "director revenue -> 200" || red "director revenue code=$(code "$R")"
# operator starts someone else's task: assign T_MACH-like task to NOBODY-else; reuse OID6 task assigned to operator -> need a task assigned to a different user
# Create order, assign seq1 to MANAGER id (not operator), operator tries start -> 403
OID7=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
req "$TECH" POST "/api/orders/$OID7/tasks" '{}' >/dev/null
T7=$(sql "SELECT t.id FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID7' ORDER BY t.seq LIMIT 1;")
req "$TECH" PATCH "/api/tasks/$T7/assign" '{"assigneeId":"'"$MGR_ID"'"}' >/dev/null
R=$(req "$OP" POST "/api/tasks/$T7/start" '{}')
{ [ "$(code "$R")" = "403" ] && grep -q FORBIDDEN <<<"$(bodyof "$R")"; } && green "operator starts foreign task -> 403 FORBIDDEN" || red "foreign start code=$(code "$R") body=$(bodyof "$R")"
# operator creates order -> 403
R=$(req "$OP" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":1}]}')
[ "$(code "$R")" = "403" ] && green "operator create order -> 403" || red "operator create order code=$(code "$R")"
# /api/users no PII
R=$(req "$MGR" GET /api/users)
BB=$(bodyof "$R")
{ ! grep -qi 'passwordHash' <<<"$BB" && ! grep -qi '"email"' <<<"$BB"; } && green "/api/users has no email/passwordHash (no PII leak)" || red "/api/users LEAKS PII: $(head -c 200 <<<"$BB")"

############################################################
echo; echo "== [8] FSM INTEGRITY =="
OID8=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FULL"'","qty":1,"unitPrice":100000}]}')")" id)
R=$(req "$MGR" POST "/api/orders/$OID8/transition" '{"to":"SHIPPED"}')
ST8=$(sql "SELECT status FROM \"Order\" WHERE id='$OID8';")
{ [ "$(code "$R")" = "409" ] && grep -q INVALID_TRANSITION <<<"$(bodyof "$R")" && [ "$ST8" = "NEW" ]; } && green "NEW->SHIPPED -> 409 INVALID_TRANSITION, status stays NEW" || red "invalid transition code=$(code "$R") status=$ST8"

############################################################
echo; echo "=================================================="
echo "TOTAL: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ] && echo "VERDICT: GO" || echo "VERDICT: NO-GO ($FAIL failing)"
exit "$FAIL"

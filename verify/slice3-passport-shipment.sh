#!/usr/bin/env bash
# Caspiy-MES — Slice #3 runtime regression: M3 Passports + M7 Shipments.
#
#   M3  per-unit passports auto-created at route gen; UID scheme; full traceability
#       payload; scan→passport; append-only event timeline; material/heat linkage;
#       QR render; status change; write RBAC.
#   M7  eligible items; create shipment (ОТГ-number); INV-6 over-ship guard;
#       SHIPPED cascade (item+order); RK waybill + act HTML; not-ready/RBAC guards.
#
# Drives the real HTTP path on :3000 + asserts state in PostgreSQL (docker caspiy-pg).
# Re-runnable (fresh order each run). Exit non-zero on first contract violation.
#
# Usage:  bash verify/slice3-passport-shipment.sh
set -uo pipefail

BASE="${BASE:-http://localhost:3000}"
PASS=0; FAIL=0
green(){ printf '\033[32mPASS\033[0m %s\n' "$1"; PASS=$((PASS+1)); }
red(){ printf '\033[31mFAIL\033[0m %s\n' "$1"; FAIL=$((FAIL+1)); }
sql(){ docker exec caspiy-pg psql -U caspiy -d caspiy_mes -tA -c "$1"; }

# ---- seeded ids (stable from seed; pinned like slice1/slice2) ----
PROD_FLN="cmqs0nqqk000fmcnxafuqswev"    # FLN-100 — route BLANKING + MACHINING(requiresQc)
CP="cmqs0nqst000pmcnxl8782pcf"          # ТОО Тенгизшевройл
MGR_ID="cmqs0nqlr0001mcnxj114dgia"
OPERATOR_ID="cmqs0nqm40003mcnxn72bukx0"
CKPT_MACHINING="cmqs0nqp1000bmcnxgvhfym6k"
PHOTO='data:image/png;base64,iVBORw0KGgo='

login(){ curl -s -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$1\",\"password\":\"procasting123\"}" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p'; }
req(){ local tok="$1" method="$2" path="$3" body="${4:-}"
  if [ -n "$body" ]; then
    curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "Authorization: Bearer $tok" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -s -w '\n%{http_code}' -X "$method" "$BASE$path" -H "Authorization: Bearer $tok"
  fi; }
# code + content_type in one shot (for binary/HTML endpoints)
reqct(){ curl -s -o /dev/null -w '%{http_code}|%{content_type}' -X GET "$BASE$2" -H "Authorization: Bearer $1"; }
code(){ tail -n1 <<<"$1"; }
bodyof(){ sed '$d' <<<"$1"; }
jget(){ grep -o "\"$2\":\"[^\"]*\"" <<<"$1" | head -n1 | sed "s/\"$2\":\"\([^\"]*\)\"/\1/"; }
events_count(){ sql "SELECT count(*) FROM \"PassportEvent\" WHERE \"passportId\"='$1';"; }

echo "== auth =="
MGR=$(login manager@caspiy.kz); TECH=$(login tech@caspiy.kz); DIR=$(login director@caspiy.kz)
OP=$(login operator@caspiy.kz); QC=$(login qc@caspiy.kz); WH=$(login warehouse@caspiy.kz)
[ -n "$MGR" ] && [ -n "$QC" ] && [ -n "$WH" ] && green "logins issue tokens" || { red "login failed"; exit 1; }

############################################################
# Order: FLN-100 qty=2 (1 item, 2 units → 2 passports). Generate route.
############################################################
OID=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FLN"'","qty":2,"unitPrice":50000}]}')")" id)
[ -n "$OID" ] && green "order FLN-100×2 created: $OID" || { red "order create failed"; exit 1; }
ONUM=$(sql "SELECT number FROM \"Order\" WHERE id='$OID';")
R=$(req "$TECH" POST "/api/orders/$OID/tasks" '{}')
[ "$(code "$R")" = "200" ] && green "route generated (200)" || red "route gen code=$(code "$R")"
ITEM=$(sql "SELECT id FROM \"OrderItem\" WHERE \"orderId\"='$OID' LIMIT 1;")

############################################################
echo; echo "== [M3.1] PER-UNIT PASSPORTS auto-created at route gen =="
PCNT=$(sql "SELECT count(*) FROM \"ProductPassport\" WHERE \"orderItemId\"='$ITEM';")
[ "$PCNT" = "2" ] && green "2 passports created (1 per unit of qty=2)" || red "passport count=$PCNT (expected 2)"
PUID=$(sql "SELECT uid FROM \"ProductPassport\" WHERE \"orderItemId\"='$ITEM' ORDER BY uid LIMIT 1;")
PID=$(sql "SELECT id FROM \"ProductPassport\" WHERE uid='$PUID';")
# UID scheme CP-<sanitized order number>-<itemSeq>-<unit>; Cyrillic КП stripped → CP-<digits>-1-1
grep -qE '^CP-[A-Z0-9-]+-1-1$' <<<"$PUID" && green "UID scheme valid: $PUID" || red "UID malformed: $PUID"

echo "== [M3.2] FULL TRACEABILITY payload by uid =="
R=$(req "$DIR" GET "/api/passports/$PUID"); B=$(bodyof "$R")
{ [ "$(code "$R")" = "200" ] && grep -q '"route"' <<<"$B" && grep -q '"qc"' <<<"$B"; } \
  && green "passport payload has route + qc blocks" || red "passport payload incomplete code=$(code "$R")"
grep -q '"verdict":"PENDING"' <<<"$B" && green "qc verdict PENDING before inspection" || red "qc verdict not PENDING (pre-QC)"

echo "== [M3.3] SCAN resolves uid → PASSPORT =="
R=$(req "$OP" POST /api/scan '{"code":"'"$PUID"'"}')
{ [ "$(code "$R")" = "200" ] && grep -q '"type":"PASSPORT"' <<<"$(bodyof "$R")"; } \
  && green "scan('$PUID') → PASSPORT" || red "scan code=$(code "$R") body=$(bodyof "$R")"

echo "== [M3.4] APPEND-ONLY event timeline + write RBAC =="
EV0=$(events_count "$PID")
# manager NOT in [OPERATOR,QC,TECHNOLOGIST,ADMIN] → 403
R=$(req "$MGR" POST "/api/passports/$PID/events" '{"eventType":"NOTE"}')
{ [ "$(code "$R")" = "403" ] && grep -q FORBIDDEN <<<"$(bodyof "$R")"; } \
  && green "manager append event → 403 (write gated)" || red "manager event code=$(code "$R")"
# operator allowed → append
R=$(req "$OP" POST "/api/passports/$PID/events" '{"eventType":"STAGE_DONE","workCenter":"BLANKING"}')
EV1=$(events_count "$PID")
{ [ "$(code "$R")" = "201" ] && [ "$EV1" -gt "$EV0" ]; } && green "operator append event → 201, timeline grew ($EV0→$EV1)" || red "operator event code=$(code "$R") count $EV0→$EV1"

echo "== [M3.5] MATERIAL / heat linkage to a stock batch =="
BATCH=$(sql "SELECT id FROM \"StockBatch\" ORDER BY \"createdAt\" DESC LIMIT 1;")
if [ -z "$BATCH" ]; then
  # Self-sufficient when run standalone: receive a batch onto a seeded stock item.
  SITEM=$(sql "SELECT id FROM \"StockItem\" WHERE code='ST-09G2S';")
  req "$WH" POST /api/stock/receipt '{"stockItemId":"'"$SITEM"'","batchNo":"B-S3-'"$RANDOM"'","qtyReceived":100,"receivedAt":"2026-06-01"}' >/dev/null
  BATCH=$(sql "SELECT id FROM \"StockBatch\" ORDER BY \"createdAt\" DESC LIMIT 1;")
fi
[ -n "$BATCH" ] && green "stock batch present ($BATCH)" || red "no stock batch and could not receive one"
# ASCII heat-no on purpose: Git Bash + curl mangles Cyrillic to cp1251 on Windows,
# which would break a string-equality assert (test artifact, not a product bug).
R=$(req "$WH" POST "/api/passports/$PID/material" '{"stockBatchId":"'"$BATCH"'","materialGrade":"09G2S","materialHeatNo":"PL-7788"}')
EV2=$(events_count "$PID")
LINKED=$(sql "SELECT (\"stockBatchId\"='$BATCH' AND \"materialHeatNo\"='PL-7788') FROM \"ProductPassport\" WHERE id='$PID';")
{ [ "$(code "$R")" = "200" ] && [ "$LINKED" = "t" ]; } && green "material+heat linked to batch (stockBatchId + heatNo)" || red "link code=$(code "$R") linked=$LINKED"
[ "$EV2" -gt "$EV1" ] && green "MATERIAL_LINKED event appended (timeline $EV1→$EV2, append-only)" || red "no event appended on material link ($EV1→$EV2)"

echo "== [M3.6] QR render =="
CT=$(reqct "$DIR" "/api/passports/$PID/qr?format=png")
{ [ "${CT%%|*}" = "200" ] && grep -q 'image/png' <<<"$CT"; } && green "QR png → 200 image/png" || red "qr → $CT"

echo "== [M3.7] STATUS change appends event, never deletes history =="
R=$(req "$QC" PATCH "/api/passports/$PID/status" '{"status":"REWORK"}')
EV3=$(events_count "$PID")
NEWST=$(sql "SELECT status FROM \"ProductPassport\" WHERE id='$PID';")
{ [ "$(code "$R")" = "200" ] && [ "$NEWST" = "REWORK" ] && [ "$EV3" -gt "$EV2" ]; } \
  && green "status→REWORK + STATUS_CHANGED appended; history monotonic ($EV0→$EV3, never shrank)" \
  || red "status code=$(code "$R") status=$NEWST events $EV2→$EV3"
# restore ACTIVE so the unit can ship (REWORK passports stay traceable but we ship the good order)
req "$QC" PATCH "/api/passports/$PID/status" '{"status":"ACTIVE"}' >/dev/null

############################################################
echo; echo "== drive FLN item to READY (BLANKING + MACHINING+QC PASS) =="
mapfile -t TS < <(sql "SELECT t.id||':'||t.\"requiresQc\" FROM \"ProductionTask\" t JOIN \"OrderItem\" i ON i.id=t.\"orderItemId\" WHERE i.\"orderId\"='$OID' ORDER BY t.seq;")
for row in "${TS[@]}"; do
  tid="${row%%:*}"; rq="${row#*:}"
  cur=$(sql "SELECT status FROM \"ProductionTask\" WHERE id='$tid';")
  [ "$cur" = "DONE" ] || [ "$cur" = "QC_PASSED" ] && continue
  req "$TECH" PATCH "/api/tasks/$tid/assign" '{"assigneeId":"'"$OPERATOR_ID"'"}' >/dev/null
  req "$OP" POST "/api/tasks/$tid/start" '{}' >/dev/null
  req "$OP" POST "/api/tasks/$tid/finish" '{}' >/dev/null
  if [ "$rq" = "true" ]; then
    ins=$(jget "$(bodyof "$(req "$QC" POST "/api/tasks/$tid/inspection" '{"checkpointId":"'"$CKPT_MACHINING"'"}')")" id)
    req "$QC" PATCH "/api/inspections/$ins" '{"result":"PASS","photoUrls":["'"$PHOTO"'"]}' >/dev/null
  fi
done
ITEM_ST=$(sql "SELECT status FROM \"OrderItem\" WHERE id='$ITEM';")
[ "$ITEM_ST" = "READY" ] && green "FLN item → READY (QC cleared)" || { red "item status=$ITEM_ST (expected READY) — cannot test shipping"; }

############################################################
echo; echo "== [M7.1] ELIGIBLE items =="
R=$(req "$MGR" GET "/api/orders/$OID/eligible-items"); B=$(bodyof "$R")
AVAIL=$(grep -o '"available":[0-9]*' <<<"$B" | head -1 | grep -o '[0-9]*')
{ [ "$(code "$R")" = "200" ] && [ "${AVAIL:-0}" = "2" ]; } && green "eligible: FLN available=2" || red "eligible available=$AVAIL (expected 2)"

echo "== [M7.2] CREATE shipment (partial) → ОТГ number + PARTIALLY_SHIPPED cascade =="
# operator may NOT create shipments → 403
R=$(req "$OP" POST /api/shipments '{"orderId":"'"$OID"'","shippedAt":"2026-09-10","lines":[{"orderItemId":"'"$ITEM"'","qty":1}]}')
{ [ "$(code "$R")" = "403" ] && grep -q FORBIDDEN <<<"$(bodyof "$R")"; } && green "operator create shipment → 403" || red "operator ship code=$(code "$R")"
# warehouse ships 1 of 2
R=$(req "$WH" POST /api/shipments '{"orderId":"'"$OID"'","carrier":"КамАЗ 777","shippedAt":"2026-09-10","lines":[{"orderItemId":"'"$ITEM"'","qty":1}]}')
SHID=$(jget "$(bodyof "$R")" id); SHNUM=$(jget "$(bodyof "$R")" number)
{ [ "$(code "$R")" = "201" ] && [ -n "$SHID" ]; } && green "shipment created (201) $SHNUM" || red "ship code=$(code "$R") body=$(bodyof "$R")"
grep -qE '^ОТГ-[0-9]{4}-[0-9]{4}$' <<<"$SHNUM" && green "shipment number scheme ОТГ-YYYY-NNNN ($SHNUM)" || red "shipment number malformed: $SHNUM"
ITEM_ST=$(sql "SELECT status FROM \"OrderItem\" WHERE id='$ITEM';")
ORD_ST=$(sql "SELECT status FROM \"Order\" WHERE id='$OID';")
{ [ "$ITEM_ST" = "PARTIALLY_SHIPPED" ] && [ "$ORD_ST" = "PARTIALLY_SHIPPED" ]; } \
  && green "cascade: item+order → PARTIALLY_SHIPPED" || red "after partial ship item=$ITEM_ST order=$ORD_ST"

echo "== [M7.3] INV-6 over-ship guard (FOR UPDATE) =="
R=$(req "$WH" POST /api/shipments '{"orderId":"'"$OID"'","shippedAt":"2026-09-11","lines":[{"orderItemId":"'"$ITEM"'","qty":2}]}')
{ [ "$(code "$R")" = "422" ] && grep -q SHIP_QTY_EXCEEDED <<<"$(bodyof "$R")"; } \
  && green "over-ship (2 > 1 left) → 422 SHIP_QTY_EXCEEDED" || red "over-ship code=$(code "$R") body=$(bodyof "$R")"
SHIPPED_NOW=$(sql "SELECT \"shippedQty\" FROM \"OrderItem\" WHERE id='$ITEM';")
[ "$SHIPPED_NOW" = "1" ] && green "shippedQty unchanged at 1 (tx rollback)" || red "shippedQty=$SHIPPED_NOW (over-ship leaked)"

echo "== [M7.4] SHIP remaining → SHIPPED cascade =="
R=$(req "$WH" POST /api/shipments '{"orderId":"'"$OID"'","shippedAt":"2026-09-12","lines":[{"orderItemId":"'"$ITEM"'","qty":1}]}')
ITEM_ST=$(sql "SELECT status FROM \"OrderItem\" WHERE id='$ITEM';")
ORD_ST=$(sql "SELECT status FROM \"Order\" WHERE id='$OID';")
{ [ "$(code "$R")" = "201" ] && [ "$ITEM_ST" = "SHIPPED" ] && [ "$ORD_ST" = "SHIPPED" ]; } \
  && green "fully shipped: item+order → SHIPPED" || red "after full ship code=$(code "$R") item=$ITEM_ST order=$ORD_ST"

echo "== [M7.5] RK waybill + act (printable HTML) =="
CT=$(reqct "$DIR" "/api/shipments/$SHID/waybill")
{ [ "${CT%%|*}" = "200" ] && grep -q 'text/html' <<<"$CT"; } && green "waybill → 200 text/html" || red "waybill → $CT"
WB=$(bodyof "$(req "$DIR" GET "/api/shipments/$SHID/waybill")")
grep -qF "$SHNUM" <<<"$WB" && green "waybill HTML embeds shipment number $SHNUM" || red "waybill missing number $SHNUM"
CT=$(reqct "$DIR" "/api/shipments/$SHID/act")
{ [ "${CT%%|*}" = "200" ] && grep -q 'text/html' <<<"$CT"; } && green "act → 200 text/html" || red "act → $CT"

echo "== [M7.6] ITEM_NOT_READY guard (ship a NEW item) =="
OID2=$(jget "$(bodyof "$(req "$MGR" POST /api/orders '{"counterpartyId":"'"$CP"'","managerId":"'"$MGR_ID"'","deadline":"2026-09-01","items":[{"productId":"'"$PROD_FLN"'","qty":1,"unitPrice":50000}]}')")" id)
ITEM2=$(sql "SELECT id FROM \"OrderItem\" WHERE \"orderId\"='$OID2' LIMIT 1;")
R=$(req "$WH" POST /api/shipments '{"orderId":"'"$OID2"'","shippedAt":"2026-09-12","lines":[{"orderItemId":"'"$ITEM2"'","qty":1}]}')
{ [ "$(code "$R")" = "409" ] && grep -q ITEM_NOT_READY <<<"$(bodyof "$R")"; } \
  && green "ship NEW (un-QC'd) item → 409 ITEM_NOT_READY" || red "not-ready ship code=$(code "$R") body=$(bodyof "$R")"

############################################################
echo
echo "=================================================="
echo "TOTAL: PASS=$PASS FAIL=$FAIL"
if [ "$FAIL" -eq 0 ]; then echo "VERDICT: GO"; exit 0; else echo "VERDICT: NO-GO"; exit 1; fi

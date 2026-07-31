#!/usr/bin/env bash
# =============================================================================
# Race-condition test: simulate two buyers simultaneously purchasing the same
# product to verify that only one gets any given unit.
#
# Usage:
#   chmod +x scripts/test-race-condition.sh
#   ./scripts/test-race-condition.sh
#
# Prerequisites:
#   - API server running locally (PORT env var or default 3001)
#   - A product with at least 2 available units and quantityRemaining >= 2
#   - Two valid buyer session cookies (set COOKIE_A / COOKIE_B below)
#
# What it tests:
#   - Fires CONCURRENCY concurrent POST /products/:id/buy-with-balance requests
#   - Checks that each buyer receives a distinct unit_id in the response
#   - If any two buyers got the same unit, prints FAIL (race condition present)
#   - All "sold out" (409) responses after the first success are expected and OK
# =============================================================================

PORT="${PORT:-3001}"
BASE_URL="http://localhost:${PORT}"

# ── Configure these before running ──────────────────────────────────────────
PRODUCT_ID="${PRODUCT_ID:-1}"
CONCURRENCY="${CONCURRENCY:-5}"

# Session cookies for concurrent buyers. For a quick local test you can
# generate them with:  POST /dev/mock-session  (if that route is enabled)
# or reuse a real Telegram Mini-App initData token.
COOKIE_A="${COOKIE_A:-tg_session=BUYER_A_TOKEN}"
COOKIE_B="${COOKIE_B:-tg_session=BUYER_B_TOKEN}"
COOKIE_C="${COOKIE_C:-tg_session=BUYER_C_TOKEN}"
COOKIE_D="${COOKIE_D:-tg_session=BUYER_D_TOKEN}"
COOKIE_E="${COOKIE_E:-tg_session=BUYER_E_TOKEN}"
# ─────────────────────────────────────────────────────────────────────────────

COOKIES=("$COOKIE_A" "$COOKIE_B" "$COOKIE_C" "$COOKIE_D" "$COOKIE_E")
TMPDIR_OUT=$(mktemp -d)

echo "=== Race-condition test ==="
echo "Product ID : $PRODUCT_ID"
echo "Concurrency: $CONCURRENCY"
echo "API base   : $BASE_URL"
echo ""

# Fire all requests in the background simultaneously
pids=()
for i in $(seq 0 $((CONCURRENCY - 1))); do
  cookie="${COOKIES[$i]}"
  out_file="$TMPDIR_OUT/response_$i.json"
  curl -s -o "$out_file" -w "%{http_code}" \
    -X POST "$BASE_URL/products/$PRODUCT_ID/buy-with-balance" \
    -H "Content-Type: application/json" \
    -H "Cookie: $cookie" \
    -d '{"discountCode":""}' > "$TMPDIR_OUT/status_$i.txt" &
  pids+=($!)
done

# Wait for all background jobs
for pid in "${pids[@]}"; do
  wait "$pid"
done

echo "=== Results ==="
declare -A seen_units
fail=0

for i in $(seq 0 $((CONCURRENCY - 1))); do
  status=$(cat "$TMPDIR_OUT/status_$i.txt" 2>/dev/null)
  body=$(cat "$TMPDIR_OUT/response_$i.json" 2>/dev/null)
  echo "Buyer $i → HTTP $status | $body"

  if [[ "$status" == "200" ]]; then
    # Extract unit_id if present in response (depends on API response shape)
    unit_id=$(echo "$body" | grep -o '"unitId":[0-9]*' | grep -o '[0-9]*$')
    if [[ -n "$unit_id" ]]; then
      if [[ -n "${seen_units[$unit_id]}" ]]; then
        echo "  ❌ FAIL: unit $unit_id was assigned to both buyer ${seen_units[$unit_id]} and buyer $i"
        fail=1
      else
        seen_units[$unit_id]=$i
        echo "  ✅ unit $unit_id assigned to buyer $i"
      fi
    else
      echo "  ℹ️  No unitId in response (product may not use units system)"
    fi
  elif [[ "$status" == "409" ]]; then
    echo "  ✅ Expected sold-out/conflict response"
  elif [[ "$status" == "402" ]]; then
    echo "  ⚠️  Buyer $i had insufficient balance — top up their wallet before running this test"
  else
    echo "  ⚠️  Unexpected status $status"
  fi
done

echo ""
if [[ $fail -eq 0 ]]; then
  echo "✅ PASS — no duplicate unit assignments detected"
else
  echo "❌ FAIL — race condition detected: same unit assigned to multiple buyers"
  exit 1
fi

# Cleanup
rm -rf "$TMPDIR_OUT"

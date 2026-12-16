#!/usr/bin/env bash
# Paga una lectura de 0.50 USDC por el contrato de reparto en testnet y comprueba el 98/2.
# SÍ mueve fondos de prueba: crea un lector y una editorial desechables con Friendbot, le compra
# 1 USDC de prueba al lector en el DEX de testnet y paga con `pay`.
#
#   CONTRACT_ID=C... ./pago-testnet.sh
#
# Variables opcionales: PAPER_ID (por defecto autonomous-ai-micropayments), AMOUNT en stroops
# (por defecto 5000000 = 0.50 USDC). Requiere stellar-cli v25.2.0 o posterior.
set -euo pipefail

: "${CONTRACT_ID:?Falta CONTRACT_ID: el contrato desplegado con desplegar-testnet.sh}"
PAPER_ID="${PAPER_ID:-autonomous-ai-micropayments}"
AMOUNT="${AMOUNT:-5000000}"
USDC_ASSET="USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
NET=(--network testnet)

TOKEN="$(stellar contract id asset --asset "$USDC_ASSET" "${NET[@]}")"
SUFFIX="$(date +%s)"
READER="paperpay-lector-$SUFFIX"
PUBLISHER="paperpay-editorial-$SUFFIX"
for who in "$READER" "$PUBLISHER"; do
  stellar keys generate "$who" "${NET[@]}" --fund >/dev/null
  stellar tx new change-trust --source "$who" --line "$USDC_ASSET" "${NET[@]}" >/dev/null
done
# 1 USDC de prueba para el lector, comprado con XLM de Friendbot (máximo 50 XLM).
stellar tx new path-payment-strict-receive --source "$READER" "${NET[@]}" \
  --send-asset native --send-max 500000000 \
  --destination "$(stellar keys address "$READER")" --dest-asset "$USDC_ASSET" --dest-amount 10000000 >/dev/null

CONFIG="$(stellar contract invoke --id "$CONTRACT_ID" --source "$READER" "${NET[@]}" --send=no -- config)"
TREASURY="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["treasury"])' "$CONFIG")"
FEE_BPS="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["fee_bps"])' "$CONFIG")"

balance() {
  stellar contract invoke --id "$TOKEN" --source "$READER" "${NET[@]}" --send=no -- balance --id "$1" | tr -d '"'
}
R="$(stellar keys address "$READER")"
P="$(stellar keys address "$PUBLISHER")"
before=("$(balance "$R")" "$(balance "$P")" "$(balance "$TREASURY")")

LOG="$(mktemp)"
stellar contract invoke --id "$CONTRACT_ID" --source "$READER" "${NET[@]}" --send=yes -- \
  pay --payer "$R" --paper_id "$PAPER_ID" --publisher "$P" --amount "$AMOUNT" 2>"$LOG"
TX_HASH="$(grep -o 'Signing transaction: [0-9a-f]\{64\}' "$LOG" | awk '{print $3}' | tail -1)"
rm -f "$LOG"

after=("$(balance "$R")" "$(balance "$P")" "$(balance "$TREASURY")")
delta() { python3 -c 'import sys; print(int(sys.argv[2]) - int(sys.argv[1]))' "$1" "$2"; }
d_reader="$(delta "${before[0]}" "${after[0]}")"
d_publisher="$(delta "${before[1]}" "${after[1]}")"
d_treasury="$(delta "${before[2]}" "${after[2]}")"

echo "Contrato:  $CONTRACT_ID"
echo "Artículo:  $PAPER_ID"
echo "Lector:    $R  ($d_reader stroops)"
echo "Editorial: $P  (+$d_publisher stroops)"
echo "Tesorería: $TREASURY  (+$d_treasury stroops)"
echo "Hash:      $TX_HASH"
echo "           https://stellar.expert/explorer/testnet/tx/$TX_HASH"

fee=$((AMOUNT * FEE_BPS / 10000))
[ "$d_reader" = "-$AMOUNT" ] && [ "$d_publisher" = "$((AMOUNT - fee))" ] && [ "$d_treasury" = "$fee" ] || {
  echo "❌ El reparto no coincide con la comisión del contrato ($FEE_BPS bps)" >&2; exit 1;
}
echo "✅ Reparto comprobado en la red: $((AMOUNT - fee)) a la editorial y $fee a la tesorería ($FEE_BPS bps)."

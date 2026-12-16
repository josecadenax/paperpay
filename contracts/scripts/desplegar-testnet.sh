#!/usr/bin/env bash
# Compila el contrato de reparto y lo despliega en testnet.
#
#   SOURCE=<identidad de stellar-cli con XLM de testnet> ./desplegar-testnet.sh
#
# Variables (todas opcionales salvo SOURCE):
#   TREASURY  cuenta que recibe la comisión (por defecto, la tesorería de PaperPay en testnet)
#   FEE_BPS   comisión en puntos base (por defecto 200 = 2%)
#
# Requiere stellar-cli v25.2.0 o posterior y Rust con el target wasm32v1-none.
# Solo testnet: este script no acepta otra red.
set -euo pipefail

: "${SOURCE:?Falta SOURCE: una identidad de stellar-cli (stellar keys generate <nombre> --network testnet --fund)}"
TREASURY="${TREASURY:-GAB2NXBPZMJEPZPXMAAEZDJA7SB6ZQRHTT2KF4Z7LMOEAJKSP4JBCWRV}"
FEE_BPS="${FEE_BPS:-200}"
USDC_ASSET="USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"

cd "$(dirname "$0")/.."
stellar contract build
WASM=target/wasm32v1-none/release/paperpay_splitter.wasm
TOKEN="$(stellar contract id asset --asset "$USDC_ASSET" --network testnet)"

echo "Token (SAC de USDC): $TOKEN"
echo "Tesorería: $TREASURY · comisión: $FEE_BPS bps"
stellar contract deploy --wasm "$WASM" --source "$SOURCE" --network testnet -- \
  --token "$TOKEN" --treasury "$TREASURY" --fee_bps "$FEE_BPS"

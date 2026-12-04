#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
FORGE="./.tools/foundry-v1.10.1/forge"
CAST="./.tools/foundry-v1.10.1/cast"
case "${TUKARSLOT_TEST_PORT:-8545}" in
  8545) RPC_URL="http://127.0.0.1:8545" ;;
  8546)
    RPC_URL="http://127.0.0.1:8546"
    export FOUNDRY_BROADCAST="cache/tahap4-broadcast" FOUNDRY_CACHE_PATH="cache/tahap4-foundry"
    ;;
  *) echo "Port Anvil harus 8545 atau 8546." >&2; exit 1 ;;
esac

chain_id="$("$CAST" chain-id --rpc-url "$RPC_URL")"
if [[ "$chain_id" != "31337" || "$("$CAST" rpc web3_clientVersion --rpc-url "$RPC_URL")" != '"anvil/'* ]]; then
  echo "Fixture hanya boleh berjalan pada Anvil lokal chain ID 31337." >&2
  exit 1
fi

accounts="$("$CAST" rpc eth_accounts --rpc-url "$RPC_URL")"
ORGANIZER_ADDRESS="$(python3 -c 'import json,sys; print(json.load(sys.stdin)[0])' <<< "$accounts")"
SELLER_ADDRESS="$(python3 -c 'import json,sys; print(json.load(sys.stdin)[1])' <<< "$accounts")"
BUYER_ADDRESS="$(python3 -c 'import json,sys; print(json.load(sys.stdin)[2])' <<< "$accounts")"
SELLER_ADDRESS="${TUKARSLOT_TEST_SELLER:-$SELLER_ADDRESS}"
BUYER_ADDRESS="${TUKARSLOT_TEST_BUYER:-$BUYER_ADDRESS}"
for address in "$SELLER_ADDRESS" "$BUYER_ADDRESS"; do
  if [[ ! "$address" =~ ^0x[[:xdigit:]]{40}$ || "$address" == 0x0000000000000000000000000000000000000000 ]]; then
    echo 'Alamat penjual atau pembeli uji tidak valid.' >&2
    exit 1
  fi
done
if [[ "${SELLER_ADDRESS,,}" == "${BUYER_ADDRESS,,}" ||
      "${SELLER_ADDRESS,,}" == "${ORGANIZER_ADDRESS,,}" ||
      "${BUYER_ADDRESS,,}" == "${ORGANIZER_ADDRESS,,}" ]]; then
  echo 'Gunakan alamat uji yang berbeda untuk panitia, penjual, dan pembeli.' >&2
  exit 1
fi
export SELLER_ADDRESS BUYER_ADDRESS

"$FORGE" script script/LocalFixture.s.sol:LocalFixture \
  --rpc-url "$RPC_URL" --broadcast --unlocked --sender "$ORGANIZER_ADDRESS"

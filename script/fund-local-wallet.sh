#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $# != 2 || ! "$1" =~ ^0x[[:xdigit:]]{40}$ || ! "$2" =~ ^0x[[:xdigit:]]{40}$ ]]; then
  echo 'Penggunaan: bash script/fund-local-wallet.sh <alamat TukarSlot> <alamat wallet uji publik>' >&2
  exit 1
fi
market="$1"
recipient="$2"
cast='./.tools/foundry-v1.10.1/cast'
case "${TUKARSLOT_TEST_PORT:-8545}" in
  8545|8546) rpc="http://127.0.0.1:${TUKARSLOT_TEST_PORT:-8545}" ;;
  *) echo "Port Anvil harus 8545 atau 8546." >&2; exit 1 ;;
esac
if [[ "$("$cast" chain-id --rpc-url "$rpc")" != 31337 ||
      "$("$cast" rpc --rpc-url "$rpc" web3_clientVersion)" != '"anvil/'* ]]; then
  echo 'Pendanaan hanya tersedia pada Anvil loopback chain 31337.' >&2
  exit 1
fi
if [[ "$recipient" == 0x0000000000000000000000000000000000000000 ]]; then
  echo 'Gunakan alamat wallet uji yang valid.' >&2
  exit 1
fi

token="$("$cast" call "$market" 'paymentToken()(address)' --rpc-url "$rpc")"
if [[ "$("$cast" call "$token" 'decimals()(uint8)' --rpc-url "$rpc")" != 6 ]]; then
  echo 'Token fixture harus memakai 6 desimal.' >&2
  exit 1
fi
accounts="$("$cast" rpc --rpc-url "$rpc" eth_accounts)"
funder="$(python3 -c 'import json, sys; print(json.load(sys.stdin)[0])' <<< "$accounts")"
"$cast" send "$token" 'mint(address,uint256)' "$recipient" 10000000 --from "$funder" --unlocked --rpc-url "$rpc"
"$cast" send "$recipient" --value 0.1ether --from "$funder" --unlocked --rpc-url "$rpc"

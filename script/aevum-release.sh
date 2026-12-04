#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

rpc=https://rpc-test.qday.info
explorer=https://explorer-test.qday.info
token=0x456569838f1d43009A91ebA4263147Afd7233483
deadline=1797440400
cast=./.tools/foundry-v1.10.1/cast
forge=./.tools/foundry-v1.10.1/forge
export FOUNDRY_PROFILE=default

[[ $# == 4 ]] || { echo 'Penggunaan: bash script/aevum-release.sh inspect|verify|build ADDRESS DEPLOY_HASH ORGANIZER' >&2; exit 1; }
mode="$1"
market="$2"
hash="$3"
organizer="$4"
[[ "$market" =~ ^0x[[:xdigit:]]{40}$ && "$hash" =~ ^0x[[:xdigit:]]{64}$ && "$organizer" =~ ^0x[[:xdigit:]]{40}$ ]]
[[ "$("$cast" chain-id --rpc-url "$rpc")" == 44005 ]]
"$cast" receipt "$hash" --json --rpc-url "$rpc" |
  python3 -c 'import json,sys
r=json.load(sys.stdin)
assert int(r["status"],16)==1, "Deployment gagal"
assert r["contractAddress"].lower()==sys.argv[1].lower() and r["from"].lower()==sys.argv[2].lower(), "Receipt tidak cocok dengan alamat atau organizer"
print("Deployment sukses, blok",int(r["blockNumber"],16))' "$market" "$organizer"
actual_organizer="$("$cast" call "$market" 'organizer()(address)' --rpc-url "$rpc")"
actual_token="$("$cast" call "$market" 'paymentToken()(address)' --rpc-url "$rpc")"
actual_deadline="$("$cast" call "$market" 'transferDeadline()(uint64)' --rpc-url "$rpc" | awk '{print $1}')"
[[ "${actual_organizer,,}" == "${organizer,,}" && "${actual_token,,}" == "${token,,}" && "$actual_deadline" == "$deadline" ]]
[[ "$("$cast" call "$token" 'decimals()(uint8)' --rpc-url "$rpc")" == 6 ]]
printf 'Organizer %s | tUSD8 %s | Tenggat %s\n' "$actual_organizer" "$actual_token" "$actual_deadline"
printf 'Explorer %s/address/%s\n' "$explorer" "$market"

case "$mode" in
  inspect) ;;
  verify)
    creation="$("$forge" inspect src/TukarSlot.sol:TukarSlot bytecode)"
    constructor="$("$cast" abi-encode 'f(address,uint64)' "$token" "$deadline")"
    "$cast" tx "$hash" --json --rpc-url "$rpc" |
      python3 -c 'import json,sys
tx=json.load(sys.stdin)
assert tx.get("to") is None and tx["input"].lower() == sys.argv[1].lower(), "Bytecode atau argumen constructor tidak cocok dengan transaksi"
print("Creation bytecode dan argumen constructor cocok.")' "$creation${constructor#0x}"
    "$forge" verify-contract --chain-id 44005 --verifier blockscout --verifier-url "$explorer/api" \
      --compiler-version v0.8.30+commit.73712a01 --evm-version osaka --num-of-optimizations 200 \
      --guess-constructor-args --rpc-url "$rpc" --watch "$market" src/TukarSlot.sol:TukarSlot
    ;;
  build)
    curl -fsS --max-time 15 "$explorer/api/v2/addresses/$market" |
      python3 -c 'import json,sys; assert json.load(sys.stdin).get("is_verified") is True, "Explorer belum menampilkan source terverifikasi"'
    seat_id="$("$cast" keccak A-07)"
    "$cast" call "$market" 'getSeat(bytes32)((address,uint256,uint64,address,uint8))' "$seat_id" --rpc-url "$rpc" |
      python3 -c 'import re,sys
seat=sys.stdin.read().strip()
assert re.match(r"^\(0x[0-9a-fA-F]{40}, 2000000(?: |,)", seat), "A-07 belum terbit atau harganya tidak cocok"
print("A-07:",seat)'
    cd frontend
    VITE_NETWORK=aevum VITE_CHAIN_ID=44005 VITE_RPC_URL="$rpc" \
      VITE_MARKET_ADDRESS="$market" VITE_TOKEN_ADDRESS="$token" npm run build
    ;;
  *) echo 'Mode harus inspect, verify, atau build.' >&2; exit 1 ;;
esac

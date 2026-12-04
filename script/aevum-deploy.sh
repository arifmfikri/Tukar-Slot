#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

rpc=https://rpc-test.qday.info
token=0x456569838f1d43009A91ebA4263147Afd7233483
deadline=1797440400
target=src/TukarSlot.sol:TukarSlot
forge=./.tools/foundry-v1.10.1/forge
cast=./.tools/foundry-v1.10.1/cast
export FOUNDRY_PROFILE=default

fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $# -ge 1 ]] || fail "Penggunaan: bash script/aevum-deploy.sh smoke | plan DEPLOYER SELLER BUYER | deploy DEPLOYER SELLER BUYER NONCE --ledger | deploy DEPLOYER SELLER BUYER NONCE --keystore PATH"
mode="$1"
shift

[[ "$("$cast" chain-id --rpc-url "$rpc")" == 44005 ]] || fail 'RPC bukan Aevum chain 44005.'
[[ "$("$cast" code "$token" --rpc-url "$rpc")" != 0x ]] || fail 'Bytecode tUSD8 resmi tidak ditemukan.'
[[ "$("$cast" call "$token" 'decimals()(uint8)' --rpc-url "$rpc")" == 6 ]] || fail 'Desimal tUSD8 harus 6.'
[[ "$("$cast" call "$token" 'symbol()(string)' --rpc-url "$rpc")" == '"tUSD8"' ]] || fail 'Simbol kontrak pembayaran tidak cocok.'
date_utc="$(date -u -d "@$deadline" '+%Y-%m-%d %H:%M:%S UTC')"
date_wib="$(TZ=Asia/Jakarta date -d "@$deadline" '+%Y-%m-%d %H:%M:%S %Z')"
chain_time="$("$cast" block latest --field timestamp --rpc-url "$rpc")"
(( deadline > chain_time )) || fail 'Tenggat harus berada setelah timestamp chain.'
"$forge" build
code="$("$forge" inspect "$target" bytecode)"
printf 'Aevum chain 44005 | tUSD8 %s | 6 desimal\n' "$token"
printf 'Solidity 0.8.30 | EVM Osaka | optimizer 200 runs\n'
printf 'Tenggat %s | %s | %s\n' "$deadline" "$date_utc" "$date_wib"

if [[ "$mode" == smoke && $# == 0 ]]; then
  printf 'Simulasi bytecode tanpa akun terpilih, gas unit: '
  "$cast" estimate --rpc-url "$rpc" --create "$code" 'constructor(address,uint64)' "$token" "$deadline"
  exit
fi

[[ $# -ge 3 ]] || fail 'Gunakan alamat publik deployer, penjual, dan pembeli.'
deployer="$1"
seller="$2"
buyer="$3"
shift 3
for address in "$deployer" "$seller" "$buyer"; do
  [[ "$address" =~ ^0x[[:xdigit:]]{40}$ && "$address" != 0x0000000000000000000000000000000000000000 ]] ||
    fail 'Gunakan alamat publik Ethereum nonzero.'
done
[[ "${seller,,}" != "${buyer,,}" ]] || fail 'Penjual dan pembeli harus memakai akun berbeda.'
case "$mode" in
  plan) [[ $# == 0 ]] || fail 'Plan tidak menerima opsi penandatanganan.' ;;
  deploy)
    [[ $# -ge 2 ]] || fail 'Tentukan nonce yang ditinjau dan metode penandatanganan.'
    expected_nonce="$1"
    shift
    [[ "$expected_nonce" =~ ^(0|[1-9][0-9]*)$ ]] || fail 'Nonce harus berupa angka desimal.'
    if [[ "$1" == --ledger && $# == 1 ]]; then
      signer=(--ledger)
    elif [[ "$1" == --keystore && $# == 2 ]]; then
      signer=(--keystore "$2")
    else
      fail 'Tanda tangani secara lokal dengan Ledger atau keystore terenkripsi.'
    fi
    ;;
  *) fail 'Mode harus smoke, plan, atau deploy.' ;;
esac

nonce="$("$cast" nonce "$deployer" --block latest --rpc-url "$rpc")"
pending_nonce="$("$cast" nonce "$deployer" --block pending --rpc-url "$rpc")"
buyer_token="$("$cast" call "$token" 'balanceOf(address)(uint256)' "$buyer" --rpc-url "$rpc" | awk '{print $1}')"
deployer_gas="$("$cast" balance "$deployer" --rpc-url "$rpc")"
seller_gas="$("$cast" balance "$seller" --rpc-url "$rpc")"
buyer_gas="$("$cast" balance "$buyer" --rpc-url "$rpc")"
printf 'Organizer/deployer %s, %s wei tQDAY, nonce latest %s/pending %s\n' "$deployer" "$deployer_gas" "$nonce" "$pending_nonce"
printf 'Pemegang awal A-07 %s, %s wei tQDAY\n' "$seller" "$seller_gas"
printf 'Pembeli %s, %s wei tQDAY, %s unit tUSD8\n' "$buyer" "$buyer_gas" "$buyer_token"
printf 'Harga 2.000.000 unit tUSD8\n'
gas="$("$cast" estimate --from "$deployer" --rpc-url "$rpc" --create "$code" 'constructor(address,uint64)' "$token" "$deadline")"
gas_price="$("$cast" gas-price --rpc-url "$rpc")"
printf 'Estimasi gas deployment %s unit; harga gas saat ini %s wei per unit.\n' "$gas" "$gas_price"
python3 - "$gas" "$gas_price" "$deployer_gas" "$seller_gas" "$buyer_gas" "$buyer_token" "$mode" <<'PY'
import sys
gas, price, organizer, seller, buyer, tokens = map(int, sys.argv[1:7])
budget = gas * price
print(f'Perkiraan biaya dasar deployment: {budget} wei tQDAY.')
if organizer < budget or not seller or not buyer or tokens < 2_000_000:
    print('Isi saldo akun yang kurang melalui faucet resmi QDay sebelum demo.', file=sys.stderr)
    if sys.argv[7] == 'deploy':
        raise SystemExit(1)
PY

if [[ "$mode" == deploy ]]; then
  [[ "$nonce" == "$pending_nonce" && "$pending_nonce" == "$expected_nonce" ]] ||
    fail 'Nonce berubah atau ada transaksi pending. Periksa receipt/nonce dan tinjau ulang rencana.'
  printf 'Konfirmasi Aevum 44005, organizer %s, tenggat %s, nonce %s. Ketik DEPLOY: ' "$deployer" "$deadline" "$nonce"
  read -r answer
  [[ "$answer" == DEPLOY ]] || fail 'Deployment dibatalkan.'
  "$forge" create "$target" --rpc-url "$rpc" --chain-id 44005 --from "$deployer" --nonce "$nonce" --value 0 \
    --broadcast "${signer[@]}" --constructor-args "$token" "$deadline"
fi

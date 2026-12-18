#!/usr/bin/env bash
# Scrub circuits build: compile + trusted setup + export keys/verifier.
#
# Trusted setup disclosure (hackathon-grade, NOT production):
#   - Powers of tau: power 13 (8192 constraints max; reserves needs 2199,
#     position needs 1188), generated locally by this script.
#   - Exactly ONE contribution to the ptau and ONE contribution to each
#     circuit-specific zkey, both made by whoever runs this script on
#     their build machine, with entropy drawn from /dev/urandom at build
#     time. There is no multi-party ceremony. If that one contributor
#     kept their toxic waste, they could forge proofs. Fine for a
#     hackathon testnet demo with test keys; never use for real funds.
#
# Re-running reuses build/pot13_final.ptau and the *_final.zkey files if
# they already exist (so the committed verification keys / Solidity
# verifier stay in sync with the proving keys). Set FORCE_SETUP=1 to
# redo the whole setup from scratch (new keys, new verifier).
set -euo pipefail
cd "$(dirname "$0")"

CIRCOM="${CIRCOM:-$HOME/.local/bin/circom}"
if [ ! -x "$CIRCOM" ]; then CIRCOM="$(command -v circom)"; fi
SNARKJS="./node_modules/.bin/snarkjs"
mkdir -p build reserves position

echo "== compile reserves.circom =="
"$CIRCOM" reserves.circom --r1cs --wasm --sym -l node_modules -o build
echo "== compile position.circom =="
"$CIRCOM" position.circom --r1cs --wasm --sym -l node_modules -o build

"$SNARKJS" r1cs info build/reserves.r1cs
"$SNARKJS" r1cs info build/position.r1cs

entropy() { head -c 64 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

if [ "${FORCE_SETUP:-0}" = "1" ] || [ ! -f build/pot13_final.ptau ]; then
  echo "== powers of tau (bn128, power 13), single local contribution =="
  "$SNARKJS" powersoftau new bn128 13 build/pot13_0000.ptau -v
  "$SNARKJS" powersoftau contribute build/pot13_0000.ptau build/pot13_0001.ptau \
    --name="Scrub build machine (single hackathon contribution)" -e="$(entropy)" -v
  "$SNARKJS" powersoftau prepare phase2 build/pot13_0001.ptau build/pot13_final.ptau -v
  "$SNARKJS" powersoftau verify build/pot13_final.ptau
else
  echo "== reusing existing build/pot13_final.ptau (FORCE_SETUP=1 to redo) =="
fi

for name in reserves position; do
  if [ "${FORCE_SETUP:-0}" = "1" ] || [ ! -f "build/${name}_final.zkey" ]; then
    echo "== groth16 setup: $name (single local contribution) =="
    "$SNARKJS" groth16 setup "build/${name}.r1cs" build/pot13_final.ptau "build/${name}_0000.zkey"
    "$SNARKJS" zkey contribute "build/${name}_0000.zkey" "build/${name}_final.zkey" \
      --name="Scrub build machine (single hackathon contribution)" -e="$(entropy)" -v
    "$SNARKJS" zkey verify "build/${name}.r1cs" build/pot13_final.ptau "build/${name}_final.zkey"
  else
    echo "== reusing existing build/${name}_final.zkey (FORCE_SETUP=1 to redo) =="
  fi
  "$SNARKJS" zkey export verificationkey "build/${name}_final.zkey" "${name}/verification_key.json"
  echo "wrote ${name}/verification_key.json"
done

echo "== export Solidity verifier for position =="
"$SNARKJS" zkey export solidityverifier build/position_final.zkey position/PositionVerifier.sol
echo "wrote position/PositionVerifier.sol"

echo "== artifact sizes =="
du -h build/*.ptau build/*.zkey build/*.r1cs build/*_js/*.wasm reserves/verification_key.json position/verification_key.json position/PositionVerifier.sol
echo "BUILD OK"

# Groth16 phase-2 contribution transcript (21 Dec 2026)

Three sequential `snarkjs zkey contribute` rounds were run on each circuit
(reserves, position) on top of the previous final zkey, by contributors
named contributor-1/2/3-not-independent. Contributors are NOT independent
(same operator/machine) and there is no audit. This improves on a single
contribution only if at least one contributor's entropy was honest and
destroyed, which cannot be verified here.

Verified after contribution: `snarkjs zkey verify <circuit>.r1cs
pot13_final.ptau <circuit>_final.zkey` -> ZKey Ok! for both circuits.

- reserves_final.zkey sha256 8f6e62a4c75ccc07c99a272bcbad625bdd603715e6a4bf19e681efad8d43dcb0
- position_final.zkey sha256 ada7a2100242b87c7a94350f6654a879c7c2d2a8c9fe142a7897e9f0a3ef2022
- reserves verification_key.json sha256 91b4a70f372d6699b5c18fa0e0a7945a6af0e0dcf7928e7cd7f689de5d6c753b
- position verification_key.json sha256 092e5059a8591059658a1174a2bb8953a480c977a3d062a833dfeb7fd144b0c1

# Groth16 phase-2 contribution transcript (reserves updated 27 Dec 2026)

Three sequential `snarkjs zkey contribute` rounds were run on each circuit.
The reserves circuit was rebuilt 27 Dec 2026 with the proved attestation
total cap (`max_total_amount <= liabilities`) and three fresh contributions;
the position circuit contributions date from 21 Dec 2026. Contributors were
not independent (same operator/machine). This improves on a single
contribution only if at least one contributor's entropy was honest and
destroyed, which cannot be verified here.

Verified after contribution: `snarkjs zkey verify <circuit>.r1cs
pot13_final.ptau <circuit>_final.zkey` -> ZKey Ok! for both circuits.

- reserves_final.zkey sha256 4df9e3a22be31e64aa29a8c92e35ab1143d51df5ee619115d5ffeff4c9ab3fcb
- position_final.zkey sha256 ada7a2100242b87c7a94350f6654a879c7c2d2a8c9fe142a7897e9f0a3ef2022
- reserves verification_key.json sha256 1d14e5e082c9109c4b6fa3883e2083540d4899c1954b49b7067e7ade8c42302b
- position verification_key.json sha256 092e5059a8591059658a1174a2bb8953a480c977a3d062a833dfeb7fd144b0c1

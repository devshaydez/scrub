pragma circom 2.0.0;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";

// Scrub reserves circuit (Groth16 / BN254).
//
// Private: balances[8], liabilities, salt
// Public:  epoch, min_ratio_bps, max_total_amount
// Output:  commitment = Poseidon(balances[0..7], liabilities, epoch,
//          max_total_amount, salt)
//
// max_total_amount is the total USDC (7-decimal stroops) one attestation
// may ever route. The circuit proves max_total_amount <= liabilities, so
// an attestation cannot authorize more outflow in aggregate than the
// liabilities its reserves cover, however many routes split it up.
//
// Proves sum(balances) * 10000 >= liabilities * min_ratio_bps,
// i.e. reserves cover liabilities at at least min_ratio_bps / 100 percent
// (10000 bps = 100%, 15000 bps = 150%), without revealing the balances.
//
// Soundness of the inequality (see README for the full argument):
//   every balance and liabilities is < 2^64 (Num2Bits(64)),
//   min_ratio_bps <= 20000 < 2^15,
//   sum(balances) <= 8 * (2^64 - 1) < 2^67,
//   LHS = sum * 10000          < 2^67 * 2^13.29 < 2^81,
//   RHS = liabilities * ratio  < 2^64 * 2^14.29 < 2^79.
// We decompose diff = LHS - RHS with Num2Bits(81). If diff >= 0 then
// diff < 2^81 and the decomposition exists. If diff < 0 then as a BN254
// field element diff = p - |diff| with |diff| < 2^79, which lies in
// (p - 2^79, p) and cannot equal any 81-bit value (p ~ 2^254), so no
// witness exists. No comparator template is used, so there is no
// comparator bit-width truncation to get wrong.
template Reserves() {
    signal input balances[8];
    signal input liabilities;
    signal input salt;
    signal input epoch;
    signal input min_ratio_bps;
    signal input max_total_amount;
    signal output commitment;

    // Range checks: 64 bits for every balance and for liabilities.
    component balanceBits[8];
    for (var i = 0; i < 8; i++) {
        balanceBits[i] = Num2Bits(64);
        balanceBits[i].in <== balances[i];
    }
    component liabilitiesBits = Num2Bits(64);
    liabilitiesBits.in <== liabilities;

    // Attestation total cap: range-checked and proved no greater than
    // liabilities via a 64-bit decomposition of the difference (same
    // soundness argument as the coverage inequality below).
    component capBits = Num2Bits(64);
    capBits.in <== max_total_amount;
    component capHeadroomBits = Num2Bits(64);
    capHeadroomBits.in <== liabilities - max_total_amount;

    // epoch is a public counter; bound it to 64 bits.
    component epochBits = Num2Bits(64);
    epochBits.in <== epoch;

    // min_ratio_bps <= 20000 (200%). LessEqThan(15) is sound here because
    // both operands are first range-checked / constant below 2^15:
    // min_ratio_bps via Num2Bits(15), 20000 < 32768 = 2^15.
    component ratioBits = Num2Bits(15);
    ratioBits.in <== min_ratio_bps;
    component ratioBound = LessEqThan(15);
    ratioBound.in[0] <== min_ratio_bps;
    ratioBound.in[1] <== 20000;
    ratioBound.out === 1;

    // Coverage inequality via 81-bit decomposition of the difference.
    signal sumBalances;
    sumBalances <== balances[0] + balances[1] + balances[2] + balances[3]
                  + balances[4] + balances[5] + balances[6] + balances[7];

    signal diff;
    diff <== sumBalances * 10000 - liabilities * min_ratio_bps;

    component diffBits = Num2Bits(81);
    diffBits.in <== diff;

    // Commitment binds balances, liabilities, epoch, cap and salt.
    component poseidon = Poseidon(12);
    for (var i = 0; i < 8; i++) {
        poseidon.inputs[i] <== balances[i];
    }
    poseidon.inputs[8] <== liabilities;
    poseidon.inputs[9] <== epoch;
    poseidon.inputs[10] <== max_total_amount;
    poseidon.inputs[11] <== salt;
    commitment <== poseidon.out;
}

component main {public [epoch, min_ratio_bps, max_total_amount]} = Reserves();

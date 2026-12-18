pragma circom 2.0.0;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";

// Scrub position circuit (Groth16 / BN254).
//
// Private: secret, salt
// Public:  amount, recipient (field element, e.g. hash/encoding of the
//          destination address agreed with the vault)
// Outputs: commitment = Poseidon(secret, amount, salt)
//          nullifier  = Poseidon(secret, 999983)
//
// A withdrawal proof reveals the nullifier (so the vault can reject a
// second spend of the same secret) and the commitment (so the vault can
// check it against the committed position), while `recipient` and
// `amount` are public inputs bound into the proof: a proof made for one
// recipient/amount cannot be replayed to pay another.
template Position() {
    signal input secret;
    signal input salt;
    signal input amount;
    signal input recipient;
    signal output commitment;
    signal output nullifier;

    // amount is a 64-bit quantity.
    component amountBits = Num2Bits(64);
    amountBits.in <== amount;

    component commitmentHash = Poseidon(3);
    commitmentHash.inputs[0] <== secret;
    commitmentHash.inputs[1] <== amount;
    commitmentHash.inputs[2] <== salt;
    commitment <== commitmentHash.out;

    component nullifierHash = Poseidon(2);
    nullifierHash.inputs[0] <== secret;
    nullifierHash.inputs[1] <== 999983;
    nullifier <== nullifierHash.out;

    // Bind `recipient` into the proof. recipient is otherwise unused by
    // the two hashes above, so without this constraint the compiler
    // could optimise the public input out of the R1CS and a proof could
    // be replayed to a different recipient. Squaring it creates a real
    // quadratic constraint containing the recipient signal (the same
    // pattern Tornado Cash uses for its recipient/relayer inputs).
    // The test suite proves this works: tampering with the recipient
    // public signal makes snarkjs verification fail.
    signal recipientSquare;
    recipientSquare <== recipient * recipient;
}

component main {public [amount, recipient]} = Position();

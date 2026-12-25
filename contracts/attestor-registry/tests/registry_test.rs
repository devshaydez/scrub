use scrub_attestor_registry::{AttestorRegistry, AttestorRegistryClient, InitialAttestor};
use scrub_common::ScrubError;
use soroban_sdk::testutils::Ledger as _;
use soroban_sdk::{testutils::Address as _, Address, BytesN, Env};
fn hex_decode(s: &str) -> std::vec::Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn pk(env: &Env, key: &str) -> BytesN<1952> {
    let mut arr = [0u8; 1952];
    fixture(env, key).copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}
fn sig(env: &Env, key: &str) -> BytesN<3309> {
    let mut arr = [0u8; 3309];
    fixture(env, key).copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}
fn setup_registry(env: &Env) -> AttestorRegistryClient<'_> {
    env.mock_all_auths();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let admin = Address::generate(env);
    let guardian = Address::generate(env);
    let initial = soroban_sdk::vec![
        env,
        InitialAttestor {
            attestor_id: 1,
            public_key: pk(env, "attestor_pk"),
            possession_sig: sig(env, "possession_sig"),
        },
    ];
    let id = env.register(AttestorRegistry, (&admin, &guardian, &172_800u64, &initial));
    AttestorRegistryClient::new(env, &id)
}
fn fixture(env: &Env, key: &str) -> soroban_sdk::Bytes {
    let raw = include_str!("../../router/tests/router_fixture.json");
    let start = raw.find(&format!("\"{}\": \"", key)).unwrap() + key.len() + 5;
    let end = raw[start..].find('"').unwrap() + start;
    soroban_sdk::Bytes::from_slice(env, &hex_decode(&raw[start..end]))
}
#[test]
fn initial_add_rotate_deactivate_and_guardian_veto() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| li.timestamp = 1_700_000_000);
    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let mut pk_arr = [0u8; 1952];
    fixture(&env, "attestor_pk").copy_into_slice(&mut pk_arr);
    let pk1 = BytesN::from_array(&env, &pk_arr);
    let mut sig_arr = [0u8; 3309];
    fixture(&env, "possession_sig").copy_into_slice(&mut sig_arr);
    let possession = BytesN::from_array(&env, &sig_arr);
    let pk2 = BytesN::from_array(&env, &[2u8; 1952]);
    let initial = soroban_sdk::vec![
        &env,
        InitialAttestor {
            attestor_id: 1,
            public_key: pk1.clone(),
            possession_sig: possession.clone(),
        },
    ];
    let id = env.register(AttestorRegistry, (&admin, &guardian, &172_800u64, &initial));
    let client = AttestorRegistryClient::new(&env, &id);
    assert!(client.is_active(&1, &pk1));
    assert!(!client.is_active(&1, &pk2));
    // Rotation is timelocked: propose, too early, veto, wait, execute fails.
    let change = client.propose_rotate_key(&1, &pk1, &possession);
    assert_eq!(
        client.try_execute_admin_change(&change),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    client.veto_admin_change(&change);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    assert_eq!(
        client.try_execute_admin_change(&change),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    assert!(client.is_active(&1, &pk1));
    // Deactivation is tightening: instant.
    client.deactivate(&1);
    assert!(!client.is_active(&1, &pk1));
}

#[test]
#[should_panic]
fn constructor_duplicate_attestor_id_panics() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let entry = InitialAttestor {
        attestor_id: 1,
        public_key: pk(&env, "attestor_pk"),
        possession_sig: sig(&env, "possession_sig"),
    };
    let initial = soroban_sdk::vec![&env, entry.clone(), entry];
    env.register(AttestorRegistry, (&admin, &guardian, &172_800u64, &initial));
}

#[test]
fn propose_add_existing_attestor_rejected() {
    let env = Env::default();
    let client = setup_registry(&env);
    // Id 1 is registered: adding it again must not overwrite its key.
    assert_eq!(
        client.try_propose_add_attestor(&1, &pk(&env, "attestor_pk"), &sig(&env, "possession_sig")),
        Err(Ok(ScrubError::AttestorExists))
    );
    assert!(client.is_active(&1, &pk(&env, "attestor_pk")));
}

#[test]
fn execute_add_twice_second_rejected_attestor_exists() {
    let env = Env::default();
    let client = setup_registry(&env);
    // Two pending adds for the same new id both pass proposal; only the
    // first may execute, the second fails instead of overwriting.
    let first = client.propose_add_attestor(
        &2,
        &pk(&env, "attestor2_pk"),
        &sig(&env, "attestor2_possession_sig"),
    );
    let second = client.propose_add_attestor(
        &2,
        &pk(&env, "attestor2_pk"),
        &sig(&env, "attestor2_possession_sig"),
    );
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    client.execute_admin_change(&first);
    assert!(client.is_active(&2, &pk(&env, "attestor2_pk")));
    assert_eq!(
        client.try_execute_admin_change(&second),
        Err(Ok(ScrubError::AttestorExists))
    );
    // The conflicting proposal stays pending for veto/cancellation.
    assert!(client.get_admin_change(&second).is_some());
    client.veto_admin_change(&second);
    assert!(client.get_admin_change(&second).is_none());
}

#[test]
fn propose_rotate_unknown_attestor_rejected() {
    let env = Env::default();
    let client = setup_registry(&env);
    // Unknown id uses AttestorInactive (#1); checked before possession,
    // so the id-1 possession signature is never verified here.
    assert_eq!(
        client.try_propose_rotate_key(&99, &pk(&env, "attestor_pk"), &sig(&env, "possession_sig")),
        Err(Ok(ScrubError::AttestorInactive))
    );
}

#[test]
fn rotate_deactivated_attestor_does_not_reactivate() {
    let env = Env::default();
    let client = setup_registry(&env);
    client.deactivate(&1);
    let change =
        client.propose_rotate_key(&1, &pk(&env, "attestor_pk"), &sig(&env, "possession_sig"));
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    client.execute_admin_change(&change);
    assert!(!client.is_active(&1, &pk(&env, "attestor_pk")));
    assert_eq!(client.get_attestor(&1).unwrap().version, 2);
}

#[test]
fn admin_rotation_two_step_accept() {
    let env = Env::default();
    let client = setup_registry(&env);
    assert_eq!(client.pending_admin(), None);
    assert_eq!(
        client.try_accept_admin(),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
    let new_admin = Address::generate(&env);
    let id = client.propose_admin_rotation(&new_admin);
    assert_eq!(
        client.try_execute_admin_change(&id),
        Err(Ok(ScrubError::AdminChangeTooEarly))
    );
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    client.execute_admin_change(&id);
    assert_eq!(client.pending_admin(), Some(new_admin.clone()));
    client.accept_admin();
    assert_eq!(client.pending_admin(), None);
    assert_eq!(
        client.try_accept_admin(),
        Err(Ok(ScrubError::AdminChangeNotFound))
    );
}

#[test]
#[should_panic]
fn accept_admin_without_pending_auth_traps() {
    let env = Env::default();
    let client = setup_registry(&env);
    let new_admin = Address::generate(&env);
    let id = client.propose_admin_rotation(&new_admin);
    env.ledger().with_mut(|li| li.timestamp += 172_801);
    client.execute_admin_change(&id);
    env.set_auths(&[]);
    client.accept_admin();
}

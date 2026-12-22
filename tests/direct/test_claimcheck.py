"""Direct (in-memory) tests for ClaimCheck.

Web fetches and LLM verdicts are mocked; consensus itself is exercised
by the Studionet integration evidence, not here.
"""
import time

import pytest

CONTRACT = "contracts/claimcheck.py"
CLAIM = "Free to use in documents without permission or any fee."


@pytest.fixture
def clock(monkeypatch):
    state = {"now": 1_800_000_000}
    monkeypatch.setattr(time, "time", lambda: state["now"])
    return state


def deploy(vm, direct_deploy, owner):
    vm.sender = owner
    vm.value = 0
    return direct_deploy(CONTRACT)


def open_claim(vm, check, owner, interval=0):
    vm.sender = owner
    vm.value = 0
    return check.register_claim(
        "Example Domain", CLAIM,
        "https://example.com/", "https://example.org/", interval,
    )


def mock_verdict(vm, verdict):
    vm.clear_mocks()
    vm.mock_web("example\\.(com|org)", {"status": 200, "body": "spec page"})
    vm.mock_llm(
        "product-claim fact-check judge",
        '{"verdict": "%s", "reason": "mocked"}' % verdict,
    )


def test_supported_keeps_claim_active(
    direct_vm, direct_deploy, direct_alice, direct_bob, clock
):
    check = deploy(direct_vm, direct_deploy, direct_alice)
    cid = open_claim(direct_vm, check, direct_alice)
    direct_vm.sender = direct_bob  # anyone may verify
    mock_verdict(direct_vm, "SUPPORTED")
    assert check.verify_claim(cid) == "SUPPORTED"
    claim = check.get_claim(cid)
    assert claim["status"] == "ACTIVE"
    assert claim["checks"] == 1
    assert check.get_check(0)["verdict"] == "SUPPORTED"


def test_false_flags_then_owner_revises_claim(
    direct_vm, direct_deploy, direct_alice, direct_bob, clock
):
    check = deploy(direct_vm, direct_deploy, direct_alice)
    cid = open_claim(direct_vm, check, direct_alice)
    direct_vm.sender = direct_bob
    mock_verdict(direct_vm, "FALSE")
    assert check.verify_claim(cid) == "FALSE"
    assert check.get_claim(cid)["status"] == "FLAGGED"
    # non-owner cannot revise; owner cannot pause the flag away
    with pytest.raises(Exception):
        check.revise_claim(cid, "Use requires permission and a fee.")
    direct_vm.sender = direct_alice
    with pytest.raises(Exception):
        check.set_paused(cid, True)
    assert check.revise_claim(
        cid, "Use requires permission and a fee.") == "ACTIVE"
    claim = check.get_claim(cid)
    assert claim["claim_version"] == 2
    assert claim["false_flags"] == 1


def test_partial_and_unreachable_do_not_flag(
    direct_vm, direct_deploy, direct_alice, direct_bob, clock
):
    check = deploy(direct_vm, direct_deploy, direct_alice)
    cid = open_claim(direct_vm, check, direct_alice)
    direct_vm.sender = direct_bob
    mock_verdict(direct_vm, "PARTIAL")
    assert check.verify_claim(cid) == "PARTIAL"
    assert check.get_claim(cid)["status"] == "ACTIVE"
    mock_verdict(direct_vm, "UNREACHABLE")
    assert check.verify_claim(cid) == "UNREACHABLE"
    assert check.get_claim(cid)["status"] == "ACTIVE"


def test_cooldown_pause_and_retire_guards(
    direct_vm, direct_deploy, direct_alice, direct_bob, clock
):
    check = deploy(direct_vm, direct_deploy, direct_alice)
    cid = open_claim(direct_vm, check, direct_alice, interval=3600)
    direct_vm.sender = direct_bob
    mock_verdict(direct_vm, "SUPPORTED")
    assert check.verify_claim(cid) == "SUPPORTED"
    with pytest.raises(Exception):  # cooldown has not elapsed
        check.verify_claim(cid)
    clock["now"] += 3601
    direct_vm.sender = direct_alice
    assert check.set_paused(cid, True) == "PAUSED"
    direct_vm.sender = direct_bob
    with pytest.raises(Exception):  # paused claims cannot be verified
        check.verify_claim(cid)
    direct_vm.sender = direct_alice
    assert check.retire_claim(cid) == "RETIRED"
    direct_vm.sender = direct_bob
    with pytest.raises(Exception):  # retired is terminal
        check.verify_claim(cid)

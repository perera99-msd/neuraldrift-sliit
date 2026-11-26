"""Consistency checks between KB docs, config.py, and models.py."""

import re
from pathlib import Path

import pytest

from project.config import get_settings
from project.erp.database import Base
from project.erp import models as m

KB = Path(__file__).resolve().parents[1] / "kb_docs"
FILES = ["workflow_rules.md", "data_dictionary.md", "user_manual.md", "faqs.md"]


def read(name: str) -> str:
    return (KB / name).read_text(encoding="utf-8")


@pytest.mark.parametrize("name", FILES)
def test_docs_exist_and_nonempty(name):
    assert len(read(name).strip()) > 500


def test_all_12_tables_documented():
    tables = sorted(Base.metadata.tables)  # importing models registers them
    assert len(tables) == 14
    dd = read("data_dictionary.md")
    for t in tables:
        assert f"## Table: {t}" in dd, t


def test_enums_documented():
    text = read("data_dictionary.md")
    for enum in (m.EmployeeRole, m.PurchaseOrderStatus, m.MovementType, m.AgentCaseStatus, m.ApprovalStatus):
        for member in enum:
            assert f"`{member.value}`" in text, member.value


def test_numbers_match_config():
    s = get_settings()
    wr = read("workflow_rules.md")
    assert s.GRN_OVER_RECEIPT_TOLERANCE_PCT == 5.0 and "5%" in wr and "max_allowed = ordered_qty × 1.05" in wr
    assert s.DISCOUNT_POLICY_MAX_PCT == 10.0 and "10%" in wr
    assert s.PO_APPROVAL_COST_THRESHOLD == 1000.0 and "$1,000" in wr
    assert s.CONFIDENCE_APPROVAL_THRESHOLD == 0.75 and "0.75" in wr
    assert (s.AGENT_STEP_TIMEOUT_SEC, s.AGENT_MAX_RETRIES, s.AGENT_MAX_STEPS) == (20, 2, 8)
    assert "20 seconds" in wr and "8 steps" in wr


def test_faq_count_and_required_topics():
    faq = read("faqs.md")
    questions = re.findall(r"^### Q\d+\.", faq, re.M)
    assert 10 <= len(questions) <= 12
    for topic in ("GRN", "PENDING_APPROVAL", "discount", "reorder", "Permission Denied",
                  "approve or reject", "times out", "night-time", "DRAFT or CLOSED", "unauthorized"):
        assert topic.lower() in faq.lower(), topic

import pandas as pd

import app


def test_generate_demo_data_is_reproducible():
    first = app.generate_demo_data()
    second = app.generate_demo_data()
    pd.testing.assert_frame_equal(first, second)


def test_generated_data_has_expected_columns_and_values():
    data = app.generate_demo_data()
    required = {
        "month",
        "subdistrict",
        "facility",
        "antenatal_visits",
        "deliveries",
        "high_risk_deliveries",
        "anc_coverage_pct",
        "skilled_birth_pct",
        "postpartum_visit_pct",
        "maternal_complications",
    }
    assert set(data.columns) == required
    assert len(data) > 100
    assert data["deliveries"].ge(1).all()
    assert data["high_risk_deliveries"].le(data["deliveries"]).all()


def test_decision_support_returns_prompts():
    data = app.prepare_data(app.generate_demo_data())
    prompts = app.decision_support(data)
    assert prompts
    assert all(len(prompt) == 3 for prompt in prompts)

from pathlib import Path

import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st


DATA_PATH = Path(__file__).with_name("maternal_health_demo.csv")

SUBDISTRICTS = [
    "Tshwane 1",
    "Tshwane 2",
    "Tshwane 3",
    "Tshwane 4",
    "Tshwane 5",
    "Tshwane 6",
    "Tshwane 7",
]

FACILITIES = {
    "Tshwane 1": ["Kalafong Hospital", "Pretoria West Clinic"],
    "Tshwane 2": ["Tshwane District Hospital", "Ga-Rankuwa Clinic"],
    "Tshwane 3": ["Steve Biko Academic Hospital", "Mamelodi East Clinic"],
    "Tshwane 4": ["Odi District Hospital", "Stanza Bopape Clinic"],
    "Tshwane 5": ["Bronkhorstspruit Hospital", "Refilwe Clinic"],
    "Tshwane 6": ["Weskoppies Hospital", "Shoshanguve Clinic"],
    "Tshwane 7": ["Mamelodi Regional Hospital", "Soshanguve South Clinic"],
}


@st.cache_data
def generate_demo_data() -> pd.DataFrame:
    """Create a reproducible synthetic dataset for the prototype."""
    rng = np.random.default_rng(2026)
    rows = []

    for month_index, date in enumerate(pd.date_range("2024-01-01", "2025-12-01", freq="MS")):
        seasonal = 0.15 * np.sin(month_index / 2.4)
        for subdistrict_index, subdistrict in enumerate(SUBDISTRICTS):
            for facility in FACILITIES[subdistrict]:
                base_anc = 220 + subdistrict_index * 8
                antenatal_visits = int(base_anc * (1 + seasonal) + rng.normal(0, 12))
                facility_factor = 1.0 if "Hospital" in facility else 0.72
                deliveries = max(int(antenatal_visits * 0.31 * facility_factor), 1)
                risk = np.clip(
                    0.14
                    + subdistrict_index * 0.008
                    + 0.025 * np.sin(month_index / 3)
                    + rng.normal(0, 0.012),
                    0.08,
                    0.28,
                )
                high_risk = int(deliveries * risk)
                anc_coverage = np.clip(
                    82 - subdistrict_index * 0.8 + 1.2 * np.sin(month_index / 4) + rng.normal(0, 2),
                    68,
                    96,
                )
                skilled_birth = np.clip(
                    91 - subdistrict_index * 0.5 + rng.normal(0, 1.8),
                    82,
                    99,
                )
                postpartum_visit = np.clip(
                    64 - subdistrict_index * 1.1 + rng.normal(0, 3),
                    48,
                    82,
                )
                rows.append(
                    {
                        "month": date,
                        "subdistrict": subdistrict,
                        "facility": facility,
                        "antenatal_visits": antenatal_visits,
                        "deliveries": deliveries,
                        "high_risk_deliveries": high_risk,
                        "anc_coverage_pct": round(anc_coverage, 1),
                        "skilled_birth_pct": round(skilled_birth, 1),
                        "postpartum_visit_pct": round(postpartum_visit, 1),
                        "maternal_complications": int(deliveries * risk * rng.uniform(0.35, 0.55)),
                    }
                )
    return pd.DataFrame(rows)


def load_data() -> pd.DataFrame:
    if DATA_PATH.exists():
        df = pd.read_csv(DATA_PATH, parse_dates=["month"])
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
        if required.issubset(df.columns):
            return df
    return generate_demo_data()


@st.cache_data
def prepare_data(df: pd.DataFrame) -> pd.DataFrame:
    data = df.copy()
    data["year"] = data["month"].dt.year
    data["month_label"] = data["month"].dt.strftime("%b %Y")
    data["high_risk_pct"] = np.where(
        data["deliveries"] > 0,
        data["high_risk_deliveries"] / data["deliveries"] * 100,
        0,
    )
    return data


def decision_support(filtered: pd.DataFrame) -> list[tuple[str, str, str]]:
    """Descriptive, rule-based prompts; not a clinical prediction model."""
    outputs = []
    if filtered.empty:
        return outputs

    latest_month = filtered["month"].max()
    latest = filtered[filtered["month"] == latest_month]
    if latest.empty:
        return outputs

    anc = latest["anc_coverage_pct"].mean()
    pnc = latest["postpartum_visit_pct"].mean()
    skilled = latest["skilled_birth_pct"].mean()

    if anc < 80:
        outputs.append(("Prioritize antenatal outreach", "ANC coverage is below 80%.", "Operational"))
    else:
        outputs.append(("Maintain antenatal access", "ANC coverage is at or above 80%.", "Positive"))

    if pnc < 60:
        outputs.append(("Strengthen postpartum follow-up", "Postpartum visit coverage is below 60%.", "Operational"))
    else:
        outputs.append(("Sustain postpartum follow-up", "Postpartum visit coverage is at or above 60%.", "Positive"))

    if skilled < 90:
        outputs.append(("Review birth referral pathways", "Skilled birth coverage is below 90%.", "Operational"))
    else:
        outputs.append(("Review referral pathways routinely", "Skilled birth coverage is at or above 90%.", "Positive"))

    risk = latest["high_risk_pct"].mean()
    if risk >= 18:
        outputs.append(("Consider additional clinical review", "High-risk proportion is elevated.", "Review"))
    return outputs


st.set_page_config(
    page_title="Maternal AI | Tshwane",
    page_icon="M",
    layout="wide",
    initial_sidebar_state="expanded",
)

df = prepare_data(load_data())

st.markdown(
    """
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=DM+Serif+Display&display=swap');
    :html, body, [class*="css"] { font-family: 'Inter', sans-serif; }
    .block-container { max-width: 1440px; padding-top: 2rem; padding-bottom: 3rem; }
    [data-testid="stSidebar"] { background: #f7f8f6; border-right: 1px solid #e5e8e2; }
    [data-testid="stMetric"] { background: #ffffff; border: 1px solid #e7eae4; border-radius: 14px; padding: 18px 16px; }
    [data-testid="stMetricLabel"] { color: #647168; font-size: 0.82rem; }
    [data-testid="stMetricValue"] { color: #183a32; font-size: 1.65rem; }
    h1, h2, h3 { color: #183a32; }
    .title { font-family: 'DM Serif Display', serif; font-size: 2.25rem; letter-spacing: -0.02em; margin-bottom: 0.15rem; }
    .subtitle { color: #67766f; margin-bottom: 1.4rem; }
    .demo-badge { display: inline-block; background: #eef4ef; color: #355d4e; border-radius: 999px; padding: 5px 10px; font-size: 0.76rem; font-weight: 700; }
    .decision-card { background: #fff; border: 1px solid #e5e9e3; border-left: 4px solid #b7c6b7; border-radius: 10px; padding: 12px 14px; margin-bottom: 8px; }
    .decision-card strong { color: #2c4a40; }
    </style>
    """,
    unsafe_allow_html=True,
)

with st.sidebar:
    st.markdown("### Maternal AI")
    st.caption("Tshwane Health District")
    st.divider()

    subdistricts = st.multiselect(
        "Subdistrict",
        options=sorted(df["subdistrict"].unique()),
        default=sorted(df["subdistrict"].unique()),
    )
    available_facilities = sorted(
        df[df["subdistrict"].isin(subdistricts)]["facility"].unique()
    )
    facilities = st.multiselect(
        "Facility",
        options=available_facilities,
        default=available_facilities,
    )

    min_month = df["month"].min().date()
    max_month = df["month"].max().date()
    date_range = st.date_input(
        "Reporting period",
        value=(min_month, max_month),
        min_value=min_month,
        max_value=max_month,
    )

    st.divider()
    st.caption("Prototype data")
    st.write("Synthetic • 2024–2025")
    if st.button("Reset filters", use_container_width=True):
        st.rerun()

if len(date_range) == 2:
    start_date, end_date = date_range
else:
    start_date, end_date = min_month, max_month

filtered = df[
    df["subdistrict"].isin(subdistricts)
    & df["facility"].isin(facilities)
    & (df["month"].dt.date >= start_date)
    & (df["month"].dt.date <= end_date)
].copy()

header_left, header_right = st.columns([4, 1])
with header_left:
    st.markdown('<div class="title">Maternal health overview</div>', unsafe_allow_html=True)
    st.markdown('<div class="subtitle">Tshwane Health District, Gauteng Province</div>', unsafe_allow_html=True)
with header_right:
    st.markdown('<div style="text-align:right"><span class="demo-badge">DEMO · SYNTHETIC DATA</span></div>', unsafe_allow_html=True)

if filtered.empty:
    st.warning("No records match the selected filters.")
    st.stop()

total_visits = int(filtered["antenatal_visits"].sum())
total_deliveries = int(filtered["deliveries"].sum())
anc_coverage = filtered["anc_coverage_pct"].mean()
skilled_birth = filtered["skilled_birth_pct"].mean()
postpartum = filtered["postpartum_visit_pct"].mean()

kpi1, kpi2, kpi3, kpi4 = st.columns(4)
kpi1.metric("Antenatal visits", f"{total_visits:,}", "Selected period")
kpi2.metric("Facility deliveries", f"{total_deliveries:,}", "Selected period")
kpi3.metric("ANC coverage", f"{anc_coverage:.1f}%")
kpi4.metric("Skilled birth coverage", f"{skilled_birth:.1f}%")

st.caption("Postpartum follow-up: " + f"{postpartum:.1f}%")
st.divider()

trend = (
    filtered.groupby(["month", "subdistrict"], as_index=False)
    .agg({"anc_coverage_pct": "mean", "skilled_birth_pct": "mean", "postpartum_visit_pct": "mean"})
)
trend["month_label"] = trend["month"].dt.strftime("%b %Y")

left, right = st.columns([2, 1], gap="large")
with left:
    st.subheader("Coverage trends")
    trend_long = trend.melt(
        id_vars=["month", "month_label", "subdistrict"],
        value_vars=["anc_coverage_pct", "skilled_birth_pct", "postpartum_visit_pct"],
        var_name="indicator",
        value_name="coverage",
    )
    trend_long["indicator"] = trend_long["indicator"].map(
        {
            "anc_coverage_pct": "ANC coverage",
            "skilled_birth_pct": "Skilled birth",
            "postpartum_visit_pct": "Postpartum follow-up",
        }
    )
    trend_long = trend_long.groupby(["month", "indicator"], as_index=False)["coverage"].mean()
    fig = px.line(
        trend_long,
        x="month",
        y="coverage",
        color="indicator",
        markers=True,
        color_discrete_sequence=["#2f6f62", "#d69f4a", "#8a9d95"],
        labels={"month": "", "coverage": "Coverage (%)", "indicator": ""},
    )
    fig.update_layout(
        height=330,
        hovermode="x unified",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=10, r=10, t=25, b=10),
        plot_bgcolor="white",
    )
    fig.update_xaxes(showgrid=False)
    fig.update_yaxes(range=[40, 100], ticksuffix="%", gridcolor="#edf0ec")
    st.plotly_chart(fig, use_container_width=True)

with right:
    st.subheader("Latest-period comparison")
    latest_month = filtered["month"].max()
    latest = filtered[filtered["month"] == latest_month].groupby("subdistrict", as_index=False).agg(
        {"anc_coverage_pct": "mean", "postpartum_visit_pct": "mean"}
    )
    latest = latest.sort_values("anc_coverage_pct")
    fig2 = go.Figure()
    fig2.add_bar(
        y=latest["subdistrict"],
        x=latest["anc_coverage_pct"],
        orientation="h",
        name="ANC",
        marker_color="#2f6f62",
    )
    fig2.add_bar(
        y=latest["subdistrict"],
        x=latest["postpartum_visit_pct"],
        orientation="h",
        name="Postpartum",
        marker_color="#d69f4a",
    )
    fig2.update_layout(
        barmode="group",
        height=330,
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=10, r=10, t=25, b=10),
        plot_bgcolor="white",
        xaxis=dict(range=[0, 100], ticksuffix="%", gridcolor="#edf0ec"),
        yaxis=dict(title=""),
    )
    st.plotly_chart(fig2, use_container_width=True)

bottom_left, bottom_right = st.columns([2, 1], gap="large")
with bottom_left:
    st.subheader("Monthly delivery activity")
    monthly = filtered.groupby("month", as_index=False).agg(
        deliveries=("deliveries", "sum"),
        complications=("maternal_complications", "sum"),
    )
    fig3 = go.Figure()
    fig3.add_bar(
        x=monthly["month"],
        y=monthly["deliveries"],
        name="Deliveries",
        marker_color="#9bb0a5",
    )
    fig3.add_scatter(
        x=monthly["month"],
        y=monthly["complications"],
        name="Recorded complications",
        mode="lines+markers",
        yaxis="y2",
        line=dict(color="#9c6a50", width=2),
    )
    fig3.update_layout(
        height=300,
        barmode="overlay",
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=10, r=10, t=25, b=10),
        plot_bgcolor="white",
        yaxis=dict(title="Deliveries", gridcolor="#edf0ec"),
        yaxis2=dict(title="Complications", overlaying="y", side="right", showgrid=False),
        xaxis=dict(title=""),
    )
    st.plotly_chart(fig3, use_container_width=True)

with bottom_right:
    st.subheader("Decision-support prompts")
    prompts = decision_support(filtered)
    for title, detail, category in prompts:
        st.markdown(
            f'<div class="decision-card"><strong>{title}</strong><br>'
            f'<span style="color:#67766f;font-size:.82rem">{detail} · {category}</span></div>',
            unsafe_allow_html=True,
        )

    with st.expander("Clinical limitations"):
        st.write(
            "This prototype uses synthetic data and rule-based prompts, not an ML "
            "prediction or diagnosis. It does not replace clinician judgment and "
            "must not be used for individual patient decisions."
        )

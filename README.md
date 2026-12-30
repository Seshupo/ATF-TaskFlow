# Maternal AI

A Streamlit prototype for maternal health trend monitoring in the Tshwane Health
District, Gauteng Province.

## Run locally

```bash
python -m pip install -r requirements.txt
streamlit run app.py
```

The prototype uses reproducible synthetic data and rule-based decision-support
prompts. It is not a clinical diagnosis or prediction system.

To use a local dataset, place a CSV named `maternal_health_demo.csv` in the
repository root with the columns defined in `app.py`.
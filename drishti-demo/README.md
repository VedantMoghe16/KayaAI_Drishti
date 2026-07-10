# KayaAI_Drishti

DRISHTI is a Physical AI Site Ledger demo for construction-site material verification using Meta smart glasses.

The demo shows the Smart GRN wedge: a storekeeper verifies a delivery at the site gate, DRISHTI reads the challan, scans labels, checks count/damage/wrong SKU, matches against Kaya procurement context, creates a signed ledger event, and triggers a Jarvis supplier reconciliation draft.

## Run

From the repository root:

```bash
python3 -m http.server 4173
```

Open:

```text
http://localhost:4173/drishti-demo/index.html
```

Auto-start the 2-minute pitch flow:

```text
http://localhost:4173/drishti-demo/index.html?show=1
```

## Demo Screens

### Live Smart GRN

![Live Smart GRN](assets/live-smart-grn.png)

### Auto Showpiece Flow

![Showpiece Flow](assets/showpiece-flow.png)

### Signed Ledger and Jarvis Action

![Final Ledger and Jarvis](assets/final-ledger-jarvis.png)

## What The Demo Shows

- Ray-Ban Meta-style POV feed for gate receiving.
- Browser-side challan parsing and field extraction.
- Deterministic PO, EAN, SKU, grade, quantity, batch, and location checks.
- Editable VLM output stand-ins for count range, damaged units, and wrong-SKU units.
- Exception decision logic with human voice confirmation.
- Signed append-only JSON event ledger.
- Jarvis supplier reconciliation draft with timestamped proof.
- Operations Center for exception queue, supplier impact, and protected value.
- Wireframes and architecture views for product explanation.

## Model-Level Stack

| Layer | Model / tool choice |
|---|---|
| Glasses capture | Ray-Ban Meta + Meta Device Access Toolkit |
| Printed challan OCR | PaddleOCR PP-OCRv4 or Google ML Kit Text Recognition |
| Hard document parsing | Donut / TrOCR-style parser with cloud VLM fallback |
| Barcode / EAN / QR | ZXing or ZBar |
| Damage/package detector | Fine-tuned YOLOv8n, YOLOv10n, or RT-DETR small |
| Visual reasoning | Moondream 2, Qwen2.5-VL 3B, or Florence-2 |
| Voice ASR | AI4Bharat IndicConformer or Whisper small / faster-whisper |
| Matching | Rule-first matcher, later calibrated logistic/GBDT confidence model |
| Edge runtime | Phone-first, optional NVIDIA Jetson Orin Nano with ONNX/TensorRT |
| Backend / ledger | FastAPI or Node service with append-only event JSON |
| Agentic workflow | Kaya Jarvis for supplier emails, reconciliation tasks, and PM alerts |

## Demo Honesty

This is a frontend prototype. The challan parsing, field extraction, PO comparison, exception logic, ledger JSON, operations dashboard, and Jarvis draft generation run in the browser.

The count, damage, and wrong-SKU values represent outputs from the glasses vision stack. In the prototype they are editable live inputs so the team can demonstrate how DRISHTI reacts to different field conditions.

## Pitch Line

Kaya knows what should happen. DRISHTI proves what actually happened.

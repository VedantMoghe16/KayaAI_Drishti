/* ============================================================
   DRISHTI demo logic
   ============================================================ */
const kayaPO = {
  poId: "PO-1042", supplier: "Bharat BuildMat", site: "Tower A",
  sku: "CEMENT_43_OPC", item: "OPC-43 cement bag", grade: "OPC-43",
  expectedQty: 500, unit: "bags", batch: "B23-114",
  approvedEAN: "8901234500437", location: "Tower A civil store", tolerance: 2,
  ratePerBag: 410
};

const demoSteps = ["Voice intent","Challan OCR","Label scan","Count + damage","Kaya match","Voice confirm","Ledger write","Jarvis action"];
const EVENT_PROTECTED = 47200; // illustrative ₹ protected for this receiving event

const state = {
  activeStep: -1, challan: null,
  observation: { label: "8901234500437", countRange: "486-492", damaged: 3 },
  result: null, ledgerEvent: null,
  muted: false, protectedToday: 0, eventsSigned: 0,
  runToken: 0, running: false, clockId: null, showStart: 0
};

const $ = (id) => document.getElementById(id);
const els = {
  cinema: $("cinemaCaption"), viewTitle: $("viewTitle"),
  sideProtected: $("sideProtected"), sideEvents: $("sideEvents"),
  themeToggle: $("themeToggle"), muteToggle: $("muteToggle"),
  runDemo: $("runDemo"), showpieceDemo: $("showpieceDemo"), resetDemo: $("resetDemo"),
  rail: $("rail"), livePill: $("livePill"), povFrame: $("povFrame"), hudImu: $("hudImu"),
  challanDoc: $("challanDoc"), detectStage: $("detectStage"), detectReadout: $("detectReadout"),
  countNum: $("countNum"), dmgNum: $("dmgNum"), wrongNum: $("wrongNum"),
  voiceBubble: $("voiceBubble"), voiceText: $("voiceText"),
  confidenceScore: $("confidenceScore"), loadSample: $("loadSample"),
  challanUpload: $("challanUpload"), parseChallan: $("parseChallan"),
  challanCanvas: $("challanCanvas"), ocrText: $("ocrText"), fieldList: $("fieldList"),
  decisionPill: $("decisionPill"), observedValue: $("observedValue"), damageValue: $("damageValue"),
  labelInput: $("labelInput"), countInput: $("countInput"), damageInput: $("damageInput"),
  runMatch: $("runMatch"), alertBox: $("alertBox"), confirmBtn: $("confirmBtn"),
  kpiProtected: $("kpiProtected"), kpiTime: $("kpiTime"), kpiLedger: $("kpiLedger"),
  ledger: $("ledger"), emailCard: $("emailCard"), jarvisPill: $("jarvisPill")
};

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const rupee = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
function setRunLocked(locked) {
  state.running = locked;
  els.runDemo.disabled = locked;
  els.showpieceDemo.disabled = locked;
}

/* ---------------- voice (Web Speech API) ---------------- */
function speak(text) {
  els.voiceText.textContent = text;
  els.voiceBubble.classList.add("speaking");
  if (state.muted || !("speechSynthesis" in window)) {
    setTimeout(() => els.voiceBubble.classList.remove("speaking"), 1400);
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const inVoice = voices.find((v) => /en-IN/i.test(v.lang)) || voices.find((v) => /en-GB/i.test(v.lang));
    if (inVoice) u.voice = inVoice;
    u.rate = 1.02; u.pitch = 1.0;
    u.onend = () => els.voiceBubble.classList.remove("speaking");
    window.speechSynthesis.speak(u);
  } catch (_) { els.voiceBubble.classList.remove("speaking"); }
}
function caption(text) {
  if (!text) { els.cinema.hidden = true; return; }
  els.cinema.hidden = false; els.cinema.textContent = text;
}

/* ---------------- counters ---------------- */
function animateNumber(el, from, to, ms, fmt) {
  const steps = 32, stepMs = Math.max(16, ms / steps);
  let i = 0;
  const id = setInterval(() => {
    i++;
    const p = Math.min(1, i / steps);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(from + (to - from) * eased);
    if (p >= 1) { el.textContent = fmt(to); clearInterval(id); }
  }, stepMs);
}

/* ---------------- rail ---------------- */
function renderRail() {
  els.rail.innerHTML = demoSteps.map((s, i) => {
    const cls = i < state.activeStep ? "done" : i === state.activeStep ? "active" : "";
    return `<div class="rail-step ${cls}"><span>${String(i + 1).padStart(2, "0")}</span><strong>${s}</strong></div>`;
  }).join("");
}
function setStep(i, hudLabel) {
  state.activeStep = Math.max(0, Math.min(i, demoSteps.length - 1));
  if (hudLabel) els.hudImu.textContent = hudLabel;
  renderRail();
}
function setTimer(sec) {
  els.kpiTime.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}
function startDemoClock(token) {
  if (state.clockId) clearInterval(state.clockId);
  state.showStart = Date.now();
  setTimer(0);
  state.clockId = setInterval(() => {
    if (token !== state.runToken) {
      clearInterval(state.clockId);
      state.clockId = null;
      return;
    }
    setTimer(Math.floor((Date.now() - state.showStart) / 1000));
  }, 250);
}
function stopDemoClock(finalSecond) {
  if (state.clockId) clearInterval(state.clockId);
  state.clockId = null;
  setTimer(finalSecond);
}
async function waitUntil(token, targetSecond) {
  while (token === state.runToken) {
    const elapsed = (Date.now() - state.showStart) / 1000;
    if (elapsed >= targetSecond) return true;
    await delay(Math.min(250, (targetSecond - elapsed) * 1000));
  }
  return false;
}

/* ---------------- detection stage ---------------- */
const bagPlan = (() => {
  // 30-cell representative pallet; a few damaged, one wrong SKU
  const plan = [];
  const damaged = new Set([4, 11, 22]);
  const wrong = new Set([15]);
  for (let i = 0; i < 30; i++) {
    if (wrong.has(i)) plan.push({ type: "wrong", tag: "PPC?" });
    else if (damaged.has(i)) plan.push({ type: "damaged", tag: "DMG " + (0.86 + Math.random() * 0.1).toFixed(2) });
    else plan.push({ type: "good", tag: (0.93 + Math.random() * 0.06).toFixed(2) });
  }
  return plan;
})();

function buildBags() {
  els.detectStage.innerHTML = bagPlan.map((b) => {
    const face = b.type === "wrong" ? "PPC" : b.type === "damaged" ? "43" : "43";
    return `<div class="bag ${b.type}"><span class="tag">${b.tag}</span><span class="bbox"></span>${face}</div>`;
  }).join("");
}

async function animateDetection() {
  els.povFrame.classList.add("scanning");
  els.detectReadout.hidden = false;
  const bags = [...els.detectStage.children];
  els.countNum.textContent = "0";
  els.dmgNum.textContent = "0";
  els.wrongNum.textContent = "0";
  let dmg = 0, wrong = 0;
  for (let i = 0; i < bags.length; i++) {
    bags[i].classList.add("detected");
    els.countNum.textContent = String(i + 1);
    if (bagPlan[i].type === "damaged") els.dmgNum.textContent = String(++dmg);
    if (bagPlan[i].type === "wrong") els.wrongNum.textContent = String(++wrong);
    await delay(45);
  }
  // authoritative reconciliation via QR batch anchor (full load count, damage stays as detected)
  await delay(350);
  els.countNum.textContent = "486–492";
  els.povFrame.classList.remove("scanning");
}

/* ---------------- challan / OCR ---------------- */
function sampleChallanText() {
  return ["DELIVERY CHALLAN","Supplier: Bharat BuildMat","PO: PO-1042","Site: Tower A",
    "Item: OPC-43 cement bag","Grade: OPC-43","Quantity: 500 bags","Batch: B23-114",
    "EAN: 8901234500437","Truck: DL01AB4421","Date: 10-07-2026"].join("\n");
}
function drawSampleChallan() {
  const c = els.challanCanvas, ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#152637"; ctx.font = "bold 24px Arial"; ctx.fillText("DELIVERY CHALLAN", 28, 42);
  ctx.font = "18px Arial";
  sampleChallanText().split("\n").slice(1).forEach((line, i) => ctx.fillText(line, 28, 82 + i * 23));
  ctx.fillStyle = "#111";
  for (let i = 0; i < 34; i++) ctx.fillRect(310 + i * 4, 218, i % 3 === 0 ? 5 : 2, 46);
  c.classList.add("visible");
}
function parseChallanText(text) {
  const get = (pats) => { for (const p of pats) { const m = text.match(p); if (m) return m[1].trim(); } return ""; };
  const qty = get([/Quantity\s*:\s*([0-9]+)/i, /Qty\s*:\s*([0-9]+)/i]);
  return {
    supplier: get([/Supplier\s*:\s*(.+)/i]), poId: get([/PO\s*:\s*([A-Z0-9-]+)/i]),
    site: get([/Site\s*:\s*(.+)/i]), item: get([/Item\s*:\s*(.+)/i, /Material\s*:\s*(.+)/i]),
    grade: get([/Grade\s*:\s*([A-Z0-9-]+)/i]), qty: qty ? Number(qty) : null,
    batch: get([/Batch\s*:\s*([A-Z0-9-]+)/i]), ean: get([/EAN\s*:\s*([0-9]+)/i, /Barcode\s*:\s*([0-9]+)/i]),
    truck: get([/Truck\s*:\s*([A-Z0-9-]+)/i])
  };
}
function confidence(ch) {
  const f = ["supplier","poId","site","item","grade","qty","batch","ean"];
  return Math.round(f.filter((k) => ch[k] !== "" && ch[k] != null).length / f.length * 100);
}
function renderFields() {
  const rows = state.challan ? [
    ["Supplier", state.challan.supplier || "Missing"], ["PO", state.challan.poId || "Missing"],
    ["Item", state.challan.item || "Missing"], ["Grade", state.challan.grade || "Missing"],
    ["Challan qty", state.challan.qty ? `${state.challan.qty} bags` : "Missing"],
    ["Batch", state.challan.batch || "Missing"], ["EAN", state.challan.ean || "Missing"]
  ] : [["Status", "No challan parsed"], ["Input", "Load sample / upload / paste"]];
  els.fieldList.innerHTML = rows.map(([l, v]) =>
    `<div class="field-row"><span>${l}</span><strong class="${v === "Missing" ? "miss" : ""}">${v}</strong></div>`).join("");
  els.confidenceScore.textContent = state.challan ? `${confidence(state.challan)}%` : "0%";
}
function highlightDocFields() {
  els.challanDoc.classList.add("reading");
  const hits = els.challanDoc.querySelectorAll("b[data-ocr]");
  hits.forEach((h, i) => setTimeout(() => h.classList.add("hit"), i * 220));
  setTimeout(() => els.challanDoc.classList.remove("reading"), hits.length * 220 + 500);
}

/* ---------------- match ---------------- */
function parseRange(v) {
  const m = String(v).match(/([0-9]+)\s*[-to]+\s*([0-9]+)/i);
  if (m) return { low: +m[1], high: +m[2] };
  const s = Number(String(v).replace(/[^0-9]/g, ""));
  return Number.isFinite(s) && s > 0 ? { low: s, high: s } : { low: 0, high: 0 };
}
function runMatch() {
  state.observation = { label: els.labelInput.value.trim(), countRange: els.countInput.value.trim(), damaged: +els.damageInput.value || 0 };
  state.observation.wrongSku = Number(els.wrongNum.textContent || 0);
  const ch = state.challan || parseChallanText(els.ocrText.value); state.challan = ch;
  const range = parseRange(state.observation.countRange);
  const failures = [], warnings = [];
  if (ch.poId !== kayaPO.poId) failures.push(`PO mismatch: expected ${kayaPO.poId}, got ${ch.poId || "missing"}`);
  if (ch.qty !== kayaPO.expectedQty) failures.push(`Challan qty mismatch: expected ${kayaPO.expectedQty}, got ${ch.qty || "missing"}`);
  if (ch.grade && ch.grade !== kayaPO.grade) failures.push(`Grade mismatch: expected ${kayaPO.grade}, got ${ch.grade}`);
  if (state.observation.label !== kayaPO.approvedEAN) failures.push(`Label mismatch: expected ${kayaPO.approvedEAN}`);
  if (range.high < kayaPO.expectedQty - kayaPO.tolerance) warnings.push(`Visual count ${range.low}-${range.high}, below expected ${kayaPO.expectedQty}`);
  if (state.observation.damaged > 0) warnings.push(`${state.observation.damaged} damaged units detected`);
  if (state.observation.wrongSku > 0) warnings.push(`${state.observation.wrongSku} wrong-SKU unit detected in load`);

  const exception = failures.length || warnings.length;
  state.result = { decision: exception ? "REVIEW_REQUIRED" : "PASS", failures, warnings, range };

  els.observedValue.textContent = range.high ? `${range.low}-${range.high} ${kayaPO.unit}` : "—";
  els.damageValue.textContent = `${state.observation.damaged} ${kayaPO.unit}`;
  els.decisionPill.textContent = exception ? "Exception" : "Pass";
  els.decisionPill.className = "decision-pill " + (exception ? "exception" : "pass");
  els.alertBox.className = "alert-box " + (exception ? "exception" : "pass");
  els.alertBox.textContent = exception ? [...failures, ...warnings].join(" · ") : "PO, challan, EAN, quantity and condition are within policy.";
  els.confirmBtn.disabled = !exception;
  els.confirmBtn.classList.toggle("ready", !!exception);
  setStep(4, "Match complete");
  renderFields();
  return exception;
}

/* ---------------- ledger + jarvis + impact ---------------- */
function cryptoRandom() {
  const b = new Uint8Array(6); (window.crypto || {}).getRandomValues?.(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("") || "a1b2c3d4e5f6";
}
function createLedgerEvent({ advanceStep = true } = {}) {
  if (!state.result || state.result.decision !== "REVIEW_REQUIRED") return;
  const ev = {
    event: "GRN_EXCEPTION", timestamp: new Date().toISOString(),
    actor: "storekeeper_042", device: "RBMeta-GEN2-7731", site: kayaPO.site, zone: "Gate-1",
    expected: { po: kayaPO.poId, sku: kayaPO.sku, grade: kayaPO.grade, quantity: kayaPO.expectedQty, ean: kayaPO.approvedEAN },
    observed: { challanQuantity: state.challan.qty, visualCountRange: state.result.range, damagedUnits: state.observation.damaged, wrongSkuUnits: state.observation.wrongSku, scannedEAN: state.observation.label, batch: state.challan.batch },
    decision: state.result.decision, exceptionReasons: [...state.result.failures, ...state.result.warnings],
    action: "Create GRN with exception; hold supplier reconciliation", signature: `sha256:${cryptoRandom()}`
  };
  state.ledgerEvent = ev;
  els.ledger.innerHTML = `<pre class="ledger-json">${JSON.stringify(ev, null, 2)}</pre>`;
  els.confirmBtn.disabled = true; els.confirmBtn.classList.remove("ready");
  els.kpiLedger.textContent = "Signed";
  els.jarvisPill.textContent = "Drafting"; els.jarvisPill.classList.add("on");
  els.emailCard.className = "email-card drafted";
  els.emailCard.innerHTML = `
    <div class="email-meta"><span>To: supplier@bharatbuildmat.example</span><span>Drafted by Jarvis · evidence attached</span></div>
    <p><strong>Subject:</strong> Exception on ${kayaPO.poId} — count variance, ${state.observation.damaged} damaged, ${state.observation.wrongSku} wrong SKU</p>
    <p>DRISHTI recorded a receiving exception at Gate-1, ${kayaPO.site}. Expected ${kayaPO.expectedQty} ${kayaPO.unit}; observed ${state.result.range.low}-${state.result.range.high}, with ${state.observation.damaged} damaged and ${state.observation.wrongSku} wrong-SKU unit. Timestamped POV evidence + parsed challan attached for reconciliation.</p>`;
  // impact
  animateNumber(els.kpiProtected, 0, EVENT_PROTECTED, 1100, rupee);
  state.protectedToday += EVENT_PROTECTED; state.eventsSigned += 1;
  els.sideProtected.textContent = rupee(state.protectedToday);
  els.sideEvents.textContent = String(state.eventsSigned);
  if (advanceStep) setStep(7, "Jarvis ready");
}

/* ---------------- OCR / upload ---------------- */
async function runOCR() {
  drawSampleChallan();
  els.ocrText.value = "Running browser OCR…";
  if (!window.Tesseract) { els.ocrText.value = sampleChallanText(); return; }
  try { const r = await Tesseract.recognize(els.challanCanvas, "eng"); els.ocrText.value = r.data.text.trim() || sampleChallanText(); }
  catch { els.ocrText.value = sampleChallanText(); }
}
async function handleUpload(file) {
  if (!file) return;
  if (file.type.startsWith("text/") || file.name.endsWith(".txt")) { els.ocrText.value = await file.text(); return; }
  const img = new Image();
  img.onload = async () => {
    const c = els.challanCanvas, ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    const s = Math.min(c.width / img.width, c.height / img.height);
    ctx.drawImage(img, (c.width - img.width * s) / 2, (c.height - img.height * s) / 2, img.width * s, img.height * s);
    c.classList.add("visible"); els.ocrText.value = "Running browser OCR…";
    if (window.Tesseract) { const r = await Tesseract.recognize(c, "eng"); els.ocrText.value = r.data.text.trim(); }
    else els.ocrText.value = "OCR unavailable — paste challan text and Parse.";
  };
  img.src = URL.createObjectURL(file);
}

/* ---------------- reset ---------------- */
function resetDemo({ cancelRun = true } = {}) {
  if (cancelRun) {
    state.runToken += 1;
    setRunLocked(false);
  }
  if (state.clockId) clearInterval(state.clockId);
  state.clockId = null;
  window.speechSynthesis?.cancel();
  state.activeStep = -1; state.challan = null; state.result = null; state.ledgerEvent = null;
  state.protectedToday = 0; state.eventsSigned = 0;
  els.livePill.innerHTML = '<span class="pulse"></span>Idle'; els.livePill.className = "live-pill";
  els.hudImu.textContent = "IMU: stable";
  els.voiceBubble.classList.remove("speaking");
  els.voiceText.textContent = 'Say: “Start GRN for Tower A cement delivery”';
  els.povFrame.classList.remove("showpiece", "scanning");
  els.detectReadout.hidden = true;
  els.challanDoc.classList.remove("reading");
  els.challanDoc.querySelectorAll("b[data-ocr]").forEach((h) => h.classList.remove("hit"));
  buildBags();
  els.ocrText.value = ""; els.challanCanvas.classList.remove("visible");
  els.observedValue.textContent = "—"; els.damageValue.textContent = "—";
  els.decisionPill.textContent = "Pending"; els.decisionPill.className = "decision-pill";
  els.alertBox.className = "alert-box"; els.alertBox.textContent = "No exception yet.";
  els.confirmBtn.disabled = true; els.confirmBtn.classList.remove("ready");
  els.kpiProtected.textContent = "₹0"; els.kpiTime.textContent = "00:00"; els.kpiLedger.textContent = "Not written";
  els.sideProtected.textContent = "₹0"; els.sideEvents.textContent = "0";
  els.jarvisPill.textContent = "Idle"; els.jarvisPill.classList.remove("on");
  els.ledger.innerHTML = '<div class="empty-hint">No events yet — run the demo.</div>';
  els.emailCard.className = "email-card";
  els.emailCard.innerHTML = '<div class="email-meta"><span>To: supplier@bharatbuildmat.example</span><span>Status: waiting for confirmed event</span></div><p>Jarvis attaches timestamped POV evidence and drafts the supplier reconciliation after the storekeeper confirms.</p>';
  caption(null);
  renderFields(); renderRail();
}

/* ---------------- step demo ---------------- */
async function runDemo() {
  const token = ++state.runToken;
  setRunLocked(true);
  resetDemo({ cancelRun: false });
  els.livePill.innerHTML = '<span class="pulse"></span>Live'; els.livePill.classList.add("on");
  setStep(0, "Voice heard"); await delay(500);
  if (token !== state.runToken) return;
  setStep(1, "Reading challan"); highlightDocFields(); await runOCR();
  if (token !== state.runToken) return;
  state.challan = parseChallanText(els.ocrText.value); renderFields(); await delay(500);
  if (token !== state.runToken) return;
  setStep(2, "Scanning labels"); await delay(400);
  if (token !== state.runToken) return;
  setStep(3, "Counting + damage"); await animateDetection();
  if (token !== state.runToken) return;
  runMatch();
  setRunLocked(false);
}

/* ---------------- 2-minute showpiece (synced voice + captions) ---------------- */
async function runShowpiece() {
  const token = ++state.runToken;
  setRunLocked(true);
  resetDemo({ cancelRun: false });
  startDemoClock(token);
  els.povFrame.classList.add("showpiece");
  els.livePill.innerHTML = '<span class="pulse"></span>Live'; els.livePill.classList.add("on");
  caption("Kaya knows what should arrive. DRISHTI proves what actually arrived.");
  if (!await waitUntil(token, 8)) return;

  setStep(0, "Voice heard");
  speak("Start G R N for Tower A cement delivery.");
  caption("Storekeeper: “Start GRN for Tower A cement delivery.”");
  if (!await waitUntil(token, 18)) return;

  setStep(1, "Challan parsed");
  highlightDocFields();
  drawSampleChallan(); els.ocrText.value = sampleChallanText();
  state.challan = parseChallanText(els.ocrText.value); renderFields();
  caption("12 MP still → challan fields extracted on-edge.");
  if (!await waitUntil(token, 30)) return;

  setStep(2, "Labels verified");
  caption("EAN verified 8901234500437 — right material family for this PO.");
  if (!await waitUntil(token, 42)) return;

  setStep(3, "Counting + damage");
  caption("Counting the load… flagging damaged units, wrong SKU, and count variance.");
  await animateDetection();
  if (!await waitUntil(token, 58)) return;

  setStep(4, "Kaya match");
  runMatch();
  caption("Deterministic match vs Kaya PO → exception, human review required.");
  if (!await waitUntil(token, 72)) return;

  setStep(5, "Voice confirm");
  speak("P O expects 500. I count 486 to 492. 3 damaged and 1 wrong S K U. Create G R N with exception?");
  caption("DRISHTI: “PO expects 500. I count 486–492. 3 damaged, 1 wrong SKU. Create GRN with exception?”");
  if (!await waitUntil(token, 84)) return;

  speak("Yes. Create.");
  caption("Storekeeper: “Yes, create.”");
  if (!await waitUntil(token, 90)) return;

  setStep(6, "Ledger signed");
  createLedgerEvent({ advanceStep: false });
  caption("Signed event + evidence bundle written to the append-only ledger.");
  if (!await waitUntil(token, 100)) return;

  setStep(7, "Jarvis acts");
  caption("₹47,200 protected · Jarvis emails the supplier with timestamped proof.");
  els.voiceText.textContent = "GRN exception created. Supplier notified with evidence.";
  if (!await waitUntil(token, 112)) return;
  caption(null);
  stopDemoClock(112);
  setRunLocked(false);
}

/* ---------------- Operations Center ---------------- */
const opsData = {
  bars: [["Bharat BuildMat", 14.2], ["SteelLine Traders", 9.6], ["AquaFit Pipes", 7.1], ["Volt Electricals", 5.4], ["Prime Aggregates", 3.3]],
  reasons: [["Short delivery", 38, "var(--blue)"], ["Damage", 34, "var(--red)"], ["Wrong SKU", 18, "var(--amber)"], ["Other", 10, "var(--muted)"]],
  rows: [
    ["GRN_EXCEPTION", "Tower A", "Bharat BuildMat", "PO-1042", "short", "Short + 3 damaged", "₹47,200", "jarvis"],
    ["GRN_EXCEPTION", "Tower C", "SteelLine Traders", "PO-1180", "wrong", "TMT 12mm vs 16mm", "₹1,12,000", "open"],
    ["GRN_EXCEPTION", "Metro P3", "AquaFit Pipes", "PO-0975", "damage", "22 cracked fittings", "₹28,500", "jarvis"],
    ["GRN_EXCEPTION", "Tower A", "Volt Electricals", "PO-1203", "short", "Cable drum 380m vs 500m", "₹41,800", "open"],
    ["ISSUE_BLOCK", "Tower C", "Internal store", "WO-552", "wrong", "PPC issued for OPC spec", "₹9,400", "resolved"],
    ["GRN_EXCEPTION", "Metro P3", "Prime Aggregates", "PO-0810", "damage", "Wet cement, 15 bags", "₹6,150", "resolved"],
    ["GRN_EXCEPTION", "Tower B", "SteelLine Traders", "PO-1166", "short", "Binding wire 40 vs 60 rolls", "₹18,900", "open"]
  ]
};
let opsRendered = false;
function renderOps() {
  if (opsRendered) return; opsRendered = true;
  const max = Math.max(...opsData.bars.map((b) => b[1]));
  $("barChart").innerHTML = opsData.bars.map(([n, v]) =>
    `<div class="bar-row"><span class="bar-label">${n}</span><div class="bar-track"><div class="bar-fill" data-w="${(v / max * 100).toFixed(0)}"></div></div><span class="bar-val">₹${v}L</span></div>`).join("");
  requestAnimationFrame(() => document.querySelectorAll(".bar-fill").forEach((f) => (f.style.width = f.dataset.w + "%")));

  const donut = $("donut"); let acc = 0; const stops = [];
  opsData.reasons.forEach(([, pct, col]) => { stops.push(`${col} ${acc}% ${acc + pct}%`); acc += pct; });
  donut.style.background = `conic-gradient(${stops.join(",")})`;
  $("donutLegend").innerHTML = opsData.reasons.map(([n, pct, col]) =>
    `<li><span class="sw" style="background:${col}"></span>${n}<b>${pct}%</b></li>`).join("");

  renderOpsRows("all");
}
function renderOpsRows(filter) {
  $("opsTableBody").innerHTML = opsData.rows
    .filter((r) => filter === "all" || r[4] === filter)
    .map((r) => `<tr><td class="ev">${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td class="ev">${r[3]}</td><td><span class="pill-s ${r[4]}">${r[5]}</span></td><td class="impact">${r[6]}</td><td><span class="pill-s ${r[7]}">${r[7]}</span></td></tr>`).join("");
}

/* ---------------- nav / theme / events ---------------- */
const viewTitles = { demo: "Smart GRN — live receiving console", ops: "Operations Center", wireframes: "Product wireframes", architecture: "System architecture" };
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((i) => i.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const v = btn.dataset.view;
    $(`${v}View`).classList.add("active");
    els.viewTitle.textContent = viewTitles[v];
    if (v === "ops") renderOps();
  });
});
els.themeToggle.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  els.themeToggle.textContent = next === "dark" ? "☾" : "☀";
});
els.muteToggle.addEventListener("click", () => {
  state.muted = !state.muted;
  els.muteToggle.textContent = state.muted ? "🔇" : "🔊";
  if (state.muted) window.speechSynthesis?.cancel();
});
els.runDemo.addEventListener("click", runDemo);
els.showpieceDemo.addEventListener("click", runShowpiece);
els.resetDemo.addEventListener("click", resetDemo);
els.loadSample.addEventListener("click", async () => { await runOCR(); state.challan = parseChallanText(els.ocrText.value); setStep(1, "Sample parsed"); renderFields(); });
els.challanUpload.addEventListener("change", (e) => handleUpload(e.target.files[0]));
els.parseChallan.addEventListener("click", () => { state.challan = parseChallanText(els.ocrText.value); setStep(1, "Parsed"); renderFields(); });
els.runMatch.addEventListener("click", runMatch);
els.confirmBtn.addEventListener("click", createLedgerEvent);
document.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
  document.querySelectorAll(".chip").forEach((x) => x.classList.remove("active"));
  c.classList.add("active"); renderOpsRows(c.dataset.filter);
}));

// warm up voices
if ("speechSynthesis" in window) window.speechSynthesis.getVoices();

buildBags();
renderRail();
renderFields();
resetDemo();

const params = new URLSearchParams(location.search);
const deepView = params.get("view");
if (deepView && viewTitles[deepView]) {
  const btn = document.querySelector(`.nav-item[data-view="${deepView}"]`);
  if (btn) btn.click();
}
if (params.get("show") === "1") setTimeout(runShowpiece, 600);

(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  // Dedicated dark-theme palettes: alternatives vs criteria
  const ALT_PALETTE = [
    "#38bdf8",
    "#34d399",
    "#fbbf24",
    "#a78bfa",
    "#fb7185",
    "#2dd4bf",
    "#fb923c",
    "#e879f9",
  ];

  const CRIT_PALETTE = [
    "#0ea5e9",
    "#10b981",
    "#f59e0b",
    "#8b5cf6",
    "#f43f5e",
    "#14b8a6",
    "#ec4899",
    "#6366f1",
  ];

  // DOM Elements
  const fixtureSelect = document.getElementById("fixture-select");
  const resetScenarioBtn = document.getElementById("reset-scenario-btn");
  const exportJsonBtn = document.getElementById("export-json-btn");
  const scenarioDesc = document.getElementById("scenario-desc");
  const errorBanner = document.getElementById("error-banner");

  const kpiWsLeader = document.getElementById("kpi-ws-leader");
  const kpiWsScore = document.getElementById("kpi-ws-score");
  const kpiTopsisLeader = document.getElementById("kpi-topsis-leader");
  const kpiTopsisScore = document.getElementById("kpi-topsis-score");
  const kpiParetoCount = document.getElementById("kpi-pareto-count");
  const kpiParetoSub = document.getElementById("kpi-pareto-sub");
  const kpiCrValue = document.getElementById("kpi-cr-value");
  const crIndicator = document.getElementById("cr-indicator");
  const kpiCrSub = document.getElementById("kpi-cr-sub");
  const kpiSensMargin = document.getElementById("kpi-sensitivity-margin");
  const kpiSensSub = document.getElementById("kpi-sensitivity-sub");

  const equalWeightsBtn = document.getElementById("equal-weights-btn");
  const applyAhpBtn = document.getElementById("apply-ahp-btn");
  const applyPairwiseBtn = document.getElementById("apply-pairwise-btn");
  const weightsList = document.getElementById("weights-list");

  const ahpLambdaMax = document.getElementById("ahp-lambda-max");
  const ahpCi = document.getElementById("ahp-ci");
  const ahpRi = document.getElementById("ahp-ri");
  const ahpCr = document.getElementById("ahp-cr");
  const ahpReciprocity = document.getElementById("ahp-reciprocity");

  const addAltBtn = document.getElementById("add-alt-btn");
  const matrixTable = document.getElementById("matrix-table");
  const rankingBody = document.querySelector("#ranking-table tbody");
  const pairwiseTable = document.getElementById("pairwise-table");
  const ahpCrBanner = document.getElementById("ahp-cr-banner");
  const initPairwiseBtn = document.getElementById("init-pairwise-btn");

  const radarLegend = document.getElementById("radar-legend");
  const radarChart = document.getElementById("radar-chart");
  const barLegend = document.getElementById("bar-legend");
  const barChart = document.getElementById("bar-chart");
  const paretoXSelect = document.getElementById("pareto-x-select");
  const paretoYSelect = document.getElementById("pareto-y-select");
  const paretoChart = document.getElementById("pareto-chart");
  const sensitivityCritSelect = document.getElementById("sensitivity-crit-select");
  const sensitivitySummary = document.getElementById("sensitivity-summary");
  const sensitivityChart = document.getElementById("sensitivity-chart");

  const tooltipEl = document.getElementById("chart-tooltip");

  // Application State
  let currentProblem = null;
  let lastEval = null;
  let evalSeq = 0;
  let evalTimer = null;
  let nextAltCounter = 1;
  const hiddenRadarAlts = new Set();
  let highlightedCriterion = null;

  // Utilities
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function svgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined) {
        el.setAttribute(k, String(v));
      }
    }
    if (text !== null) {
      el.textContent = String(text);
    }
    return el;
  }

  function showError(msg) {
    if (!msg) {
      errorBanner.classList.add("hidden");
      errorBanner.textContent = "";
      return;
    }
    errorBanner.classList.remove("hidden");
    errorBanner.textContent = msg;
  }

  function formatNumber(val, maxDecimals = 2) {
    if (!Number.isFinite(val)) return "—";
    if (Math.abs(val) >= 1000) {
      return val.toLocaleString(undefined, { maximumFractionDigits: 1 });
    }
    if (Number.isInteger(val)) return String(val);
    return val.toLocaleString(undefined, { maximumFractionDigits: maxDecimals });
  }

  function truncate(str, maxLen = 18) {
    if (str.length <= maxLen) return str;
    return str.slice(0, maxLen - 1) + "…";
  }

  function getAltColorMap(problem) {
    const map = new Map();
    problem.alternatives.forEach((alt, idx) => {
      map.set(alt.id, ALT_PALETTE[idx % ALT_PALETTE.length]);
    });
    return map;
  }

  function getCritColorMap(problem) {
    const map = new Map();
    problem.criteria.forEach((c, idx) => {
      map.set(c.id, CRIT_PALETTE[idx % CRIT_PALETTE.length]);
    });
    return map;
  }

  function niceDomain(minVal, maxVal, padFraction = 0.1) {
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      return { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
    }
    let lo = minVal;
    let hi = maxVal;
    if (Math.abs(hi - lo) < 1e-12) {
      const delta = Math.abs(lo) > 1e-6 ? Math.abs(lo) * 0.2 : 1;
      lo -= delta;
      hi += delta;
    } else {
      const span = hi - lo;
      lo -= span * padFraction;
      hi += span * padFraction;
    }
    const tickCount = 5;
    const step = (hi - lo) / (tickCount - 1);
    const ticks = [];
    for (let i = 0; i < tickCount; i++) {
      ticks.push(lo + i * step);
    }
    return { min: lo, max: hi, ticks };
  }

  // Tooltip Management
  function showTooltip(event, html) {
    tooltipEl.innerHTML = html;
    tooltipEl.classList.remove("hidden");
    positionTooltip(event);
  }

  function positionTooltip(event) {
    if (tooltipEl.classList.contains("hidden")) return;
    const pad = 14;
    const rect = tooltipEl.getBoundingClientRect();
    let left = event.clientX + pad;
    let top = event.clientY + pad;
    if (left + rect.width > window.innerWidth - 10) {
      left = event.clientX - rect.width - pad;
    }
    if (top + rect.height > window.innerHeight - 10) {
      top = event.clientY - rect.height - pad;
    }
    tooltipEl.style.left = `${Math.max(8, left)}px`;
    tooltipEl.style.top = `${Math.max(8, top)}px`;
  }

  function hideTooltip() {
    tooltipEl.classList.add("hidden");
  }

  // Weight Auto-Normalization
  function normalizeCriteriaWeightsInPlace(changedIdx, targetWeight) {
    const criteria = currentProblem.criteria;
    const n = criteria.length;
    if (n === 0) return;
    if (n === 1) {
      criteria[0].weight = 1.0;
      return;
    }

    const totalBefore = criteria.reduce((acc, c) => acc + Math.max(0, Number(c.weight) || 0), 0);
    const normBefore = criteria.map((c) =>
      totalBefore > 0 ? Math.max(0, Number(c.weight) || 0) / totalBefore : 1 / n
    );

    const clamped = Math.max(0, Math.min(1, targetWeight));
    const rem = 1 - clamped;
    const otherSum = normBefore.reduce((acc, w, idx) => (idx === changedIdx ? acc : acc + w), 0);

    const updated = normBefore.map((w, idx) => {
      if (idx === changedIdx) return clamped;
      if (otherSum > 1e-9) return w * (rem / otherSum);
      return rem / (n - 1);
    });

    const sumUpdated = updated.reduce((acc, w) => acc + w, 0);
    criteria.forEach((c, idx) => {
      c.weight = sumUpdated > 0 ? Number((updated[idx] / sumUpdated).toFixed(6)) : 1 / n;
    });
  }

  function syncWeightSlidersDom(activeIdx = -1) {
    const criteria = currentProblem.criteria;
    const sum = criteria.reduce((acc, c) => acc + Math.max(0, Number(c.weight) || 0), 0) || 1;
    criteria.forEach((c, idx) => {
      const normW = Math.max(0, Number(c.weight) || 0) / sum;
      const row = weightsList.querySelector(`.weight-row[data-crit-idx="${idx}"]`);
      if (!row) return;
      const slider = row.querySelector('input[type="range"]');
      const pctEl = row.querySelector(".weight-pct");
      const dirBtn = row.querySelector(".dir-toggle");
      if (slider && idx !== activeIdx) {
        slider.value = (normW * 100).toFixed(1);
      }
      if (pctEl) {
        pctEl.textContent = `${(normW * 100).toFixed(1)}%`;
      }
      if (dirBtn) {
        applyDirectionButtonStyle(dirBtn, c.direction);
      }
    });
  }

  function applyDirectionButtonStyle(btn, direction) {
    const isBenefit = direction === "benefit";
    btn.classList.toggle("benefit", isBenefit);
    btn.classList.toggle("cost", !isBenefit);
    btn.textContent = isBenefit ? "↑ Benefit" : "↓ Cost";
    btn.title = `Click to switch to ${isBenefit ? "Cost (minimize)" : "Benefit (maximize)"}`;
  }

  function toggleCriterionDirection(critId) {
    if (!currentProblem) return;
    const criterion = currentProblem.criteria.find((c) => c.id === critId);
    if (!criterion) return;
    criterion.direction = criterion.direction === "benefit" ? "cost" : "benefit";
    syncWeightSlidersDom();
    const headerBtn = matrixTable.querySelector(`.dir-toggle[data-crit-id="${CSS.escape(critId)}"]`);
    if (headerBtn) {
      applyDirectionButtonStyle(headerBtn, criterion.direction);
    }
    evaluateCurrent({ rebuildInputs: false });
  }

  // Renderers: Inputs
  function renderWeights(problem, normWeights) {
    weightsList.innerHTML = "";
    problem.criteria.forEach((c, idx) => {
      const row = document.createElement("div");
      row.className = "weight-row";
      row.dataset.critIdx = String(idx);

      const lblWrap = document.createElement("div");
      lblWrap.className = "weight-label-wrap";
      const nameEl = document.createElement("span");
      nameEl.className = "weight-name";
      nameEl.textContent = c.name;
      nameEl.title = c.name;
      lblWrap.appendChild(nameEl);
      if (c.unit) {
        const unitEl = document.createElement("span");
        unitEl.className = "weight-unit";
        unitEl.textContent = c.unit;
        lblWrap.appendChild(unitEl);
      }

      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.step = "0.5";
      slider.setAttribute("aria-label", `${c.name} weight percentage`);
      const normW = normWeights[c.id] ?? c.weight;
      slider.value = (normW * 100).toFixed(1);
      slider.addEventListener("input", () => {
        const valPct = Number(slider.value);
        normalizeCriteriaWeightsInPlace(idx, valPct / 100);
        syncWeightSlidersDom(idx);
        scheduleEvaluate({ rebuildInputs: false }, 35);
      });

      const pct = document.createElement("span");
      pct.className = "weight-pct";
      pct.textContent = `${(normW * 100).toFixed(1)}%`;

      const dirBtn = document.createElement("button");
      dirBtn.type = "button";
      dirBtn.className = "dir-toggle";
      applyDirectionButtonStyle(dirBtn, c.direction);
      dirBtn.addEventListener("click", () => toggleCriterionDirection(c.id));

      row.append(lblWrap, slider, pct, dirBtn);
      weightsList.appendChild(row);
    });
  }

  function renderDecisionMatrix(problem, pareto) {
    matrixTable.innerHTML = "";
    const paretoById = new Map((pareto?.alternatives || []).map((a) => [a.alternative_id, a]));
    const altColors = getAltColorMap(problem);

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");

    const thAlt = document.createElement("th");
    thAlt.textContent = "Alternative";
    headRow.appendChild(thAlt);

    for (const c of problem.criteria) {
      const th = document.createElement("th");
      th.className = "num";
      const wrap = document.createElement("div");
      wrap.className = "crit-th-inner";

      const title = document.createElement("span");
      title.className = "crit-th-title";
      title.textContent = c.name;
      wrap.appendChild(title);

      if (c.unit) {
        const unit = document.createElement("span");
        unit.className = "crit-th-unit";
        unit.textContent = c.unit;
        wrap.appendChild(unit);
      }

      const dirBtn = document.createElement("button");
      dirBtn.type = "button";
      dirBtn.className = "dir-toggle";
      dirBtn.dataset.critId = c.id;
      applyDirectionButtonStyle(dirBtn, c.direction);
      dirBtn.addEventListener("click", () => toggleCriterionDirection(c.id));
      wrap.appendChild(dirBtn);

      th.appendChild(wrap);
      headRow.appendChild(th);
    }

    const thPareto = document.createElement("th");
    thPareto.textContent = "Pareto";
    headRow.appendChild(thPareto);

    const thAct = document.createElement("th");
    thAct.className = "num";
    thAct.textContent = "";
    headRow.appendChild(thAct);

    thead.appendChild(headRow);
    matrixTable.appendChild(thead);

    const tbody = document.createElement("tbody");
    const canRemove = problem.alternatives.length > 1;

    problem.alternatives.forEach((alt) => {
      const tr = document.createElement("tr");
      tr.dataset.altId = alt.id;

      // Editable Alternative Name
      const tdName = document.createElement("td");
      const nameWrap = document.createElement("div");
      nameWrap.style.display = "flex";
      nameWrap.style.alignItems = "center";
      nameWrap.style.gap = "7px";

      const dot = document.createElement("span");
      dot.className = "alt-color-dot";
      dot.style.marginRight = "0";
      dot.style.flexShrink = "0";
      dot.style.background = altColors.get(alt.id) || "#38bdf8";

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "name-input";
      nameInput.value = alt.name;
      nameInput.setAttribute("aria-label", `Alternative name for ${alt.name}`);
      nameInput.addEventListener("change", () => {
        const trimmed = nameInput.value.trim();
        if (trimmed) {
          alt.name = trimmed;
          evaluateCurrent({ rebuildInputs: false });
        } else {
          nameInput.value = alt.name;
        }
      });

      nameWrap.append(dot, nameInput);
      tdName.appendChild(nameWrap);
      tr.appendChild(tdName);

      // Score Inputs
      for (const c of problem.criteria) {
        const td = document.createElement("td");
        td.className = "num";
        const inp = document.createElement("input");
        inp.type = "number";
        inp.step = "any";
        inp.className = "score-input";
        inp.setAttribute("aria-label", `${alt.name} score for ${c.name}`);
        inp.value = String(alt.scores[c.id]);

        inp.addEventListener("input", () => {
          const raw = inp.value.trim();
          if (raw === "" || raw === "-" || raw === ".") return;
          const val = Number(raw);
          if (Number.isFinite(val)) {
            alt.scores[c.id] = val;
            scheduleEvaluate({ rebuildInputs: false }, 180);
          }
        });

        inp.addEventListener("change", () => {
          const val = Number(inp.value);
          if (inp.value.trim() !== "" && Number.isFinite(val)) {
            alt.scores[c.id] = val;
            evaluateCurrent({ rebuildInputs: false });
          } else {
            inp.value = String(alt.scores[c.id]);
          }
        });

        td.appendChild(inp);
        tr.appendChild(td);
      }

      // Pareto Badge Cell
      const tdPareto = document.createElement("td");
      tdPareto.dataset.paretoCell = alt.id;
      const pInfo = paretoById.get(alt.id);
      tdPareto.appendChild(buildParetoPill(pInfo, problem));
      tr.appendChild(tdPareto);

      // Remove Action
      const tdAct = document.createElement("td");
      tdAct.className = "num";
      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "remove-alt-btn";
      rmBtn.textContent = "×";
      rmBtn.disabled = !canRemove;
      rmBtn.title = canRemove ? `Remove ${alt.name}` : "At least one alternative is required";
      rmBtn.ariaLabel = `Remove ${alt.name}`;
      rmBtn.addEventListener("click", () => {
        if (currentProblem.alternatives.length <= 1) return;
        currentProblem.alternatives = currentProblem.alternatives.filter((a) => a.id !== alt.id);
        hiddenRadarAlts.delete(alt.id);
        evaluateCurrent({ rebuildInputs: true });
      });
      tdAct.appendChild(rmBtn);
      tr.appendChild(tdAct);

      tbody.appendChild(tr);
    });

    matrixTable.appendChild(tbody);
  }

  function buildParetoPill(pInfo, problem) {
    const pill = document.createElement("span");
    if (!pInfo) {
      pill.className = "pareto-pill dominated";
      pill.textContent = "—";
      return pill;
    }
    const nameMap = new Map(problem.alternatives.map((a) => [a.id, a.name]));
    if (pInfo.is_pareto_optimal) {
      pill.className = "pareto-pill optimal";
      pill.textContent = "Optimal";
      if (pInfo.dominates.length > 0) {
        const names = pInfo.dominates.map((id) => nameMap.get(id) || id).join(", ");
        pill.title = `Dominates: ${names}`;
      } else {
        pill.title = "Non-dominated on all criteria";
      }
    } else {
      pill.className = "pareto-pill dominated";
      pill.textContent = "Dominated";
      const domNames = pInfo.dominated_by.map((id) => nameMap.get(id) || id).join(", ");
      pill.title = `Dominated by: ${domNames}`;
    }
    return pill;
  }

  function syncMatrixParetoBadges(problem, pareto) {
    const paretoById = new Map((pareto?.alternatives || []).map((a) => [a.alternative_id, a]));
    for (const alt of problem.alternatives) {
      const cell = matrixTable.querySelector(`td[data-pareto-cell="${CSS.escape(alt.id)}"]`);
      if (!cell) continue;
      cell.innerHTML = "";
      cell.appendChild(buildParetoPill(paretoById.get(alt.id), problem));
    }
  }

  function renderAhpMetrics(pairwise) {
    if (!pairwise) {
      applyAhpBtn.disabled = true;
      applyPairwiseBtn.disabled = true;
      ahpLambdaMax.textContent = "—";
      ahpCi.textContent = "—";
      ahpRi.textContent = "—";
      ahpCr.textContent = "—";
      ahpReciprocity.textContent = "—";

      kpiCrValue.textContent = "N/A";
      crIndicator.className = "status-pill neutral";
      crIndicator.textContent = "No Matrix";
      kpiCrSub.textContent = "Click Sync from Weights to create";
      if (ahpCrBanner) {
        ahpCrBanner.className = "cr-banner neutral";
        ahpCrBanner.textContent = "No pairwise matrix active. Click Sync from Weights to initialize a Saaty 1–9 grid.";
      }
      return;
    }

    applyAhpBtn.disabled = false;
    applyPairwiseBtn.disabled = false;

    const cr = pairwise.consistency_ratio;
    ahpLambdaMax.textContent = pairwise.lambda_max.toFixed(4);
    ahpCi.textContent = pairwise.consistency_index.toFixed(4);
    ahpRi.textContent = pairwise.random_index.toFixed(2);
    ahpCr.textContent = cr.toFixed(4);
    ahpReciprocity.textContent = pairwise.max_reciprocity_error.toExponential(1);

    kpiCrValue.textContent = cr.toFixed(4);
    if (pairwise.random_index === 0) {
      crIndicator.className = "status-pill ok";
      crIndicator.textContent = "Exact (n ≤ 2)";
      kpiCrSub.textContent = `λmax = ${pairwise.lambda_max.toFixed(3)}`;
      if (ahpCrBanner) {
        ahpCrBanner.className = "cr-banner ok";
        ahpCrBanner.textContent = `Consistency Ratio CR = ${cr.toFixed(4)} (exact for n ≤ 2).`;
      }
    } else if (cr <= 0.10) {
      crIndicator.className = "status-pill ok";
      crIndicator.textContent = "Consistent";
      kpiCrSub.textContent = `CR ${(cr * 100).toFixed(1)}% ≤ 10.0%`;
      if (ahpCrBanner) {
        ahpCrBanner.className = "cr-banner ok";
        ahpCrBanner.textContent = `Consistency Ratio CR = ${cr.toFixed(4)} (${(cr * 100).toFixed(1)}% ≤ 10.0% threshold — consistent).`;
      }
    } else {
      crIndicator.className = "status-pill err";
      crIndicator.textContent = "Inconsistent";
      kpiCrSub.textContent = `CR ${(cr * 100).toFixed(1)}% > 10.0%`;
      if (ahpCrBanner) {
        ahpCrBanner.className = "cr-banner err";
        ahpCrBanner.textContent = `Warning: Consistency Ratio CR = ${cr.toFixed(4)} (${(cr * 100).toFixed(1)}%) exceeds 0.10 — revise pairwise judgments.`;
      }
    }
  }

  function renderPairwiseMatrix(problem, pairwise) {
    pairwiseTable.innerHTML = "";
    if (!pairwise) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.className = "muted";
      td.textContent = 'No pairwise matrix defined. Click "Sync from Weights" to generate one.';
      tr.appendChild(td);
      pairwiseTable.appendChild(tr);
      return;
    }

    const thead = document.createElement("thead");
    const hRow = document.createElement("tr");
    const th0 = document.createElement("th");
    th0.textContent = "Criterion";
    hRow.appendChild(th0);

    problem.criteria.forEach((c) => {
      const th = document.createElement("th");
      th.className = "num";
      th.textContent = c.id;
      th.title = c.name;
      hRow.appendChild(th);
    });

    const thGm = document.createElement("th");
    thGm.className = "num";
    thGm.textContent = "Geo-Mean";
    hRow.appendChild(thGm);

    const thAhp = document.createElement("th");
    thAhp.className = "num";
    thAhp.textContent = "AHP W";
    hRow.appendChild(thAhp);

    thead.appendChild(hRow);
    pairwiseTable.appendChild(thead);

    const tbody = document.createElement("tbody");
    pairwise.matrix.forEach((row, i) => {
      const cid = problem.criteria[i].id;
      const tr = document.createElement("tr");

      const tdLbl = document.createElement("td");
      const strong = document.createElement("strong");
      strong.textContent = cid;
      tdLbl.title = problem.criteria[i].name;
      tdLbl.appendChild(strong);
      tr.appendChild(tdLbl);

      row.forEach((val, j) => {
        const td = document.createElement("td");
        td.className = "num";
        if (i === j) {
          const span = document.createElement("span");
          span.className = "pairwise-diag";
          span.textContent = "1.00";
          td.appendChild(span);
        } else {
          const saatyOptions = [
            { label: "1/9", value: 1 / 9 },
            { label: "1/8", value: 1 / 8 },
            { label: "1/7", value: 1 / 7 },
            { label: "1/6", value: 1 / 6 },
            { label: "1/5", value: 1 / 5 },
            { label: "1/4", value: 1 / 4 },
            { label: "1/3", value: 1 / 3 },
            { label: "1/2", value: 1 / 2 },
            { label: "1", value: 1 },
            { label: "2", value: 2 },
            { label: "3", value: 3 },
            { label: "4", value: 4 },
            { label: "5", value: 5 },
            { label: "6", value: 6 },
            { label: "7", value: 7 },
            { label: "8", value: 8 },
            { label: "9", value: 9 },
          ];

          const sel = document.createElement("select");
          sel.className = "saaty-select";
          sel.dataset.pwRow = String(i);
          sel.dataset.pwCol = String(j);
          sel.setAttribute("aria-label", `Saaty pairwise comparison ${cid} vs ${problem.criteria[j].id}`);

          let matchedIdx = -1;
          for (let k = 0; k < saatyOptions.length; k++) {
            if (Math.abs(saatyOptions[k].value - val) <= 1e-3) {
              matchedIdx = k;
              break;
            }
          }
          if (matchedIdx === -1) {
            const customOpt = document.createElement("option");
            customOpt.value = String(Number(val.toFixed(6)));
            customOpt.textContent = Number(val.toFixed(3)).toString();
            customOpt.selected = true;
            sel.appendChild(customOpt);
          }
          saatyOptions.forEach((optDef, k) => {
            const opt = document.createElement("option");
            opt.value = String(Number(optDef.value.toFixed(6)));
            opt.textContent = optDef.label;
            if (k === matchedIdx) opt.selected = true;
            sel.appendChild(opt);
          });

          sel.addEventListener("change", () => {
            const num = Number(sel.value);
            if (!Number.isFinite(num) || num <= 0) return;
            const recip = Number((1 / num).toFixed(6));
            currentProblem.pairwise_matrix[i][j] = num;
            currentProblem.pairwise_matrix[j][i] = recip;

            const recipSel = pairwiseTable.querySelector(
              `select[data-pw-row="${j}"][data-pw-col="${i}"]`
            );
            if (recipSel) {
              let found = false;
              for (const opt of recipSel.options) {
                if (Math.abs(Number(opt.value) - recip) <= 1e-3) {
                  recipSel.value = opt.value;
                  found = true;
                  break;
                }
              }
              if (!found) {
                const extra = document.createElement("option");
                extra.value = String(recip);
                extra.textContent = Number(recip.toFixed(3)).toString();
                recipSel.insertBefore(extra, recipSel.firstChild);
                recipSel.value = extra.value;
              }
            }
            evaluateCurrent({ rebuildInputs: false });
          });
          td.appendChild(sel);
        }
        tr.appendChild(td);
      });

      const tdGm = document.createElement("td");
      tdGm.className = "num mono";
      tdGm.dataset.pwGm = cid;
      tdGm.textContent = `${(pairwise.geometric_mean_weights[cid] * 100).toFixed(1)}%`;
      tr.appendChild(tdGm);

      const tdAhp = document.createElement("td");
      tdAhp.className = "num mono";
      tdAhp.dataset.pwAhp = cid;
      const ahpStrong = document.createElement("strong");
      ahpStrong.textContent = `${(pairwise.ahp_weights[cid] * 100).toFixed(1)}%`;
      tdAhp.appendChild(ahpStrong);
      tr.appendChild(tdAhp);

      tbody.appendChild(tr);
    });

    pairwiseTable.appendChild(tbody);
  }

  function syncPairwiseWeightsDom(problem, pairwise) {
    if (!pairwise) return;
    for (const c of problem.criteria) {
      const gmCell = pairwiseTable.querySelector(`td[data-pw-gm="${CSS.escape(c.id)}"]`);
      const ahpCell = pairwiseTable.querySelector(`td[data-pw-ahp="${CSS.escape(c.id)}"]`);
      if (gmCell) {
        gmCell.textContent = `${(pairwise.geometric_mean_weights[c.id] * 100).toFixed(1)}%`;
      }
      if (ahpCell) {
        ahpCell.innerHTML = "";
        const st = document.createElement("strong");
        st.textContent = `${(pairwise.ahp_weights[c.id] * 100).toFixed(1)}%`;
        ahpCell.appendChild(st);
      }
    }
  }

  // Renderers: KPIs & Rankings Table
  function renderKpis(data) {
    const wsTop = data.rankings[0];
    if (wsTop) {
      kpiWsLeader.textContent = wsTop.alternative_name;
      kpiWsScore.textContent = `Score: ${wsTop.total_score.toFixed(4)}`;
    } else {
      kpiWsLeader.textContent = "—";
      kpiWsScore.textContent = "Score: —";
    }

    const topsisTop = data.topsis?.rankings?.[0];
    if (topsisTop) {
      kpiTopsisLeader.textContent = topsisTop.alternative_name;
      kpiTopsisScore.textContent = `Closeness Ci: ${topsisTop.closeness_coefficient.toFixed(4)}`;
    } else {
      kpiTopsisLeader.textContent = "—";
      kpiTopsisScore.textContent = "Closeness: —";
    }

    const totalAlts = data.problem.alternatives.length;
    const frontierCount = data.pareto.frontier_ids.length;
    kpiParetoCount.textContent = `${frontierCount} / ${totalAlts}`;
    kpiParetoSub.textContent = `${data.pareto.dominated_ids.length} dominated`;

    // Nearest winner reversal across all criteria
    let nearest = null;
    const criteriaMap = new Map(data.problem.criteria.map((c) => [c.id, c]));
    for (const sweep of Object.values(data.sensitivity.criteria)) {
      if (sweep.nearest_winner_reversal_weight !== null && sweep.nearest_winner_reversal_weight !== undefined) {
        const delta = Math.abs(sweep.nearest_winner_reversal_weight - sweep.baseline_weight);
        if (!nearest || delta < nearest.delta) {
          nearest = {
            delta,
            weight: sweep.nearest_winner_reversal_weight,
            critName: criteriaMap.get(sweep.criterion_id)?.name || sweep.criterion_id,
          };
        }
      }
    }
    if (nearest) {
      kpiSensMargin.textContent = `±${(nearest.delta * 100).toFixed(1)}%`;
      kpiSensSub.textContent = `${nearest.critName} @ ${(nearest.weight * 100).toFixed(1)}%`;
    } else {
      kpiSensMargin.textContent = "Robust";
      kpiSensSub.textContent = "No 1-way winner reversal";
    }
  }

  function renderRankingsTable(data) {
    rankingBody.innerHTML = "";
    const altColors = getAltColorMap(data.problem);
    const topsisMap = new Map((data.topsis?.rankings || []).map((t) => [t.alternative_id, t]));
    const ahpMap = new Map((data.ahp?.rankings || []).map((a) => [a.alternative_id, a]));
    const paretoMap = new Map((data.pareto?.alternatives || []).map((p) => [p.alternative_id, p]));

    for (const item of data.rankings) {
      const topsis = topsisMap.get(item.alternative_id);
      const ahp = ahpMap.get(item.alternative_id);
      const pInfo = paretoMap.get(item.alternative_id);
      const tr = document.createElement("tr");

      const rankSet = new Set([item.rank]);
      if (topsis) rankSet.add(topsis.rank);
      if (ahp) rankSet.add(ahp.rank);
      if (rankSet.size > 1) {
        tr.classList.add("rank-mismatch");
      }

      // WS Rank
      const tdWsRank = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = item.rank === 1 ? "rank-badge top" : "rank-badge";
      badge.textContent = `#${item.rank}`;
      tdWsRank.appendChild(badge);
      tr.appendChild(tdWsRank);

      // Alternative Name
      const tdName = document.createElement("td");
      const dot = document.createElement("span");
      dot.className = "alt-color-dot";
      dot.style.background = altColors.get(item.alternative_id) || "#38bdf8";
      tdName.appendChild(dot);
      tdName.appendChild(document.createTextNode(item.alternative_name));
      tr.appendChild(tdName);

      // WS Score
      const tdWsScore = document.createElement("td");
      tdWsScore.className = "num mono";
      tdWsScore.textContent = item.total_score.toFixed(4);
      tr.appendChild(tdWsScore);

      // TOPSIS Rank
      const tdTRank = document.createElement("td");
      tdTRank.className = "num mono";
      if (topsis) {
        tdTRank.textContent = `#${topsis.rank}`;
        if (topsis.rank !== item.rank) {
          const diff = document.createElement("span");
          diff.className = "rank-diff";
          diff.title = `TOPSIS rank differs from Weighted Sum (#${item.rank})`;
          diff.textContent = topsis.rank < item.rank ? `▲${item.rank - topsis.rank}` : `▼${topsis.rank - item.rank}`;
          tdTRank.appendChild(diff);
        }
      } else {
        tdTRank.textContent = "—";
      }
      tr.appendChild(tdTRank);

      // TOPSIS Ci
      const tdCi = document.createElement("td");
      tdCi.className = "num mono";
      tdCi.textContent = topsis ? topsis.closeness_coefficient.toFixed(4) : "—";
      tr.appendChild(tdCi);

      // AHP Rank
      const tdAhpRank = document.createElement("td");
      tdAhpRank.className = "num mono";
      if (ahp) {
        tdAhpRank.textContent = `#${ahp.rank}`;
        if (ahp.rank !== item.rank) {
          const diff = document.createElement("span");
          diff.className = "rank-diff";
          diff.title = `AHP rank differs from Weighted Sum (#${item.rank})`;
          diff.textContent = ahp.rank < item.rank ? `▲${item.rank - ahp.rank}` : `▼${ahp.rank - item.rank}`;
          tdAhpRank.appendChild(diff);
        }
      } else {
        tdAhpRank.textContent = "—";
      }
      tr.appendChild(tdAhpRank);

      // AHP Score
      const tdAhpScore = document.createElement("td");
      tdAhpScore.className = "num mono";
      tdAhpScore.textContent = ahp ? ahp.total_score.toFixed(4) : "—";
      tr.appendChild(tdAhpScore);

      // Pareto Pill
      const tdPareto = document.createElement("td");
      tdPareto.appendChild(buildParetoPill(pInfo, data.problem));
      tr.appendChild(tdPareto);

      rankingBody.appendChild(tr);
    }
  }

  // Chart (a): Multi-Criteria Radar / Spider Chart
  function renderRadarChart(data) {
    radarChart.innerHTML = "";
    radarLegend.innerHTML = "";

    const criteria = data.problem.criteria;
    const rankings = data.rankings;
    const altColors = getAltColorMap(data.problem);

    // Interactive legend for alternatives
    rankings.forEach((item) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "legend-chip" + (hiddenRadarAlts.has(item.alternative_id) ? " dimmed" : "");
      const swatch = document.createElement("span");
      swatch.className = "legend-swatch";
      swatch.style.background = altColors.get(item.alternative_id);
      chip.append(swatch, document.createTextNode(`${item.rank}. ${truncate(item.alternative_name, 15)}`));
      chip.title = "Click to toggle alternative on Radar chart";
      chip.addEventListener("click", () => {
        if (hiddenRadarAlts.has(item.alternative_id)) {
          hiddenRadarAlts.delete(item.alternative_id);
        } else {
          hiddenRadarAlts.add(item.alternative_id);
        }
        renderRadarChart(data);
      });
      radarLegend.appendChild(chip);
    });

    if (criteria.length < 3) {
      const svg = svgEl("svg", { viewBox: "0 0 540 320" });
      svg.appendChild(
        svgEl(
          "text",
          { x: 270, y: 160, "text-anchor": "middle", fill: "#8ea0bd", "font-size": "13" },
          "Radar chart requires at least 3 criteria."
        )
      );
      radarChart.appendChild(svg);
      return;
    }

    const width = 540;
    const height = 360;
    const cx = 270;
    const cy = 184;
    const radius = 114;
    const n = criteria.length;

    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "xMidYMid meet" });

    const angleFor = (j) => -Math.PI / 2 + (2 * Math.PI * j) / n;
    const pointAt = (j, ratio) => {
      const ang = angleFor(j);
      return {
        x: cx + Math.cos(ang) * radius * ratio,
        y: cy + Math.sin(ang) * radius * ratio,
      };
    };

    // Concentric Grid Polygons
    [0.25, 0.5, 0.75, 1.0].forEach((lvl) => {
      const pts = criteria.map((_, j) => {
        const p = pointAt(j, lvl);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      });
      svg.appendChild(
        svgEl("polygon", {
          points: pts.join(" "),
          fill: lvl === 1 ? "rgba(15, 23, 42, 0.45)" : "none",
          stroke: lvl === 1 ? "#344973" : "#233252",
          "stroke-width": lvl === 1 ? 1.4 : 1,
          "stroke-dasharray": lvl === 1 ? null : "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: cx + 4,
            y: cy - radius * lvl + 11,
            fill: "#64748b",
            "font-size": "9.5",
          },
          `${Math.round(lvl * 100)}%`
        )
      );
    });

    // Spokes and Axis Labels
    criteria.forEach((c, j) => {
      const edge = pointAt(j, 1.0);
      svg.appendChild(
        svgEl("line", {
          x1: cx,
          y1: cy,
          x2: edge.x.toFixed(1),
          y2: edge.y.toFixed(1),
          stroke: "#233252",
          "stroke-width": 1,
        })
      );

      const lblPos = pointAt(j, 1.19);
      const cos = Math.cos(angleFor(j));
      const anchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
      const arrow = c.direction === "benefit" ? "↑" : "↓";
      const normW = ((data.normalized_weights[c.id] || 0) * 100).toFixed(0);

      const labelEl = svgEl(
        "text",
        {
          x: lblPos.x.toFixed(1),
          y: (lblPos.y - 2).toFixed(1),
          "text-anchor": anchor,
          fill: "#e2e8f0",
          "font-size": "11",
          "font-weight": "600",
        },
        `${truncate(c.name, 16)} ${arrow}`
      );
      const subEl = svgEl(
        "text",
        {
          x: lblPos.x.toFixed(1),
          y: (lblPos.y + 11).toFixed(1),
          "text-anchor": anchor,
          fill: "#8ea0bd",
          "font-size": "9.5",
        },
        `w = ${normW}%`
      );
      svg.append(labelEl, subEl);
    });

    // Draw polygons in reverse rank order so #1 sits on top
    const altObjMap = new Map(data.problem.alternatives.map((a) => [a.id, a]));
    const visibleRankings = rankings.filter((r) => !hiddenRadarAlts.has(r.alternative_id));

    [...visibleRankings].reverse().forEach((item) => {
      const color = altColors.get(item.alternative_id) || "#38bdf8";
      const altObj = altObjMap.get(item.alternative_id);
      const pts = criteria.map((c, j) => {
        const normVal = item.normalized_scores[c.id] ?? 0;
        const p = pointAt(j, Math.max(0.02, normVal));
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      });

      const poly = svgEl("polygon", {
        points: pts.join(" "),
        fill: color,
        "fill-opacity": item.rank === 1 ? "0.20" : "0.10",
        stroke: color,
        "stroke-width": item.rank === 1 ? "2.4" : "1.7",
        "stroke-linejoin": "round",
        class: "svg-interactive",
      });

      poly.addEventListener("mouseenter", (ev) => {
        poly.setAttribute("fill-opacity", "0.34");
        poly.setAttribute("stroke-width", "3");
        const rows = criteria
          .map((c) => {
            const rawVal = altObj?.scores?.[c.id];
            const ns = item.normalized_scores[c.id] ?? 0;
            return `<div class="tooltip-row"><span>${escapeHtml(c.name)}</span><strong>${formatNumber(rawVal)} (${(ns * 100).toFixed(0)}%)</strong></div>`;
          })
          .join("");
        showTooltip(
          ev,
          `<div class="tooltip-title"><span class="legend-swatch" style="background:${color}"></span>#${item.rank} ${escapeHtml(item.alternative_name)}</div>
           <div class="tooltip-row"><span>Weighted Score</span><strong>${item.total_score.toFixed(4)}</strong></div>
           <div class="tooltip-divider"></div>${rows}`
        );
      });
      poly.addEventListener("mousemove", positionTooltip);
      poly.addEventListener("mouseleave", () => {
        poly.setAttribute("fill-opacity", item.rank === 1 ? "0.20" : "0.10");
        poly.setAttribute("stroke-width", item.rank === 1 ? "2.4" : "1.7");
        hideTooltip();
      });

      svg.appendChild(poly);

      // Interactive Vertices
      criteria.forEach((c, j) => {
        const normVal = item.normalized_scores[c.id] ?? 0;
        const p = pointAt(j, Math.max(0.02, normVal));
        const dot = svgEl("circle", {
          cx: p.x.toFixed(1),
          cy: p.y.toFixed(1),
          r: item.rank === 1 ? "4.5" : "3.8",
          fill: color,
          stroke: "#080d1a",
          "stroke-width": "1.5",
          class: "svg-interactive",
        });
        dot.addEventListener("mouseenter", (ev) => {
          dot.setAttribute("r", "6.8");
          const rawVal = altObj?.scores?.[c.id];
          const unitStr = c.unit ? ` ${c.unit}` : "";
          const contrib = item.weighted_contributions[c.id] ?? 0;
          showTooltip(
            ev,
            `<div class="tooltip-title"><span class="legend-swatch" style="background:${color}"></span>${escapeHtml(item.alternative_name)} (#${item.rank})</div>
             <div class="tooltip-row"><span>Criterion</span><strong>${escapeHtml(c.name)} (${c.direction})</strong></div>
             <div class="tooltip-row"><span>Raw Value</span><strong>${formatNumber(rawVal)}${escapeHtml(unitStr)}</strong></div>
             <div class="tooltip-row"><span>Normalized Score</span><strong>${normVal.toFixed(3)}</strong></div>
             <div class="tooltip-row"><span>Weighted Contrib</span><strong>+${contrib.toFixed(4)}</strong></div>`
          );
        });
        dot.addEventListener("mousemove", positionTooltip);
        dot.addEventListener("mouseleave", () => {
          dot.setAttribute("r", item.rank === 1 ? "4.5" : "3.8");
          hideTooltip();
        });
        svg.appendChild(dot);
      });
    });

    radarChart.appendChild(svg);
  }

  // Chart (b): Stacked Weighted Contribution Bar Chart
  function renderStackedBarChart(data) {
    barChart.innerHTML = "";
    barLegend.innerHTML = "";

    const problem = data.problem;
    const rankings = data.rankings;
    const critColors = getCritColorMap(problem);
    const paretoSet = new Set(data.pareto.frontier_ids);
    const altObjMap = new Map(problem.alternatives.map((a) => [a.id, a]));

    // Interactive Criterion Legend
    problem.criteria.forEach((c) => {
      const color = critColors.get(c.id);
      const chip = document.createElement("button");
      chip.type = "button";
      const isDimmed = highlightedCriterion && highlightedCriterion !== c.id;
      chip.className = "legend-chip" + (isDimmed ? " dimmed" : "");
      const swatch = document.createElement("span");
      swatch.className = "legend-swatch";
      swatch.style.background = color;
      const wPct = ((data.normalized_weights[c.id] || 0) * 100).toFixed(0);
      chip.append(swatch, document.createTextNode(`${c.id} (${wPct}%)`));
      chip.title = `Click to isolate ${c.name}`;
      chip.addEventListener("click", () => {
        highlightedCriterion = highlightedCriterion === c.id ? null : c.id;
        renderStackedBarChart(data);
      });
      barLegend.appendChild(chip);
    });

    const width = 560;
    const padL = 166;
    const padR = 58;
    const padT = 16;
    const padB = 28;
    const rowH = Math.max(34, Math.min(44, Math.floor(270 / Math.max(1, rankings.length))));
    const height = Math.max(220, padT + rankings.length * rowH + padB);
    const barMaxW = width - padL - padR;

    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "xMidYMid meet" });

    // Vertical Gridlines (0.0 to 1.0)
    [0, 0.2, 0.4, 0.6, 0.8, 1.0].forEach((tick) => {
      const x = padL + tick * barMaxW;
      svg.appendChild(
        svgEl("line", {
          x1: x.toFixed(1),
          y1: padT,
          x2: x.toFixed(1),
          y2: height - padB,
          stroke: "#233252",
          "stroke-dasharray": tick === 0 ? null : "3 3",
          "stroke-width": 1,
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: x.toFixed(1),
            y: height - 9,
            "text-anchor": "middle",
            fill: "#8ea0bd",
            "font-size": "10",
          },
          tick.toFixed(1)
        )
      );
    });

    rankings.forEach((item, rIdx) => {
      const y = padT + rIdx * rowH;
      const barY = y + Math.floor((rowH - 20) / 2);
      const isOptimal = paretoSet.has(item.alternative_id);
      const altObj = altObjMap.get(item.alternative_id);

      // Rank + Name label
      const label = svgEl(
        "text",
        {
          x: padL - 10,
          y: barY + 14,
          "text-anchor": "end",
          fill: item.rank === 1 ? "#f1f5f9" : "#cbd5e1",
          "font-size": "11.5",
          "font-weight": item.rank === 1 ? "700" : "500",
        },
        `${isOptimal ? "★ " : ""}#${item.rank} ${truncate(item.alternative_name, 16)}`
      );
      svg.appendChild(label);

      // Background Track
      svg.appendChild(
        svgEl("rect", {
          x: padL,
          y: barY,
          width: barMaxW,
          height: 20,
          rx: 4,
          fill: "#0b1222",
          stroke: "#1e293b",
          "stroke-width": 1,
        })
      );

      let xCursor = padL;
      problem.criteria.forEach((c) => {
        const contrib = item.weighted_contributions[c.id] || 0;
        const segW = contrib * barMaxW;
        if (segW > 0.6) {
          const color = critColors.get(c.id);
          const dimmed = highlightedCriterion && highlightedCriterion !== c.id;
          const seg = svgEl("rect", {
            x: xCursor.toFixed(1),
            y: barY,
            width: segW.toFixed(1),
            height: 20,
            fill: color,
            "fill-opacity": dimmed ? "0.22" : "0.92",
            stroke: "#080d1a",
            "stroke-width": "1",
            class: "svg-interactive",
          });

          seg.addEventListener("mouseenter", (ev) => {
            seg.setAttribute("fill-opacity", "1");
            seg.setAttribute("stroke", "#f8fafc");
            const rawVal = altObj?.scores?.[c.id];
            const unitStr = c.unit ? ` ${c.unit}` : "";
            const normVal = item.normalized_scores[c.id] ?? 0;
            const sharePct = item.total_score > 0 ? (contrib / item.total_score) * 100 : 0;
            const weightPct = (data.normalized_weights[c.id] || 0) * 100;
            showTooltip(
              ev,
              `<div class="tooltip-title"><span class="legend-swatch" style="background:${color}"></span>${escapeHtml(item.alternative_name)} — ${escapeHtml(c.name)}</div>
               <div class="tooltip-row"><span>Criterion Weight</span><strong>${weightPct.toFixed(1)}% (${c.direction})</strong></div>
               <div class="tooltip-row"><span>Raw Score</span><strong>${formatNumber(rawVal)}${escapeHtml(unitStr)}</strong></div>
               <div class="tooltip-row"><span>Normalized (0–1)</span><strong>${normVal.toFixed(3)}</strong></div>
               <div class="tooltip-divider"></div>
               <div class="tooltip-row"><span>Contribution</span><strong>+${contrib.toFixed(4)} (${sharePct.toFixed(1)}%)</strong></div>
               <div class="tooltip-row"><span>Total Score</span><strong>${item.total_score.toFixed(4)} (#${item.rank})</strong></div>`
            );
          });
          seg.addEventListener("mousemove", positionTooltip);
          seg.addEventListener("mouseleave", () => {
            seg.setAttribute("fill-opacity", dimmed ? "0.22" : "0.92");
            seg.setAttribute("stroke", "#080d1a");
            hideTooltip();
          });

          svg.appendChild(seg);
        }
        xCursor += segW;
      });

      const scoreTxt = svgEl(
        "text",
        {
          x: (xCursor + 7).toFixed(1),
          y: barY + 14,
          fill: "#e2e8f0",
          "font-size": "11",
          "font-family": "ui-monospace, monospace",
          "font-weight": "600",
        },
        item.total_score.toFixed(3)
      );
      svg.appendChild(scoreTxt);
    });

    barChart.appendChild(svg);
  }

  // Chart (c): 2D Pareto Frontier Scatter Plot
  function populateAxisSelectors(problem) {
    const criteria = problem.criteria;
    const prevX = paretoXSelect.value;
    const prevY = paretoYSelect.value;
    const prevSens = sensitivityCritSelect.value;

    paretoXSelect.innerHTML = "";
    paretoYSelect.innerHTML = "";
    sensitivityCritSelect.innerHTML = "";

    criteria.forEach((c) => {
      const optX = new Option(c.name, c.id);
      const optY = new Option(c.name, c.id);
      const optS = new Option(c.name, c.id);
      paretoXSelect.appendChild(optX);
      paretoYSelect.appendChild(optY);
      sensitivityCritSelect.appendChild(optS);
    });

    const ids = new Set(criteria.map((c) => c.id));
    paretoXSelect.value = ids.has(prevX) ? prevX : criteria[0]?.id || "";
    paretoYSelect.value = ids.has(prevY) ? prevY : criteria[Math.min(1, criteria.length - 1)]?.id || "";

    if (ids.has(prevSens)) {
      sensitivityCritSelect.value = prevSens;
    } else if (criteria.length > 0) {
      const sorted = [...criteria].sort((a, b) => b.weight - a.weight);
      sensitivityCritSelect.value = sorted[0].id;
    }
  }

  function compute2dNonDominatedIds(alternatives, xCrit, yCrit) {
    const xMult = xCrit.direction === "benefit" ? 1 : -1;
    const yMult = yCrit.direction === "benefit" ? 1 : -1;
    const frontier = [];
    for (let i = 0; i < alternatives.length; i++) {
      const a = alternatives[i];
      const ax = a.scores[xCrit.id] * xMult;
      const ay = a.scores[yCrit.id] * yMult;
      let dominated = false;
      for (let j = 0; j < alternatives.length; j++) {
        if (i === j) continue;
        const b = alternatives[j];
        const bx = b.scores[xCrit.id] * xMult;
        const by = b.scores[yCrit.id] * yMult;
        if (bx >= ax && by >= ay && (bx > ax || by > ay)) {
          dominated = true;
          break;
        }
      }
      if (!dominated) frontier.push(a);
    }
    frontier.sort((a, b) => a.scores[xCrit.id] - b.scores[xCrit.id]);
    return frontier;
  }

  function renderParetoChart(data) {
    paretoChart.innerHTML = "";
    const problem = data.problem;
    const criteria = problem.criteria;
    if (criteria.length < 2) {
      const svg = svgEl("svg", { viewBox: "0 0 540 320" });
      svg.appendChild(
        svgEl(
          "text",
          { x: 270, y: 160, "text-anchor": "middle", fill: "#8ea0bd", "font-size": "13" },
          "2D Pareto plot requires at least 2 criteria."
        )
      );
      paretoChart.appendChild(svg);
      return;
    }

    const xCrit = criteria.find((c) => c.id === paretoXSelect.value) || criteria[0];
    const yCrit = criteria.find((c) => c.id === paretoYSelect.value) || criteria[1];
    const alts = problem.alternatives;
    const altColors = getAltColorMap(problem);
    const rankMap = new Map(data.rankings.map((r) => [r.alternative_id, r]));
    const paretoMap = new Map(data.pareto.alternatives.map((p) => [p.alternative_id, p]));
    const altNameMap = new Map(alts.map((a) => [a.id, a.name]));

    const xVals = alts.map((a) => a.scores[xCrit.id]);
    const yVals = alts.map((a) => a.scores[yCrit.id]);
    const xDom = niceDomain(Math.min(...xVals), Math.max(...xVals), 0.14);
    const yDom = niceDomain(Math.min(...yVals), Math.max(...yVals), 0.14);

    const width = 540;
    const height = 350;
    const m = { left: 68, right: 24, top: 26, bottom: 52 };
    const plotW = width - m.left - m.right;
    const plotH = height - m.top - m.bottom;

    const toX = (v) => m.left + ((v - xDom.min) / (xDom.max - xDom.min)) * plotW;
    const toY = (v) => m.top + plotH - ((v - yDom.min) / (yDom.max - yDom.min)) * plotH;

    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "xMidYMid meet" });

    // Plot Frame
    svg.appendChild(
      svgEl("rect", {
        x: m.left,
        y: m.top,
        width: plotW,
        height: plotH,
        fill: "#0b1222",
        stroke: "#233252",
        "stroke-width": 1,
      })
    );

    // Gridlines & Ticks
    xDom.ticks.forEach((t) => {
      const x = toX(t);
      svg.appendChild(
        svgEl("line", {
          x1: x.toFixed(1),
          y1: m.top,
          x2: x.toFixed(1),
          y2: m.top + plotH,
          stroke: "#1c2944",
          "stroke-dasharray": "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: x.toFixed(1),
            y: m.top + plotH + 16,
            "text-anchor": "middle",
            fill: "#8ea0bd",
            "font-size": "10",
          },
          formatNumber(t, 1)
        )
      );
    });

    yDom.ticks.forEach((t) => {
      const y = toY(t);
      svg.appendChild(
        svgEl("line", {
          x1: m.left,
          y1: y.toFixed(1),
          x2: m.left + plotW,
          y2: y.toFixed(1),
          stroke: "#1c2944",
          "stroke-dasharray": "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: m.left - 8,
            y: (y + 3.5).toFixed(1),
            "text-anchor": "end",
            fill: "#8ea0bd",
            "font-size": "10",
          },
          formatNumber(t, 1)
        )
      );
    });

    // Axis Titles with Optimization Arrows
    const xArrow = xCrit.direction === "benefit" ? "→ Better" : "← Better";
    const yArrow = yCrit.direction === "benefit" ? "↑ Better" : "↓ Better";
    svg.appendChild(
      svgEl(
        "text",
        {
          x: m.left + plotW / 2,
          y: height - 10,
          "text-anchor": "middle",
          fill: "#cbd5e1",
          "font-size": "11",
          "font-weight": "600",
        },
        `${xCrit.name}${xCrit.unit ? ` (${xCrit.unit})` : ""}  [${xArrow}]`
      )
    );

    const yTitle = svgEl(
      "text",
      {
        x: 16,
        y: m.top + plotH / 2,
        "text-anchor": "middle",
        fill: "#cbd5e1",
        "font-size": "11",
        "font-weight": "600",
        transform: `rotate(-90 16 ${m.top + plotH / 2})`,
      },
      `${yCrit.name}${yCrit.unit ? ` (${yCrit.unit})` : ""}  [${yArrow}]`
    );
    svg.appendChild(yTitle);

    // Ideal Corner Indicator
    const idealX = xCrit.direction === "benefit" ? m.left + plotW - 10 : m.left + 10;
    const idealY = yCrit.direction === "benefit" ? m.top + 16 : m.top + plotH - 10;
    const idealAnchor = xCrit.direction === "benefit" ? "end" : "start";
    svg.appendChild(
      svgEl(
        "text",
        {
          x: idealX,
          y: idealY,
          "text-anchor": idealAnchor,
          fill: "#34d399",
          "font-size": "10",
          "font-weight": "600",
          opacity: "0.85",
        },
        "★ Ideal Corner"
      )
    );

    // 2D Slice Frontier Curve
    const frontier2d = compute2dNonDominatedIds(alts, xCrit, yCrit);
    const frontier2dIds = new Set(frontier2d.map((a) => a.id));
    if (frontier2d.length >= 2) {
      const pathD = frontier2d
        .map((a, idx) => `${idx === 0 ? "M" : "L"}${toX(a.scores[xCrit.id]).toFixed(1)},${toY(a.scores[yCrit.id]).toFixed(1)}`)
        .join(" ");
      svg.appendChild(
        svgEl("path", {
          d: pathD,
          fill: "none",
          stroke: "#34d399",
          "stroke-width": "1.8",
          "stroke-dasharray": "5 4",
          opacity: "0.75",
        })
      );
    }

    // Scatter Points
    alts.forEach((alt) => {
      const px = toX(alt.scores[xCrit.id]);
      const py = toY(alt.scores[yCrit.id]);
      const pInfo = paretoMap.get(alt.id);
      const isFullOptimal = pInfo?.is_pareto_optimal ?? false;
      const is2dOptimal = frontier2dIds.has(alt.id);
      const color = altColors.get(alt.id) || "#38bdf8";
      const rankInfo = rankMap.get(alt.id);

      const g = svgEl("g", { class: "svg-interactive" });

      if (isFullOptimal) {
        g.appendChild(
          svgEl("circle", {
            cx: px.toFixed(1),
            cy: py.toFixed(1),
            r: "10",
            fill: "none",
            stroke: "#34d399",
            "stroke-width": "1.4",
            opacity: "0.65",
          })
        );
      }

      const dot = svgEl("circle", {
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: isFullOptimal ? "6.2" : "5.2",
        fill: isFullOptimal ? color : "#1e293b",
        stroke: color,
        "stroke-width": isFullOptimal ? "2" : "2.2",
      });

      const lblOffsetX = px > m.left + plotW - 76 ? -9 : 9;
      const lblAnchor = lblOffsetX < 0 ? "end" : "start";
      const lbl = svgEl(
        "text",
        {
          x: (px + lblOffsetX).toFixed(1),
          y: (py - 8).toFixed(1),
          "text-anchor": lblAnchor,
          fill: isFullOptimal ? "#f1f5f9" : "#94a3b8",
          "font-size": "10.5",
          "font-weight": isFullOptimal ? "600" : "400",
        },
        truncate(alt.name, 16)
      );

      g.append(dot, lbl);

      g.addEventListener("mouseenter", (ev) => {
        dot.setAttribute("r", "8.5");
        const domBy = pInfo?.dominated_by?.map((id) => altNameMap.get(id) || id).join(", ");
        const domOver = pInfo?.dominates?.map((id) => altNameMap.get(id) || id).join(", ");
        const fullStatus = isFullOptimal
          ? `<span style="color:#34d399">Pareto Optimal</span>`
          : `<span style="color:#fbbf24">Dominated</span>`;
        showTooltip(
          ev,
          `<div class="tooltip-title"><span class="legend-swatch" style="background:${color}"></span>${escapeHtml(alt.name)} (#${rankInfo?.rank ?? "?"})</div>
           <div class="tooltip-row"><span>${escapeHtml(xCrit.name)}</span><strong>${formatNumber(alt.scores[xCrit.id])}${xCrit.unit ? ` ${escapeHtml(xCrit.unit)}` : ""}</strong></div>
           <div class="tooltip-row"><span>${escapeHtml(yCrit.name)}</span><strong>${formatNumber(alt.scores[yCrit.id])}${yCrit.unit ? ` ${escapeHtml(yCrit.unit)}` : ""}</strong></div>
           <div class="tooltip-divider"></div>
           <div class="tooltip-row"><span>Full Space Status</span><strong>${fullStatus}</strong></div>
           <div class="tooltip-row"><span>2D (X,Y) Slice</span><strong>${is2dOptimal ? "On 2D Frontier" : "Dominated in 2D"}</strong></div>
           ${domBy ? `<div class="tooltip-note" style="color:#fbbf24">Dominated by: ${escapeHtml(domBy)}</div>` : ""}
           ${domOver ? `<div class="tooltip-note">Dominates: ${escapeHtml(domOver)}</div>` : ""}`
        );
      });
      g.addEventListener("mousemove", positionTooltip);
      g.addEventListener("mouseleave", () => {
        dot.setAttribute("r", isFullOptimal ? "6.2" : "5.2");
        hideTooltip();
      });

      svg.appendChild(g);
    });

    // Legend strip in top-left/bottom-right inside header note
    const legendGroup = svgEl("g");
    legendGroup.appendChild(
      svgEl(
        "text",
        { x: m.left + 8, y: 16, fill: "#94a3b8", "font-size": "9.8" },
        "◎ Solid + halo = Full Pareto Optimal   ○ Hollow = Dominated   --- 2D Frontier"
      )
    );
    svg.appendChild(legendGroup);

    paretoChart.appendChild(svg);
  }

  // Chart (d): 1-Way Weight Sensitivity Crossover Chart
  function interpolateScoreAtWeight(weights, scores, targetW) {
    if (!weights || weights.length === 0) return 0;
    if (targetW <= weights[0]) return scores[0];
    if (targetW >= weights[weights.length - 1]) return scores[scores.length - 1];
    for (let i = 0; i < weights.length - 1; i++) {
      const w0 = weights[i];
      const w1 = weights[i + 1];
      if (targetW >= w0 && targetW <= w1) {
        const t = w1 === w0 ? 0 : (targetW - w0) / (w1 - w0);
        return scores[i] + t * (scores[i + 1] - scores[i]);
      }
    }
    return scores[0];
  }

  function renderSensitivityChart(data) {
    sensitivityChart.innerHTML = "";
    const problem = data.problem;
    const cid = sensitivityCritSelect.value || problem.criteria[0]?.id;
    const sweep = data.sensitivity?.criteria?.[cid];
    if (!sweep) {
      sensitivitySummary.textContent = "Sensitivity data unavailable.";
      return;
    }

    const alts = problem.alternatives;
    const altColors = getAltColorMap(problem);
    const altNameMap = new Map(alts.map((a) => [a.id, a.name]));

    // Summary note
    const winnerReversals = sweep.thresholds.filter((t) => t.winner_changed);
    if (winnerReversals.length > 0 && sweep.nearest_winner_reversal_weight !== null) {
      const nearest = sweep.nearest_winner_reversal_weight;
      const diffPct = ((nearest - sweep.baseline_weight) * 100).toFixed(1);
      const sign = nearest >= sweep.baseline_weight ? "+" : "";
      sensitivitySummary.textContent = `Current: ${(sweep.baseline_weight * 100).toFixed(1)}% · Nearest winner reversal: ${(nearest * 100).toFixed(1)}% (${sign}${diffPct}%) · ${sweep.thresholds.length} total crossing(s)`;
    } else {
      sensitivitySummary.textContent = `Current: ${(sweep.baseline_weight * 100).toFixed(1)}% · No winner reversal across 0%–100% (${sweep.thresholds.length} lower-rank swap(s))`;
    }

    // Score bounds across all alternatives
    let minS = Infinity;
    let maxS = -Infinity;
    for (const alt of alts) {
      const arr = sweep.scores_by_alternative[alt.id] || [];
      for (const v of arr) {
        if (v < minS) minS = v;
        if (v > maxS) maxS = v;
      }
    }
    const yDom = niceDomain(minS, maxS, 0.08);
    yDom.min = Math.max(0, yDom.min);
    yDom.max = Math.min(1, Math.max(yDom.min + 0.05, yDom.max));
    const tickCount = 5;
    yDom.ticks = Array.from({ length: tickCount }, (_, i) => yDom.min + (i * (yDom.max - yDom.min)) / (tickCount - 1));

    const width = 540;
    const height = 350;
    const m = { left: 56, right: 24, top: 26, bottom: 48 };
    const plotW = width - m.left - m.right;
    const plotH = height - m.top - m.bottom;

    const toX = (w) => m.left + w * plotW;
    const toY = (s) => m.top + plotH - ((s - yDom.min) / (yDom.max - yDom.min)) * plotH;

    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "xMidYMid meet" });

    // Background Plot Box
    svg.appendChild(
      svgEl("rect", {
        x: m.left,
        y: m.top,
        width: plotW,
        height: plotH,
        fill: "#0b1222",
        stroke: "#233252",
        "stroke-width": 1,
      })
    );

    // X Gridlines (0%, 20%, ..., 100%)
    [0, 0.2, 0.4, 0.6, 0.8, 1.0].forEach((wTick) => {
      const x = toX(wTick);
      svg.appendChild(
        svgEl("line", {
          x1: x.toFixed(1),
          y1: m.top,
          x2: x.toFixed(1),
          y2: m.top + plotH,
          stroke: "#1c2944",
          "stroke-dasharray": "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: x.toFixed(1),
            y: m.top + plotH + 16,
            "text-anchor": "middle",
            fill: "#8ea0bd",
            "font-size": "10",
          },
          `${Math.round(wTick * 100)}%`
        )
      );
    });

    // Y Gridlines
    yDom.ticks.forEach((sTick) => {
      const y = toY(sTick);
      svg.appendChild(
        svgEl("line", {
          x1: m.left,
          y1: y.toFixed(1),
          x2: m.left + plotW,
          y2: y.toFixed(1),
          stroke: "#1c2944",
          "stroke-dasharray": "3 3",
        })
      );
      svg.appendChild(
        svgEl(
          "text",
          {
            x: m.left - 8,
            y: (y + 3.5).toFixed(1),
            "text-anchor": "end",
            fill: "#8ea0bd",
            "font-size": "10",
          },
          sTick.toFixed(2)
        )
      );
    });

    // Axis Titles
    svg.appendChild(
      svgEl(
        "text",
        {
          x: m.left + plotW / 2,
          y: height - 10,
          "text-anchor": "middle",
          fill: "#cbd5e1",
          "font-size": "11",
          "font-weight": "600",
        },
        `${sweep.criterion_name} Weight (%)`
      )
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: 15,
          y: m.top + plotH / 2,
          "text-anchor": "middle",
          fill: "#cbd5e1",
          "font-size": "11",
          "font-weight": "600",
          transform: `rotate(-90 15 ${m.top + plotH / 2})`,
        },
        "Weighted-Sum Score"
      )
    );

    // Baseline Weight Reference Line
    const baseX = toX(sweep.baseline_weight);
    svg.appendChild(
      svgEl("line", {
        x1: baseX.toFixed(1),
        y1: m.top,
        x2: baseX.toFixed(1),
        y2: m.top + plotH,
        stroke: "#38bdf8",
        "stroke-width": "1.6",
        "stroke-dasharray": "5 3",
      })
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: Math.min(m.left + plotW - 4, Math.max(m.left + 4, baseX + 4)).toFixed(1),
          y: m.top + 13,
          "text-anchor": baseX > m.left + plotW - 70 ? "end" : "start",
          fill: "#38bdf8",
          "font-size": "9.8",
          "font-weight": "600",
        },
        `Now ${(sweep.baseline_weight * 100).toFixed(1)}%`
      )
    );

    // Alternative Score Lines
    alts.forEach((alt) => {
      const scores = sweep.scores_by_alternative[alt.id] || [];
      if (scores.length === 0) return;
      const color = altColors.get(alt.id) || "#38bdf8";
      const pathD = sweep.weights
        .map((w, idx) => `${idx === 0 ? "M" : "L"}${toX(w).toFixed(1)},${toY(scores[idx]).toFixed(1)}`)
        .join(" ");
      svg.appendChild(
        svgEl("path", {
          d: pathD,
          fill: "none",
          stroke: color,
          "stroke-width": "2.2",
          "stroke-linejoin": "round",
        })
      );
    });

    // Rank Reversal Threshold Markers
    sweep.thresholds.forEach((th) => {
      const tx = toX(th.weight);
      const refAlt = th.swapped_pairs?.[0]?.[0] || th.before_winner;
      const scores = sweep.scores_by_alternative[refAlt] || [];
      const crossScore = interpolateScoreAtWeight(sweep.weights, scores, th.weight);
      const ty = toY(crossScore);
      const markerColor = th.winner_changed ? "#fbbf24" : "#a78bfa";

      svg.appendChild(
        svgEl("line", {
          x1: tx.toFixed(1),
          y1: m.top,
          x2: tx.toFixed(1),
          y2: m.top + plotH,
          stroke: markerColor,
          "stroke-width": th.winner_changed ? "1.3" : "1",
          "stroke-dasharray": "2 3",
          opacity: th.winner_changed ? "0.85" : "0.55",
        })
      );

      // Diamond at crossing
      const dSize = th.winner_changed ? 5.5 : 4;
      svg.appendChild(
        svgEl("polygon", {
          points: `${tx},${ty - dSize} ${tx + dSize},${ty} ${tx},${ty + dSize} ${tx - dSize},${ty}`,
          fill: markerColor,
          stroke: "#080d1a",
          "stroke-width": "1.2",
        })
      );
    });

    // Interactive Crosshair Layer
    const crosshair = svgEl("line", {
      x1: m.left,
      y1: m.top,
      x2: m.left,
      y2: m.top + plotH,
      stroke: "#cbd5e1",
      "stroke-width": "1",
      "stroke-dasharray": "2 2",
      visibility: "hidden",
    });
    svg.appendChild(crosshair);

    const hoverDots = alts.map((alt) => {
      const dot = svgEl("circle", {
        cx: 0,
        cy: 0,
        r: "4.2",
        fill: altColors.get(alt.id) || "#38bdf8",
        stroke: "#080d1a",
        "stroke-width": "1.5",
        visibility: "hidden",
      });
      svg.appendChild(dot);
      return { alt, dot };
    });

    const overlay = svgEl("rect", {
      x: m.left,
      y: m.top,
      width: plotW,
      height: plotH,
      fill: "transparent",
      style: "cursor: crosshair;",
    });

    overlay.addEventListener("mousemove", (ev) => {
      const rect = svg.getBoundingClientRect();
      const scaleX = width / rect.width;
      const svgX = (ev.clientX - rect.left) * scaleX;
      const rawW = Math.max(0, Math.min(1, (svgX - m.left) / plotW));

      // Nearest step index
      let bestIdx = 0;
      let bestDist = Infinity;
      sweep.weights.forEach((w, idx) => {
        const d = Math.abs(w - rawW);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });

      const snappedW = sweep.weights[bestIdx];
      const cxPos = toX(snappedW);
      crosshair.setAttribute("x1", cxPos.toFixed(1));
      crosshair.setAttribute("x2", cxPos.toFixed(1));
      crosshair.setAttribute("visibility", "visible");

      const entries = hoverDots.map(({ alt, dot }) => {
        const s = sweep.scores_by_alternative[alt.id][bestIdx];
        const r = sweep.ranks_by_alternative[alt.id][bestIdx];
        dot.setAttribute("cx", cxPos.toFixed(1));
        dot.setAttribute("cy", toY(s).toFixed(1));
        dot.setAttribute("visibility", "visible");
        return { alt, s, r, color: altColors.get(alt.id) || "#38bdf8" };
      });

      entries.sort((a, b) => a.r - b.r || b.s - a.s);
      const rowsHtml = entries
        .map(
          (e) =>
            `<div class="tooltip-row"><span><span class="legend-swatch" style="display:inline-block;margin-right:5px;background:${e.color}"></span>#${e.r} ${escapeHtml(truncate(e.alt.name, 18))}</span><strong>${e.s.toFixed(4)}</strong></div>`
        )
        .join("");

      const nearbyThreshold = sweep.thresholds.find((t) => Math.abs(t.weight - snappedW) <= 0.025);
      let thresholdHtml = "";
      if (nearbyThreshold) {
        const swapText = nearbyThreshold.swapped_pairs
          .map(([a, b]) => `${altNameMap.get(a) || a} ↔ ${altNameMap.get(b) || b}`)
          .join(", ");
        thresholdHtml = `<div class="tooltip-divider"></div>
          <div class="tooltip-note" style="color:${nearbyThreshold.winner_changed ? "#fbbf24" : "#a78bfa"}">
            ${nearbyThreshold.winner_changed ? "★ Winner Reversal" : "Rank Swap"} @ ${(nearbyThreshold.weight * 100).toFixed(1)}%: ${escapeHtml(swapText)}
          </div>`;
      }

      showTooltip(
        ev,
        `<div class="tooltip-title">${escapeHtml(sweep.criterion_name)} = ${(snappedW * 100).toFixed(1)}%</div>
         ${rowsHtml}${thresholdHtml}`
      );
    });

    overlay.addEventListener("mouseleave", () => {
      crosshair.setAttribute("visibility", "hidden");
      hoverDots.forEach(({ dot }) => dot.setAttribute("visibility", "hidden"));
      hideTooltip();
    });

    svg.appendChild(overlay);

    // Legend strip in top-right of chart
    svg.appendChild(
      svgEl(
        "text",
        { x: m.left + plotW - 6, y: 16, "text-anchor": "end", fill: "#94a3b8", "font-size": "9.8" },
        "◆ Amber = Winner Reversal   ◆ Violet = Lower Rank Swap"
      )
    );

    sensitivityChart.appendChild(svg);
  }

  // Orchestration
  function renderEvaluation(data, { rebuildInputs = true } = {}) {
    currentProblem = data.problem;
    lastEval = data;
    scenarioDesc.textContent = currentProblem.description || currentProblem.name || "Decision analysis scenario";

    if (rebuildInputs) {
      populateAxisSelectors(currentProblem);
      renderWeights(currentProblem, data.normalized_weights);
      renderDecisionMatrix(currentProblem, data.pareto);
      renderPairwiseMatrix(currentProblem, data.pairwise);
    } else {
      syncWeightSlidersDom();
      syncMatrixParetoBadges(currentProblem, data.pareto);
      syncPairwiseWeightsDom(currentProblem, data.pairwise);
    }

    renderAhpMetrics(data.pairwise);
    renderKpis(data);
    renderRankingsTable(data);
    renderRadarChart(data);
    renderStackedBarChart(data);
    renderParetoChart(data);
    renderSensitivityChart(data);
  }

  async function loadFixture(name) {
    const seq = ++evalSeq;
    try {
      const res = await fetch(`/api/evaluate?fixture=${encodeURIComponent(name)}`);
      const data = await res.json();
      if (seq !== evalSeq) return;
      if (!res.ok) {
        showError(data.error || "Failed to evaluate fixture.");
        return;
      }
      showError(null);
      hiddenRadarAlts.clear();
      highlightedCriterion = null;
      renderEvaluation(data, { rebuildInputs: true });
    } catch (err) {
      if (seq === evalSeq) showError(`Network error: ${err.message}`);
    }
  }

  function scheduleEvaluate(opts = { rebuildInputs: false }, delayMs = 45) {
    if (evalTimer) clearTimeout(evalTimer);
    evalTimer = setTimeout(() => {
      evalTimer = null;
      evaluateCurrent(opts);
    }, delayMs);
  }

  async function evaluateCurrent({ rebuildInputs = false } = {}) {
    if (!currentProblem) return;
    const seq = ++evalSeq;
    try {
      const res = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(currentProblem),
      });
      const data = await res.json();
      if (seq !== evalSeq) return;
      if (!res.ok) {
        showError(data.error || "Evaluation error.");
        return;
      }
      showError(null);
      renderEvaluation(data, { rebuildInputs });
    } catch (err) {
      if (seq === evalSeq) showError(`Network error: ${err.message}`);
    }
  }

  // Event Listeners
  fixtureSelect.addEventListener("change", () => loadFixture(fixtureSelect.value));
  resetScenarioBtn.addEventListener("click", () => {
    if (fixtureSelect.value) loadFixture(fixtureSelect.value);
  });

  function buildDecisionReport(evalData) {
    const sensitivityThresholds = {};
    for (const [cid, sweep] of Object.entries(evalData.sensitivity?.criteria || {})) {
      sensitivityThresholds[cid] = {
        criterion_name: sweep.criterion_name,
        baseline_weight: sweep.baseline_weight,
        nearest_winner_reversal_weight: sweep.nearest_winner_reversal_weight,
        winner_reversal_weights: sweep.winner_reversal_weights,
        thresholds: sweep.thresholds,
      };
    }
    return {
      exported_at: new Date().toISOString(),
      inputs: currentProblem || evalData.problem,
      weights: {
        normalized_criteria_weights: evalData.normalized_weights,
        ahp_weights: evalData.pairwise?.ahp_weights || null,
        geometric_mean_weights: evalData.pairwise?.geometric_mean_weights || null,
        ahp_consistency_ratio: evalData.pairwise?.consistency_ratio ?? null,
      },
      rankings: {
        weighted_sum: evalData.rankings || [],
        topsis: evalData.topsis?.rankings || [],
        ahp: evalData.ahp?.rankings || [],
        comparison: evalData.comparison?.rows || [],
      },
      sensitivity_thresholds: sensitivityThresholds,
      pareto: evalData.pareto || null,
    };
  }

  exportJsonBtn.addEventListener("click", () => {
    if (!lastEval) return;
    const report = buildDecisionReport(lastEval);
    const blob = new Blob([JSON.stringify(report, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const slug = (currentProblem?.name || "mcda-decision-report")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "mcda-decision-report";
    link.href = url;
    link.download = `${slug}-report.json`;
    link.click();
    URL.revokeObjectURL(url);
  });

  equalWeightsBtn.addEventListener("click", () => {
    if (!currentProblem || currentProblem.criteria.length === 0) return;
    const w = 1 / currentProblem.criteria.length;
    currentProblem.criteria.forEach((c) => {
      c.weight = Number(w.toFixed(6));
    });
    syncWeightSlidersDom();
    evaluateCurrent({ rebuildInputs: false });
  });

  applyAhpBtn.addEventListener("click", () => {
    if (!currentProblem || !lastEval?.pairwise?.ahp_weights) return;
    for (const c of currentProblem.criteria) {
      const w = lastEval.pairwise.ahp_weights[c.id];
      if (typeof w === "number") c.weight = Number(w.toFixed(6));
    }
    syncWeightSlidersDom();
    evaluateCurrent({ rebuildInputs: false });
  });

  applyPairwiseBtn.addEventListener("click", () => {
    if (!currentProblem || !lastEval?.pairwise?.geometric_mean_weights) return;
    for (const c of currentProblem.criteria) {
      const w = lastEval.pairwise.geometric_mean_weights[c.id];
      if (typeof w === "number") c.weight = Number(w.toFixed(6));
    }
    syncWeightSlidersDom();
    evaluateCurrent({ rebuildInputs: false });
  });

  initPairwiseBtn.addEventListener("click", () => {
    if (!currentProblem || currentProblem.criteria.length === 0) return;
    const norm = lastEval?.normalized_weights || {};
    const weights = currentProblem.criteria.map((c) => Math.max(0.01, norm[c.id] ?? c.weight ?? 0.01));
    currentProblem.pairwise_matrix = weights.map((wi) =>
      weights.map((wj) => Number((wi / wj).toFixed(4)))
    );
    evaluateCurrent({ rebuildInputs: true });
  });

  addAltBtn.addEventListener("click", () => {
    if (!currentProblem) return;
    const existingIds = new Set(currentProblem.alternatives.map((a) => a.id));
    while (existingIds.has(`alt-${nextAltCounter}`)) {
      nextAltCounter++;
    }
    const newId = `alt-${nextAltCounter}`;
    const newName = `Option ${currentProblem.alternatives.length + 1}`;
    nextAltCounter++;

    const scores = {};
    for (const c of currentProblem.criteria) {
      const colVals = currentProblem.alternatives
        .map((a) => Number(a.scores[c.id]))
        .filter((v) => Number.isFinite(v));
      if (colVals.length === 0) {
        scores[c.id] = 0;
      } else {
        const mean = colVals.reduce((acc, v) => acc + v, 0) / colVals.length;
        const allInts = colVals.every((v) => Number.isInteger(v));
        scores[c.id] = allInts ? Math.round(mean) : Number(mean.toFixed(2));
      }
    }

    currentProblem.alternatives.push({
      id: newId,
      name: newName,
      scores,
    });
    evaluateCurrent({ rebuildInputs: true });
  });

  paretoXSelect.addEventListener("change", () => {
    if (lastEval) renderParetoChart(lastEval);
  });

  paretoYSelect.addEventListener("change", () => {
    if (lastEval) renderParetoChart(lastEval);
  });

  sensitivityCritSelect.addEventListener("change", () => {
    if (lastEval) renderSensitivityChart(lastEval);
  });

  // Init
  async function init() {
    try {
      const res = await fetch("/api/fixtures");
      const data = await res.json();
      fixtureSelect.innerHTML = "";
      for (const f of data.fixtures) {
        const opt = document.createElement("option");
        opt.value = f;
        opt.textContent = f;
        fixtureSelect.appendChild(opt);
      }
      if (data.fixtures.length > 0) {
        await loadFixture(data.fixtures[0]);
      }
    } catch (err) {
      showError(`Failed to load scenario list: ${err.message}`);
    }
  }

  init();
})();

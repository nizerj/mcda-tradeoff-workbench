const fixtureSelect = document.getElementById("fixture-select");
const applyPairwiseBtn = document.getElementById("apply-pairwise-btn");
const errorBanner = document.getElementById("error-banner");
const weightsList = document.getElementById("weights-list");
const matrixTable = document.getElementById("matrix-table");
const rankingBody = document.querySelector("#ranking-table tbody");
const pairwiseTable = document.getElementById("pairwise-table");
const barChart = document.getElementById("bar-chart");

const PALETTE = ["#2563eb", "#059669", "#d97706", "#9333ea", "#dc2626", "#0891b2"];

let currentProblem = null;
let lastPairwise = null;

function showError(msg) {
  if (!msg) {
    errorBanner.classList.add("hidden");
    errorBanner.textContent = "";
    return;
  }
  errorBanner.classList.remove("hidden");
  errorBanner.textContent = msg;
}

function renderWeights(problem, normWeights) {
  weightsList.innerHTML = "";
  problem.criteria.forEach((c) => {
    const row = document.createElement("div");
    row.className = "weight-row";

    const lbl = document.createElement("span");
    lbl.textContent = `${c.name}${c.unit ? ` (${c.unit})` : ""}`;

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "1";
    slider.value = String(Math.round(c.weight * 100));
    slider.addEventListener("input", () => {
      c.weight = Math.max(0.01, Number(slider.value) / 100);
      evaluateCurrent();
    });

    const pct = document.createElement("span");
    pct.className = "num";
    pct.textContent = `${((normWeights[c.id] || 0) * 100).toFixed(1)}%`;

    const badge = document.createElement("span");
    badge.className = "dir-badge";
    badge.textContent = c.direction;

    row.append(lbl, slider, pct, badge);
    weightsList.appendChild(row);
  });
}

function renderDecisionMatrix(problem) {
  matrixTable.innerHTML = "";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  headRow.innerHTML = "<th>Alternative</th>" + problem.criteria.map((c) => `<th class="num">${c.name}</th>`).join("");
  thead.appendChild(headRow);
  matrixTable.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const alt of problem.alternatives) {
    const tr = document.createElement("tr");
    const tdName = document.createElement("td");
    tdName.textContent = alt.name;
    tr.appendChild(tdName);

    for (const c of problem.criteria) {
      const td = document.createElement("td");
      td.className = "num";
      const inp = document.createElement("input");
      inp.type = "number";
      inp.step = "any";
      inp.className = "score-input";
      inp.value = String(alt.scores[c.id]);
      inp.addEventListener("change", () => {
        const val = Number(inp.value);
        if (Number.isFinite(val)) {
          alt.scores[c.id] = val;
          evaluateCurrent();
        }
      });
      td.appendChild(inp);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  matrixTable.appendChild(tbody);
}

function renderRankings(rankings) {
  rankingBody.innerHTML = "";
  for (const item of rankings) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>#${item.rank}</td>
      <td>${item.alternative_name}</td>
      <td class="num">${item.total_score.toFixed(4)}</td>
    `;
    rankingBody.appendChild(tr);
  }
}

function renderStackedBarChart(problem, rankings) {
  barChart.innerHTML = "";
  const svgNS = "http://www.w3.org/2000/svg";
  const width = 560;
  const rowH = 34;
  const padL = 160;
  const padR = 54;
  const legendH = 28;
  const height = legendH + rankings.length * rowH + 14;

  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

  // Legend
  let lx = 8;
  problem.criteria.forEach((c, idx) => {
    const color = PALETTE[idx % PALETTE.length];
    const rect = document.createElementNS(svgNS, "rect");
    rect.setAttribute("x", String(lx));
    rect.setAttribute("y", "6");
    rect.setAttribute("width", "10");
    rect.setAttribute("height", "10");
    rect.setAttribute("fill", color);

    const txt = document.createElementNS(svgNS, "text");
    txt.setAttribute("x", String(lx + 14));
    txt.setAttribute("y", "15");
    txt.setAttribute("font-size", "10");
    txt.setAttribute("fill", "#334155");
    txt.textContent = c.id;
    svg.append(rect, txt);
    lx += 14 + c.id.length * 6.5 + 14;
  });

  const barMaxW = width - padL - padR;

  rankings.forEach((item, rIdx) => {
    const y = legendH + rIdx * rowH;
    const label = document.createElementNS(svgNS, "text");
    label.setAttribute("x", "4");
    label.setAttribute("y", String(y + 17));
    label.setAttribute("font-size", "11");
    label.setAttribute("fill", "#1b2430");
    label.textContent = `${item.rank}. ${item.alternative_name}`;
    svg.appendChild(label);

    let xCursor = padL;
    problem.criteria.forEach((c, cIdx) => {
      const segW = (item.weighted_contributions[c.id] || 0) * barMaxW;
      if (segW > 0.5) {
        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", xCursor.toFixed(1));
        rect.setAttribute("y", String(y + 5));
        rect.setAttribute("width", segW.toFixed(1));
        rect.setAttribute("height", "18");
        rect.setAttribute("fill", PALETTE[cIdx % PALETTE.length]);
        svg.appendChild(rect);
      }
      xCursor += segW;
    });

    const scoreTxt = document.createElementNS(svgNS, "text");
    scoreTxt.setAttribute("x", String(xCursor + 6));
    scoreTxt.setAttribute("y", String(y + 18));
    scoreTxt.setAttribute("font-size", "11");
    scoreTxt.setAttribute("fill", "#334155");
    scoreTxt.textContent = item.total_score.toFixed(3);
    svg.appendChild(scoreTxt);
  });

  barChart.appendChild(svg);
}

function renderPairwise(problem, pairwise) {
  pairwiseTable.innerHTML = "";
  if (!pairwise) {
    pairwiseTable.innerHTML = "<tr><td class='muted'>No pairwise matrix defined for this scenario.</td></tr>";
    applyPairwiseBtn.disabled = true;
    return;
  }
  applyPairwiseBtn.disabled = false;

  const thead = document.createElement("thead");
  const hRow = document.createElement("tr");
  hRow.innerHTML = "<th>Criterion</th>" + problem.criteria.map((c) => `<th class="num">${c.id}</th>`).join("") + "<th class='num'>Geo-Mean W</th>";
  thead.appendChild(hRow);
  pairwiseTable.appendChild(thead);

  const tbody = document.createElement("tbody");
  pairwise.matrix.forEach((row, i) => {
    const cid = problem.criteria[i].id;
    const tr = document.createElement("tr");
    tr.innerHTML =
      `<td><strong>${cid}</strong></td>` +
      row.map((v) => `<td class="num">${v.toFixed(2)}</td>`).join("") +
      `<td class="num"><strong>${pairwise.geometric_mean_weights[cid].toFixed(3)}</strong></td>`;
    tbody.appendChild(tr);
  });
  pairwiseTable.appendChild(tbody);
}

function renderEvaluation(data) {
  currentProblem = data.problem;
  lastPairwise = data.pairwise;
  renderWeights(currentProblem, data.normalized_weights);
  renderDecisionMatrix(currentProblem);
  renderStackedBarChart(currentProblem, data.rankings);
  renderRankings(data.rankings);
  renderPairwise(currentProblem, data.pairwise);
}

async function loadFixture(name) {
  const res = await fetch(`/api/evaluate?fixture=${encodeURIComponent(name)}`);
  const data = await res.json();
  if (!res.ok) {
    showError(data.error || "Failed to evaluate fixture.");
    return;
  }
  showError(null);
  renderEvaluation(data);
}

async function evaluateCurrent() {
  if (!currentProblem) return;
  const res = await fetch("/api/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(currentProblem),
  });
  const data = await res.json();
  if (!res.ok) {
    showError(data.error || "Evaluation error.");
    return;
  }
  showError(null);
  renderEvaluation(data);
}

applyPairwiseBtn.addEventListener("click", () => {
  if (!currentProblem || !lastPairwise) return;
  for (const c of currentProblem.criteria) {
    const w = lastPairwise.geometric_mean_weights[c.id];
    if (typeof w === "number") c.weight = w;
  }
  evaluateCurrent();
});

fixtureSelect.addEventListener("change", () => loadFixture(fixtureSelect.value));

async function init() {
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
}

init();

const maxDays = 30;
let incidentCache = null;
let incidentCacheTime = 0;
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

async function fetchReportData(key, url, meta = {}) {
  try {
    const response = await fetch("logs/" + key + "_report.log", { cache: "no-cache" });
    let statusLines = "";
    if (response.ok) {
      statusLines = await response.text();
    }

    const normalized = normalizeData(statusLines);
    return { key, url, meta, normalized };
  } catch (error) {
    console.error(`Failed to load report for ${key}:`, error);
    return { key, url, meta, normalized: { upTime: "--%" } };
  }
}

function constructStatusStream(key, url, uptimeData, meta = {}) {
  const isRecentLatest =
    uptimeData.latestVal != null &&
    uptimeData.latestTime != null &&
    (Date.now() - uptimeData.latestTime) < 24 * 3600 * 1000;
  const lastSet = uptimeData[0] != null ? uptimeData[0] : (isRecentLatest ? uptimeData.latestVal : null);
  const color = getColor(lastSet);
  const displayName = meta.name || key;
  const displayUrl = meta.displayUrl || url;

  const container = templatize("statusContainerTemplate", {
    title: displayName,
    url: displayUrl,
    color: color,
    status: getStatusText(color),
    upTime: uptimeData.upTime,
  });

  const urlContainer = container.querySelector(".sectionUrl");
  if (urlContainer) {
    urlContainer.textContent = "";
    if (typeof displayUrl === "string" && /^https?:\/\//i.test(displayUrl)) {
      const link = document.createElement("a");
      link.href = displayUrl;
      link.textContent = displayUrl;
      urlContainer.appendChild(link);
    } else {
      urlContainer.textContent = displayUrl;
    }
  }

  let hasIncidentInWindow = false;
  for (var jj = 0; jj < maxDays; jj++) {
    if (uptimeData[jj] != null && uptimeData[jj] < 1) {
      hasIncidentInWindow = true;
      break;
    }
  }

  if (hasIncidentInWindow) {
    let streamContainer = templatize("statusStreamContainerTemplate");
    for (var ii = maxDays - 1; ii >= 0; ii--) {
      let line = constructStatusLine(key, ii, uptimeData[ii]);
      streamContainer.appendChild(line);
    }
    container.appendChild(streamContainer);
  } else {
    container.classList.add("compact");
  }

  return container;
}

function constructStatusLine(key, relDay, upTimeArray) {
  let date = new Date();
  date.setDate(date.getDate() - relDay);

  return constructStatusSquare(key, date, upTimeArray);
}

function getColor(uptimeVal) {
  return uptimeVal == null
    ? "nodata"
    : uptimeVal == 1
    ? "success"
    : uptimeVal < 0.3
    ? "failure"
    : "partial";
}

function constructStatusSquare(key, date, uptimeVal) {
  const color = getColor(uptimeVal);
  let square = templatize("statusSquareTemplate", {
    color: color,
    tooltip: getTooltip(key, date, color),
  });

  // Use event delegation instead of individual listeners for better performance
  square.addEventListener("pointerenter", () => {
    showTooltip(square, key, date, color);
  });
  square.addEventListener("pointerleave", hideTooltip);
  return square;
}

let cloneId = 0;
function templatize(templateId, parameters) {
  let clone = document.getElementById(templateId).cloneNode(true);
  clone.id = "template_clone_" + cloneId++;
  if (!parameters) {
    return clone;
  }

  applyTemplateSubstitutions(clone, parameters);
  return clone;
}

function applyTemplateSubstitutions(node, parameters) {
  const attributes = node.getAttributeNames();
  for (var ii = 0; ii < attributes.length; ii++) {
    const attr = attributes[ii];
    const attrVal = node.getAttribute(attr);
    node.setAttribute(attr, templatizeString(attrVal, parameters));
  }

  if (node.childElementCount == 0) {
    node.innerText = templatizeString(node.innerText, parameters);
  } else {
    const children = Array.from(node.children);
    children.forEach((n) => {
      applyTemplateSubstitutions(n, parameters);
    });
  }
}

function templatizeString(text, parameters) {
  if (parameters) {
    for (const [key, val] of Object.entries(parameters)) {
      text = text.replaceAll("$" + key, val);
    }
  }
  return text;
}

function getStatusText(color) {
  return color == "nodata"
    ? "No Data Available"
    : color == "success"
    ? "Fully Operational"
    : color == "failure"
    ? "Major Outage"
    : color == "partial"
    ? "Partial Outage"
    : "Unknown";
}

function getStatusDescriptiveText(color) {
  return color == "nodata"
    ? "No Data Available: Health check was not performed."
    : color == "success"
    ? "No downtime recorded on this day."
    : color == "failure"
    ? "Major outages recorded on this day."
    : color == "partial"
    ? "Partial outages recorded on this day."
    : "Unknown";
}

function getTooltip(key, date, quartile, color) {
  let statusText = getStatusText(color);
  return `${key} | ${date.toDateString()} : ${quartile} : ${statusText}`;
}

function create(tag, className) {
  let element = document.createElement(tag);
  element.className = className;
  return element;
}

function normalizeData(statusLines) {
  const rows = statusLines.split("\n");
  const dateNormalized = splitRowsByDate(rows);

  let relativeDateMap = {};
  const now = Date.now();
  for (const [key, val] of Object.entries(dateNormalized)) {
    if (key == "upTime" || key == "latestTime" || key == "latestVal") {
      continue;
    }

    const relDays = getRelativeDays(now, new Date(key).getTime());
    relativeDateMap[relDays] = getDayAverage(val);
  }

  relativeDateMap.upTime = dateNormalized.upTime;
  relativeDateMap.latestTime = dateNormalized.latestTime;
  relativeDateMap.latestVal = dateNormalized.latestVal;
  return relativeDateMap;
}

function getDayAverage(val) {
  if (!val || val.length == 0) {
    return null;
  } else {
    return val.reduce((a, v) => a + v) / val.length;
  }
}

function getRelativeDays(date1, date2) {
  return Math.floor(Math.abs((date1 - date2) / (24 * 3600 * 1000)));
}

function splitRowsByDate(rows) {
  let dateValues = {};
  let sum = 0,
    count = 0;
  let latestTime = null,
    latestVal = null;
  for (var ii = 0; ii < rows.length; ii++) {
    const row = rows[ii];
    if (!row) {
      continue;
    }

    const [dateTimeStr, resultStr] = row.split(",", 2);
    const ts = Date.parse(dateTimeStr.replace(/-/g, "/") + " GMT");
    const dateTime = new Date(ts);
    const dateStr = dateTime.toDateString();

    let resultArray = dateValues[dateStr];
    if (!resultArray) {
      resultArray = [];
      dateValues[dateStr] = resultArray;
      if (dateValues.length > maxDays) {
        break;
      }
    }

    let result = 0;
    if (resultStr.trim() == "success") {
      result = 1;
    }
    sum += result;
    count++;

    if (!Number.isNaN(ts) && (latestTime == null || ts >= latestTime)) {
      latestTime = ts;
      latestVal = result;
    }

    resultArray.push(result);
  }

  const upTime = count ? ((sum / count) * 100).toFixed(2) + "%" : "--%";
  dateValues.upTime = upTime;
  dateValues.latestTime = latestTime;
  dateValues.latestVal = latestVal;
  return dateValues;
}

let tooltipTimeout = null;
function showTooltip(element, key, date, color) {
  clearTimeout(tooltipTimeout);
  const toolTipDiv = document.getElementById("tooltip");

  document.getElementById("tooltipDateTime").innerText = date.toDateString();
  document.getElementById("tooltipDescription").innerText =
    getStatusDescriptiveText(color);

  const statusDiv = document.getElementById("tooltipStatus");
  statusDiv.innerText = getStatusText(color);
  statusDiv.className = color;

  toolTipDiv.style.top = element.offsetTop + element.offsetHeight + 10;
  toolTipDiv.style.left =
    element.offsetLeft + element.offsetWidth / 2 - toolTipDiv.offsetWidth / 2;
  toolTipDiv.style.opacity = "1";
}

function hideTooltip() {
  tooltipTimeout = setTimeout(() => {
    const toolTipDiv = document.getElementById("tooltip");
    toolTipDiv.style.opacity = "0";
  }, 1000);
}

async function genAllReports() {
  const loadingIndicator = document.getElementById("loadingIndicator");
  const reportsRoot = document.getElementById("reports");

  try {
    const [configRes, servicesRes] = await Promise.all([
      fetch("urls.cfg", { cache: "no-cache" }),
      fetch("services.json", { cache: "no-cache" }).catch(() => null),
    ]);
    const configText = await configRes.text();
    let servicesMeta = {};
    if (servicesRes && servicesRes.ok) {
      try {
        servicesMeta = await servicesRes.json();
      } catch (e) {
        console.error("Failed to parse services.json:", e);
      }
    }

    const entries = configText
      .split("\n")
      .map(line => line.trim())
      .filter(line => line && !line.startsWith("#"))
      .map(line => {
        const eqIndex = line.indexOf("=");
        if (eqIndex === -1) return null;
        const key = line.slice(0, eqIndex).trim();
        const url = line.slice(eqIndex + 1).trim();
        return key && url ? { key, url, meta: servicesMeta[key] || {} } : null;
      })
      .filter(Boolean);

    const results = await Promise.all(
      entries.map(({ key, url, meta }) => fetchReportData(key, url, meta))
    );

    const groupOrder = [];
    const grouped = new Map();
    for (const item of results) {
      const groupName = item.meta.group || "Services";
      if (!grouped.has(groupName)) {
        grouped.set(groupName, []);
        groupOrder.push(groupName);
      }
      grouped.get(groupName).push(item);
    }

    reportsRoot.innerHTML = "";
    for (const groupName of groupOrder) {
      const section = create("section", "serviceGroup");
      const heading = create("h3", "groupHeading");
      heading.textContent = groupName;
      const grid = create("div", "groupGrid");

      for (const item of grouped.get(groupName)) {
        grid.appendChild(
          constructStatusStream(item.key, item.url, item.normalized, item.meta)
        );
      }

      section.appendChild(heading);
      section.appendChild(grid);
      reportsRoot.appendChild(section);
    }
  } finally {
    // Hide loading indicator after reports are loaded
    if (loadingIndicator) {
      loadingIndicator.style.display = 'none';
    }
  }
}


async function genIncidentReport() {
  // Check cache first
  const now = Date.now();
  if (incidentCache && (now - incidentCacheTime) < CACHE_DURATION) {
    renderIncidents(incidentCache);
    return;
  }

  const response = await fetch("incidents.json", { cache: "no-cache" });
  if (response.ok) {
    const json = await response.json();
    incidentCache = json;
    incidentCacheTime = now;
    renderIncidents(json);
  }
}

function renderIncidents(json) {
  try {
    const activeContainer = document.getElementById("activeIncidentReports");
    const pastContainer = document.getElementById("pastIncidentReports");

    // Render active incidents
    if (json.active && json.active.length > 0) {
      activeContainer.innerHTML = json.active.map(incident => `
        <div class="incident-item">
          <div class="incident-header">
            <span class="incident-date">${formatDate(incident.date)}</span>
            ${incident.service ? `<span class="incident-service">${incident.service}</span>` : ''}
            ${incident.status ? `<span class="incident-status status-${incident.status}">${incident.status}</span>` : ''}
          </div>
          <div class="incident-title">${incident.title}</div>
          <div class="incident-description">${incident.description}</div>
          ${incident.eta ? `<div class="incident-eta">ETA: ${formatDateTime(incident.eta)}</div>` : ''}
        </div>
      `).join('');

      setTimeout(() => {
        document.getElementById("incidents").scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 500);
    } else {
      activeContainer.innerHTML = '<div class="incident-none">All systems operational</div>';
    }

    // Render resolved incidents
    if (json.resolved && json.resolved.length > 0) {
      pastContainer.innerHTML = json.resolved.map(incident => `
        <div class="incident-item resolved">
          <div class="incident-header">
            <span class="incident-date">${formatDate(incident.date)}</span>
            ${incident.service ? `<span class="incident-service">${incident.service}</span>` : ''}
          </div>
          <div class="incident-title">${incident.title}</div>
          <div class="incident-description">${incident.description}</div>
          <div class="incident-resolved">${incident.resolved}</div>
        </div>
      `).join('');
    } else {
      pastContainer.innerHTML = '<div class="incident-none">No past incidents</div>';
    }
  } catch (e) {
    console.log(e.message);
  }
}

function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short'
  });
}

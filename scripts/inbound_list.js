/* @meta
{
  "name": "lpt/inbound_list",
  "description": "List inbound resumes on Liepin recruiter site by intercepting the real resume/apply XHR.",
  "domain": "lpt.liepin.com",
  "args": {
    "status": { "required": false, "description": "One of unprocessed, passed, rejected, filtered. Defaults to unprocessed." },
    "page_url": { "required": false, "description": "Custom inbound page URL, defaults to https://lpt.liepin.com/resume/apply" },
    "timeout_ms": { "required": false, "description": "How long to wait for the inbound list XHR, defaults to 12000" }
  },
  "readOnly": true
}
*/

async function run(args) {
  const pageUrl = args?.page_url || "https://lpt.liepin.com/resume/apply";
  const timeoutMs = Math.max(3000, parseInt(args?.timeout_ms || "12000", 10));
  const targetStatus = normalizeStatus(args?.status);

  if (!location.href.startsWith(pageUrl)) {
    location.href = pageUrl;
    return {
      pending: true,
      message: "Navigating to the inbound resume page, run again after the page finishes loading."
    };
  }

  installInboundProbe();

  const baseline = window.__lptInboundProbe.logs.length;
  await triggerInboundRefresh(targetStatus);

  const entry = await waitForInboundResponse(baseline, timeoutMs);
  if (!entry) {
    return {
      source: "dom_fallback",
      status: targetStatus,
      warning: "Timed out waiting for com.liepin.rapply.platform.e.serch-by-usere.v2, falling back to visible cards.",
      candidates: extractVisibleCards(),
      currentUrl: location.href
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(entry.responseText || "{}");
  } catch (error) {
    return {
      error: "Failed to parse inbound list response JSON.",
      details: String(error),
      responsePreview: (entry.responseText || "").slice(0, 500)
    };
  }

  if (parsed.flag !== 1) {
    return {
      error: parsed.msg || "Inbound list API returned failure.",
      code: parsed.code,
      raw: parsed
    };
  }

  const decodedBody = decodeFormBody(entry.requestBody || "");
  const candidateArray = findCandidateArray(parsed) || [];
  const totalCount = findTotalCount(parsed, candidateArray.length);

  return {
    source: "page_xhr",
    status: targetStatus,
    requestContext: {
      url: entry.url,
      method: entry.method,
      applyCondition: decodedBody.applyCondition || null
    },
    totalCount,
    count: candidateArray.length,
    candidates: candidateArray.map(normalizeInboundCandidate),
    currentUrl: location.href
  };
}

function installInboundProbe() {
  if (window.__lptInboundProbe?.installed) {
    return;
  }

  const logs = [];
  const push = (entry) => {
    logs.push(entry);
    if (logs.length > 50) logs.shift();
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__lptInboundMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptInboundMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!url.includes("com.liepin.rapply.platform.e.serch-by-usere.v2")) return;

      push({
        url,
        method: meta.method || "POST",
        requestBody: typeof body === "string" ? body : "",
        status: this.status,
        responseText: typeof this.responseText === "string" ? this.responseText : ""
      });
    });
    return originalSend.call(this, body);
  };

  window.__lptInboundProbe = {
    installed: true,
    logs
  };
}

async function triggerInboundRefresh(targetStatus) {
  const current = getSelectedStatus();
  if (current !== targetStatus) {
    clickStatus(targetStatus);
    return;
  }

  const alternate = targetStatus === "unprocessed" ? "passed" : "unprocessed";
  clickStatus(alternate);
  await sleep(400);
  clickStatus(targetStatus);
}

function normalizeStatus(input) {
  const value = String(input || "unprocessed").trim().toLowerCase();
  const aliases = {
    "0": "unprocessed",
    "1": "passed",
    "2": "rejected",
    "4": "filtered",
    unprocessed: "unprocessed",
    passed: "passed",
    rejected: "rejected",
    filtered: "filtered",
    pending: "unprocessed",
    pass: "passed",
    reject: "rejected"
  };
  return aliases[value] || "unprocessed";
}

function getSelectedStatus() {
  const map = {
    未处理: "unprocessed",
    通过筛选: "passed",
    不合适: "rejected",
    被过滤的简历: "filtered"
  };

  const elements = Array.from(document.querySelectorAll("[role='radio'], label, button, div, span"));
  for (const element of elements) {
    const text = (element.innerText || element.textContent || "").trim();
    if (!map[text]) continue;

    const checked = element.getAttribute("aria-checked") === "true"
      || element.getAttribute("checked") != null
      || /checked|selected|active/i.test(element.className || "");
    if (checked) return map[text];
  }

  return null;
}

function clickStatus(status) {
  const label = {
    unprocessed: "未处理",
    passed: "通过筛选",
    rejected: "不合适",
    filtered: "被过滤的简历"
  }[status];

  const element = findClickableByExactText(label);
  if (!element) {
    throw new Error("Could not find status control: " + label);
  }
  element.click();
}

function findClickableByExactText(text) {
  const candidates = Array.from(document.querySelectorAll("*"));
  return candidates.find((element) => {
    const content = (element.innerText || element.textContent || "").trim();
    if (content !== text) return false;
    return typeof element.click === "function";
  }) || null;
}

async function waitForInboundResponse(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptInboundProbe?.logs || [];
    const entry = logs.slice(startIndex).reverse().find((item) => item.status === 200);
    if (entry) return entry;
    await sleep(250);
  }
  return null;
}

function decodeFormBody(body) {
  const params = new URLSearchParams(body);
  const decoded = {};
  for (const [key, value] of params.entries()) {
    if (key === "applyCondition") {
      try {
        decoded[key] = JSON.parse(value);
      } catch {
        decoded[key] = value;
      }
    } else {
      decoded[key] = value;
    }
  }
  return decoded;
}

function findCandidateArray(root) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      if (node.length && node.every((item) => isCandidateLike(item))) {
        return node;
      }
      for (const item of node) queue.push(item);
      continue;
    }

    for (const value of Object.values(node)) {
      queue.push(value);
    }
  }

  return null;
}

function isCandidateLike(item) {
  if (!item || typeof item !== "object") return false;
  const keys = Object.keys(item);
  const hitCount = [
    "resIdEncode",
    "resumeUrl",
    "usercId",
    "usercIdEncode",
    "resName",
    "cname",
    "applyId"
  ].filter((key) => keys.includes(key)).length;
  return hitCount >= 2;
}

function findTotalCount(root, fallback) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (typeof node.totalCount === "number") return node.totalCount;
    if (typeof node.totalCount === "string" && /^\d+$/.test(node.totalCount)) {
      return parseInt(node.totalCount, 10);
    }

    if (Array.isArray(node)) {
      for (const item of node) queue.push(item);
      continue;
    }

    for (const value of Object.values(node)) {
      queue.push(value);
    }
  }

  return fallback;
}

function normalizeInboundCandidate(item) {
  return {
    applyId: pickFirst(item, ["applyId", "apply_id"]),
    resIdEncode: pickFirst(item, ["resIdEncode", "encodeResId", "resumeIdEncode"]),
    usercId: pickFirst(item, ["usercId", "usercIdEncode", "userId"]),
    name: pickFirst(item, ["resName", "cname", "name"]),
    gender: pickFirst(item, ["resSex", "genderCode", "sex"]),
    age: pickFirst(item, ["ageShow", "age"]),
    city: pickFirst(item, ["resDq", "resDqName", "dq"]),
    degree: pickFirst(item, ["resEdulevelName", "eduLevelName", "edu"]),
    workYears: pickFirst(item, ["workYearsShow", "resWorkYear", "workYear"]),
    activeStatus: pickFirst(item, ["activeStatusName", "activeStatus"]),
    expectTitle: pickFirst(item, ["wantJobTitle", "jobTitle", "title"]),
    expectSalary: pickFirst(item, ["wantSalary", "salary"]),
    currentCompany: pickFirst(item, ["company", "compName"]),
    currentTitle: pickFirst(item, ["jobtitle", "currentJobTitle"]),
    ejobId: pickFirst(item, ["ejobId", "jobId"]),
    ejobTitle: pickFirst(item, ["ejobTitle", "jobName"]),
    resumeUrl: pickFirst(item, ["resumeUrl"]),
    applyStatus: pickFirst(item, ["applyStatus", "catetory", "category"]),
    raw: item
  };
}

function extractVisibleCards() {
  const replyButtons = Array.from(document.querySelectorAll("button"))
    .filter((button) => (button.innerText || button.textContent || "").trim().includes("回复TA"));

  return replyButtons.map((button, index) => {
    const card = button.closest("li, article, section, div");
    const text = ((card && card.innerText) || "").trim();
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    return {
      index,
      preview: lines.slice(0, 12),
      rawText: text
    };
  });
}

function pickFirst(object, keys) {
  for (const key of keys) {
    if (object[key] != null && object[key] !== "") return object[key];
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}

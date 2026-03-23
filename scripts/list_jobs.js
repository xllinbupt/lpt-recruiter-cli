/* @meta
{
  "name": "lpt/list_jobs",
  "description": "List recruiter jobs by intercepting the real job manager XHR and falling back to visible rows.",
  "domain": "lpt.liepin.com",
  "args": {
    "status": { "required": false, "description": "One of recruiting, pending, closed, draft, all. Defaults to recruiting." },
    "page_url": { "required": false, "description": "Custom job manager URL, defaults to https://lpt.liepin.com/job/manager" },
    "timeout_ms": { "required": false, "description": "How long to wait for the job list XHR, defaults to 12000" }
  },
  "readOnly": true
}
*/

async function run(args) {
  const pageUrl = args?.page_url || "https://lpt.liepin.com/job/manager";
  const timeoutMs = Math.max(3000, parseInt(args?.timeout_ms || "12000", 10));
  const targetStatus = normalizeStatus(args?.status);

  if (!location.href.startsWith(pageUrl)) {
    location.href = pageUrl;
    return {
      pending: true,
      message: "Navigating to the job manager page, run again after the page finishes loading."
    };
  }

  installJobListProbe();

  const baseline = window.__lptJobListProbe.logs.length;
  await triggerJobListRefresh(targetStatus);

  const entry = await waitForJobListResponse(baseline, timeoutMs);
  if (!entry) {
    return {
      source: "dom_fallback",
      status: targetStatus,
      warning: "Timed out waiting for get-ejob-list response, falling back to visible rows.",
      jobs: extractVisibleJobRows(),
      currentUrl: location.href
    };
  }

  const parsed = safeParseJson(entry.responseText);
  if (!parsed) {
    return {
      error: "Failed to parse job list response JSON.",
      responsePreview: (entry.responseText || "").slice(0, 500)
    };
  }

  if (parsed.flag != null && parsed.flag !== 1) {
    return {
      error: parsed.msg || "Job list API returned failure.",
      code: parsed.code,
      raw: parsed
    };
  }

  const jobs = findJobArray(parsed) || [];
  return {
    source: "page_xhr",
    status: targetStatus,
    currentUrl: location.href,
    requestContext: {
      url: entry.url,
      method: entry.method,
      body: decodeFormBody(entry.requestBody || "")
    },
    totalCount: findNumericValue(parsed, ["totalCount", "count", "total"], jobs.length),
    count: jobs.length,
    jobs: jobs.map(normalizeJob)
  };
}

function installJobListProbe() {
  if (window.__lptJobListProbe?.installed) {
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
    this.__lptJobListMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptJobListMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!url.includes("get-ejob-list")) return;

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

  window.__lptJobListProbe = {
    installed: true,
    logs
  };
}

async function triggerJobListRefresh(targetStatus) {
  const current = getSelectedStatus();
  if (current !== targetStatus) {
    clickStatus(targetStatus);
    return;
  }

  const alternate = targetStatus === "recruiting" ? "all" : "recruiting";
  clickStatus(alternate);
  await sleep(400);
  clickStatus(targetStatus);
}

function normalizeStatus(input) {
  const value = String(input || "recruiting").trim().toLowerCase();
  const aliases = {
    recruiting: "recruiting",
    active: "recruiting",
    open: "recruiting",
    pending: "pending",
    unpublished: "pending",
    closed: "closed",
    close: "closed",
    draft: "draft",
    all: "all"
  };
  return aliases[value] || "recruiting";
}

function getSelectedStatus() {
  const map = {
    招聘中: "recruiting",
    待发布: "pending",
    已关闭: "closed",
    草稿: "draft",
    全部: "all"
  };

  const elements = Array.from(document.querySelectorAll("[role='tab'], [role='radio'], button, label, div, span"));
  for (const element of elements) {
    const text = (element.innerText || element.textContent || "").trim();
    if (!map[text]) continue;

    const checked = element.getAttribute("aria-selected") === "true"
      || element.getAttribute("aria-checked") === "true"
      || /checked|selected|active|current/i.test(element.className || "");
    if (checked) return map[text];
  }

  return null;
}

function clickStatus(status) {
  const label = {
    recruiting: "招聘中",
    pending: "待发布",
    closed: "已关闭",
    draft: "草稿",
    all: "全部"
  }[status];

  const element = findClickableByExactText(label);
  if (!element) {
    throw new Error("Could not find job status control: " + label);
  }
  element.click();
}

function findClickableByExactText(text) {
  const candidates = Array.from(document.querySelectorAll("*"));
  return candidates.find((element) => {
    const content = (element.innerText || element.textContent || "").trim();
    return content === text && typeof element.click === "function";
  }) || null;
}

async function waitForJobListResponse(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptJobListProbe?.logs || [];
    const entry = logs.slice(startIndex).reverse().find((item) => item.status === 200);
    if (entry) return entry;
    await sleep(250);
  }
  return null;
}

function findJobArray(root) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      if (node.length && node.every((item) => isJobLike(item))) {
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

function isJobLike(item) {
  if (!item || typeof item !== "object") return false;
  const keys = Object.keys(item);
  const hitCount = [
    "ejobId",
    "jobId",
    "jobTitle",
    "title",
    "salary",
    "dq",
    "status"
  ].filter((key) => keys.includes(key)).length;
  return hitCount >= 2;
}

function normalizeJob(item) {
  const salary = pickFirst(item, ["salary", "salaryDesc", "salaryShow", "ejobSalaryStr"]);
  const salaryLow = pickFirst(item, ["ejob_salarylow"]);
  const salaryHigh = pickFirst(item, ["ejob_salaryhigh"]);
  return {
    ejobId: pickFirst(item, ["ejobId", "jobId", "id", "ejob_id"]),
    title: pickFirst(item, ["jobTitle", "title", "jobName", "ejobTitle", "ejob_title"]),
    salary: salary || formatSalaryRange(salaryLow, salaryHigh),
    salaryLow,
    salaryHigh,
    city: pickFirst(item, ["dq", "dqName", "city", "ejobDqName"]),
    workYears: pickFirst(item, ["workYearShow", "workYears", "requireWorkYears"]),
    degree: pickFirst(item, ["eduLevelName", "degree", "requireEduLevel"]),
    status: pickFirst(item, ["statusDesc", "statusName", "status", "ejobManageStatus"]),
    refreshTime: pickFirst(item, ["refreshTime", "updateTime", "refreshDate", "ejob_refreshtime"]),
    createTime: pickFirst(item, ["createTime", "ejob_createtime"]),
    recruitCount: pickFirst(item, ["recruitNum", "recruitCount"]),
    industry: pickFirst(item, ["industry", "industryName"]),
    department: pickFirst(item, ["department", "deptName"]),
    typeCode: pickFirst(item, ["ejobTypeCode", "typeCode"]),
    businessInfo: pickFirst(item, ["ejobBusinessVo"]),
    link: pickFirst(item, ["jobLink", "link", "url"]),
    raw: item
  };
}

function formatSalaryRange(low, high) {
  if (low == null || high == null || low === "" || high === "") return null;
  return String(low) + "-" + String(high);
}

function extractVisibleJobRows() {
  const anchors = Array.from(document.querySelectorAll("a"))
    .filter((el) => /(职位|产品经理|工程师|经理|总监|运营|销售)/.test((el.innerText || "").trim()));

  return anchors.map((anchor, index) => {
    const card = anchor.closest("li, article, section, tr, div");
    const text = ((card && card.innerText) || anchor.innerText || "").trim();
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    return {
      index,
      title: (anchor.innerText || "").trim() || lines[0] || null,
      href: anchor.href || null,
      preview: lines.slice(0, 12),
      rawText: text
    };
  });
}

function findNumericValue(root, keys, fallback) {
  const value = findAnyValue(root, keys, fallback);
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return parseInt(value, 10);
  return fallback;
}

function findAnyValue(root, keys, fallback) {
  const seen = new Set();
  const queue = [root];

  while (queue.length) {
    const node = queue.shift();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);

    if (Array.isArray(node)) {
      for (const item of node) queue.push(item);
      continue;
    }

    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        return node[key];
      }
    }

    for (const value of Object.values(node)) {
      queue.push(value);
    }
  }

  return fallback;
}

function decodeFormBody(body) {
  const params = new URLSearchParams(body);
  const decoded = {};
  for (const [key, value] of params.entries()) {
    decoded[key] = value;
  }
  return decoded;
}

function pickFirst(object, keys) {
  for (const key of keys) {
    if (object[key] != null && object[key] !== "") return object[key];
  }
  return null;
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}

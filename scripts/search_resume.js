/* @meta
{
  "name": "lpt/search_resume",
  "description": "Search resumes on Liepin recruiter site by driving the real search page.",
  "domain": "lpt.liepin.com",
  "args": {
    "query": { "required": false, "description": "Raw keyword string to search" },
    "keywords": { "required": false, "description": "Structured keywords, comma-separated" },
    "core_terms": { "required": false, "description": "Core role terms, comma-separated" },
    "background_terms": { "required": false, "description": "Business/background terms, comma-separated" },
    "city_code": { "required": false, "description": "Optional city code, e.g. 010 for Beijing" },
    "current_city_codes": { "required": false, "description": "Optional current city codes, comma-separated" },
    "expect_city_codes": { "required": false, "description": "Optional expected city codes, comma-separated" },
    "workyears": { "required": false, "description": "Optional work year range, e.g. 3,5 or 3,99" },
    "edu_levels": { "required": false, "description": "Optional education levels, comma-separated" },
    "current_industries": { "required": false, "description": "Optional current industry codes or labels, comma-separated" },
    "expect_industries": { "required": false, "description": "Optional expected industry codes or labels, comma-separated" },
    "current_jobtitles": { "required": false, "description": "Optional current function/jobtitle codes or labels, comma-separated" },
    "expect_job_titles": { "required": false, "description": "Optional expected function/jobtitle codes or labels, comma-separated" },
    "active_status": { "required": false, "description": "Optional active status code or label" },
    "company_name": { "required": false, "description": "Optional company name keyword" },
    "gender": { "required": false, "description": "Optional gender, e.g. 男 or 女" },
    "age_low": { "required": false, "description": "Optional minimum age" },
    "age_high": { "required": false, "description": "Optional maximum age" },
    "year_salary_low": { "required": false, "description": "Optional current/expected annual salary lower bound" },
    "year_salary_high": { "required": false, "description": "Optional current/expected annual salary upper bound" },
    "manage_exp": { "required": false, "description": "Optional management experience flag" },
    "abroad_exp": { "required": false, "description": "Optional overseas work flag" },
    "abroad_edu": { "required": false, "description": "Optional overseas education flag" },
    "salary_low_k": { "required": false, "description": "Optional expected monthly salary lower bound in K" },
    "salary_high_k": { "required": false, "description": "Optional expected monthly salary upper bound in K" },
    "preferred_terms": { "required": false, "description": "Optional comma-separated keywords for reranking, e.g. Agent,招聘,人力数字化" },
    "search_url": { "required": false, "description": "Custom search page URL, defaults to https://lpt.liepin.com/search" },
    "timeout_ms": { "required": false, "description": "How long to wait for the search XHR, defaults to 12000" }
  },
  "readOnly": true
}
*/

async function run(args) {
  if (!args) {
    return { error: "Missing arguments" };
  }
  const searchQuery = buildStructuredQuery(args);
  if (!searchQuery) {
    return { error: "Missing argument: query/keywords/core_terms" };
  }

  const searchUrl = args.search_url || "https://lpt.liepin.com/search";
  const timeoutMs = Math.max(3000, parseInt(args.timeout_ms || "12000", 10));

  if (!location.href.startsWith(searchUrl)) {
    location.href = searchUrl;
    return {
      pending: true,
      message: "Navigating to LPT search page, run again after the page finishes loading."
    };
  }

  installNetworkProbe();

  const queryInput = findQueryInput();
  if (!queryInput) {
    return {
      error: "Could not find the resume search input on the page.",
      currentUrl: location.href
    };
  }

  const baseline = window.__lptSearchProbe.logs.length;
  setNativeValue(queryInput, searchQuery);
  fireInputEvents(queryInput);

  const searchTriggered = clickSearchButton() || pressEnter(queryInput);
  if (!searchTriggered) {
    return { error: "Could not trigger the resume search action." };
  }

  const logEntry = await waitForSearchResponse(baseline, timeoutMs);
  if (!logEntry) {
    return {
      error: "Timed out waiting for com.liepin.searchfront4r.b.search response.",
      timeoutMs
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(logEntry.responseText || "{}");
  } catch (error) {
    return {
      error: "Failed to parse search response JSON.",
      details: String(error),
      responsePreview: (logEntry.responseText || "").slice(0, 500)
    };
  }

  if (parsed.flag !== 1) {
    return {
      error: parsed.msg || "Search API returned failure.",
      code: parsed.code,
      raw: parsed
    };
  }

  const resultForm = parsed.data?.cvSearchResultForm || {};
  const decodedBody = decodeFormBody(logEntry.requestBody || "");
  let finalParsed = parsed;
  let refinedRequestContext = null;

  if (shouldRunRefinedSearch(args, decodedBody)) {
    const refinedAttempt = await runRefinedSearch(decodedBody, args);
    if (refinedAttempt?.ok) {
      finalParsed = refinedAttempt.parsed;
      refinedRequestContext = refinedAttempt.requestContext;
    }
  }

  const finalForm = finalParsed.data?.cvSearchResultForm || {};
  let candidates = (finalForm.cvSearchListFormList || []).map(normalizeCandidate);
  candidates = applyLocalFilters(candidates, args);
  candidates = rerankCandidates(candidates, args);

  return {
    source: refinedRequestContext ? "page_xhr_plus_refined_api" : "page_xhr",
    query: searchQuery,
    totalCount: finalForm.totalCount || 0,
    searchKey: finalForm.searchKey || null,
    filterKey: finalForm.filterKey || null,
    aiBriefSearchKey: finalForm.aiBriefSearchKey || null,
    appliedFilters: {
      cityCode: args.city_code || null,
      currentCityCodes: normalizeCommaInput(args.current_city_codes),
      expectCityCodes: normalizeCommaInput(args.expect_city_codes),
      workyears: args.workyears || null,
      eduLevels: normalizeCommaInput(args.edu_levels),
      currentIndustries: normalizeCommaInput(args.current_industries),
      expectIndustries: normalizeCommaInput(args.expect_industries),
      currentJobtitles: normalizeCommaInput(args.current_jobtitles),
      expectJobTitles: normalizeCommaInput(args.expect_job_titles),
      activeStatus: args.active_status || null,
      companyName: args.company_name || null,
      gender: args.gender || null,
      ageLow: normalizeNumber(args.age_low),
      ageHigh: normalizeNumber(args.age_high),
      yearSalaryLow: normalizeNumber(args.year_salary_low),
      yearSalaryHigh: normalizeNumber(args.year_salary_high),
      manageExp: normalizeBooleanLike(args.manage_exp),
      abroadExp: normalizeBooleanLike(args.abroad_exp),
      abroadEdu: normalizeBooleanLike(args.abroad_edu),
      salaryLowK: normalizeNumber(args.salary_low_k),
      salaryHighK: normalizeNumber(args.salary_high_k),
      preferredTerms: splitPreferredTerms(args.preferred_terms)
    },
    requestContext: {
      initial: {
        url: logEntry.url,
        method: logEntry.method,
        logForm: decodedBody.logForm || null
      },
      refined: refinedRequestContext
    },
    count: candidates.length,
    candidates
  };
}

function installNetworkProbe() {
  if (window.__lptSearchProbe?.installed) {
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
    this.__lptMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!url.includes("com.liepin.searchfront4r.b.search")) return;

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

  window.__lptSearchProbe = {
    installed: true,
    logs
  };
}

function findQueryInput() {
  const selectors = [
    'input[placeholder*="搜职位"]',
    'input[placeholder*="公司"]',
    'input[placeholder*="行业"]',
    'input[type="text"]'
  ];

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    if (el) return el;
  }
  return null;
}

function clickSearchButton() {
  const candidates = Array.from(document.querySelectorAll("button"));
  const button = candidates.find((el) => {
    const text = (el.innerText || el.textContent || "").trim();
    return text === "搜索";
  });
  if (!button) return false;
  button.click();
  return true;
}

function pressEnter(input) {
  if (!input) return false;
  input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter" }));
  input.dispatchEvent(new KeyboardEvent("keypress", { bubbles: true, key: "Enter", code: "Enter" }));
  input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter" }));
  return true;
}

function setNativeValue(element, value) {
  const descriptor = Object.getOwnPropertyDescriptor(element.__proto__, "value")
    || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
}

function fireInputEvents(element) {
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

async function waitForSearchResponse(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptSearchProbe?.logs || [];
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
    if (key === "cvSearchConditionInputVo" || key === "logForm") {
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

function normalizeCandidate(item) {
  const candidate = {
    resIdEncode: item.resIdEncode || null,
    usercId: item.usercId || null,
    imId: item.imId || null,
    name: item.resName || null,
    gender: item.resSex || null,
    age: item.ageShow || null,
    city: item.resDqName || null,
    activeStatus: item.activeStatus?.name || null,
    expectCity: item.wantDq || null,
    expectTitle: item.wantJobTitle || null,
    expectSalary: item.wantSalary || null,
    degree: item.resEdulevelName || null,
    workYears: item.workYearsShow || null,
    resumeUrl: item.resumeUrl || null,
    workExperiences: item.workExpList || [],
    eduExperiences: item.eduExpList || [],
    tags: item.tags || [],
    highLightMap: item.highLightMap || {}
  };
  candidate._searchText = buildCandidateSearchText(candidate);
  return candidate;
}

function buildStructuredQuery(args) {
  if (args.query) return String(args.query).trim();

  const parts = [
    ...normalizeKeywordInput(args.core_terms),
    ...normalizeKeywordInput(args.background_terms),
    ...normalizeKeywordInput(args.keywords)
  ];

  const unique = [];
  const seen = new Set();
  for (const part of parts) {
    const cleaned = String(part || "").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
  }

  const englishTerms = [];
  const nonEnglishTerms = [];
  for (const term of unique) {
    if (/^[a-z0-9+_.#-]+$/i.test(term)) {
      englishTerms.push(term);
    } else {
      nonEnglishTerms.push(term);
    }
  }

  const segments = [];
  if (nonEnglishTerms.length) segments.push(nonEnglishTerms.join(" "));
  if (englishTerms.length) segments.push(englishTerms.join(","));
  return segments.join(" ").trim();
}

function normalizeKeywordInput(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  return String(input)
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeCommaInput(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.map((item) => String(item).trim()).filter(Boolean);
  return String(input)
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function shouldRunRefinedSearch(args, decodedBody) {
  return !!(
    decodedBody?.cvSearchConditionInputVo
    && decodedBody?.logForm
    && hasStructuredFilters(args)
  );
}

function hasStructuredFilters(args) {
  return !!(
    args.city_code
    || args.current_city_codes
    || args.expect_city_codes
    || args.workyears
    || args.edu_levels
    || args.current_industries
    || args.expect_industries
    || args.current_jobtitles
    || args.expect_job_titles
    || args.active_status
    || args.company_name
    || args.year_salary_low != null
    || args.year_salary_high != null
    || args.manage_exp != null
    || args.abroad_exp != null
    || args.abroad_edu != null
  );
}

async function runRefinedSearch(decodedBody, args) {
  try {
    const cv = decodedBody.cvSearchConditionInputVo || {};
    const logForm = decodedBody.logForm || {};
    const mergedCv = {
      ...cv,
      keys: buildStructuredQuery(args)
    };

    if (args.city_code) {
      mergedCv.dqs = args.city_code;
      mergedCv.dq = args.city_code;
    }

    applyIfPresent(mergedCv, "dqs", args.current_city_codes);
    applyIfPresent(mergedCv, "wantDqs", args.expect_city_codes);

    if (args.workyears) {
      mergedCv.workyears = args.workyears;
    }

    applyIfPresent(mergedCv, "eduLevels", args.edu_levels);
    applyIfPresent(mergedCv, "industrys", args.current_industries);
    applyIfPresent(mergedCv, "wantIndustrys", args.expect_industries);
    applyIfPresent(mergedCv, "jobtitles", args.current_jobtitles);
    applyIfPresent(mergedCv, "wantJobTitles", args.expect_job_titles);
    applyIfPresent(mergedCv, "activeStatus", args.active_status);
    applyIfPresent(mergedCv, "compName", args.company_name);
    applyIfPresent(mergedCv, "yearSalarylow", args.year_salary_low);
    applyIfPresent(mergedCv, "yearSalaryhigh", args.year_salary_high);
    applyIfPresent(mergedCv, "manageExp", normalizeBooleanLike(args.manage_exp));
    applyIfPresent(mergedCv, "abroadExp", normalizeBooleanLike(args.abroad_exp));
    applyIfPresent(mergedCv, "abroadEdu", normalizeBooleanLike(args.abroad_edu));

    const body = new URLSearchParams({
      cvSearchConditionInputVo: JSON.stringify(mergedCv),
      logForm: JSON.stringify(logForm)
    }).toString();

    const response = await fetch("https://api-lpt.liepin.com/api/com.liepin.searchfront4r.b.search", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
      },
      credentials: "include",
      body
    });

    const text = await response.text();
    const parsed = JSON.parse(text || "{}");
    if (parsed.flag !== 1) {
      return {
        ok: false,
        error: {
          status: response.status,
          flag: parsed.flag,
          code: parsed.code,
          msg: parsed.msg || null
        }
      };
    }

    return {
      ok: true,
      parsed,
      requestContext: {
        url: "https://api-lpt.liepin.com/api/com.liepin.searchfront4r.b.search",
        method: "POST",
        cvSearchConditionInputVo: mergedCv,
        logForm
      }
    };
  } catch (error) {
    return {
      ok: false,
      error: { details: String(error) }
    };
  }
}

function applyLocalFilters(candidates, args) {
  const cityCode = args.city_code || "";
  const gender = (args.gender || "").trim();
  const activeStatus = (args.active_status || "").trim().toLowerCase();
  const companyName = (args.company_name || "").trim().toLowerCase();
  const eduLevels = normalizeCommaInput(args.edu_levels).map(normalizeEducationLabel);
  const ageLow = normalizeNumber(args.age_low);
  const ageHigh = normalizeNumber(args.age_high);
  const salaryLow = normalizeNumber(args.salary_low_k);
  const salaryHigh = normalizeNumber(args.salary_high_k);

  return candidates.filter((candidate) => {
    if (cityCode === "010" && !isBeijingCandidate(candidate)) {
      return false;
    }

    if (gender && candidate.gender && candidate.gender !== gender) {
      return false;
    }

    if (activeStatus && candidate.activeStatus && !String(candidate.activeStatus).toLowerCase().includes(activeStatus)) {
      return false;
    }

    if (companyName) {
      const companyText = (candidate.workExperiences || [])
        .map((item) => item.compName || "")
        .join(" ")
        .toLowerCase();
      if (!companyText.includes(companyName)) {
        return false;
      }
    }

    if (eduLevels.length) {
      const degree = normalizeEducationLabel(candidate.degree);
      if (!eduLevels.includes(degree)) {
        return false;
      }
    }

    const age = parseAge(candidate.age);
    if (ageLow != null && age != null && age < ageLow) return false;
    if (ageHigh != null && age != null && age > ageHigh) return false;

    if (salaryLow != null || salaryHigh != null) {
      const parsedSalary = parseSalaryRange(candidate.expectSalary);
      if (parsedSalary) {
        if (salaryLow != null && parsedSalary.high != null && parsedSalary.high < salaryLow) return false;
        if (salaryHigh != null && parsedSalary.low != null && parsedSalary.low > salaryHigh) return false;
      }
    }

    return true;
  });
}

function rerankCandidates(candidates, args) {
  const preferredTerms = splitPreferredTerms(args.preferred_terms);
  return candidates
    .map((candidate) => {
      const score = preferredTerms.reduce((acc, term) => {
        return candidate._searchText.includes(term.toLowerCase()) ? acc + 1 : acc;
      }, 0);
      return {
        ...candidate,
        rankingScore: score
      };
    })
    .sort((a, b) => {
      if ((b.rankingScore || 0) !== (a.rankingScore || 0)) {
        return (b.rankingScore || 0) - (a.rankingScore || 0);
      }
      return 0;
    });
}

function splitPreferredTerms(input) {
  if (!input) return [];
  return String(input)
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeNumber(value) {
  if (value == null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeBooleanLike(value) {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return value ? "1" : "0";
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(text)) return "1";
  if (["0", "false", "no", "n", "off"].includes(text)) return "0";
  return value;
}

function applyIfPresent(target, key, value) {
  if (value == null || value === "") return;
  if (Array.isArray(value)) {
    if (value.length) target[key] = value.join(",");
    return;
  }
  const normalizedList = normalizeCommaInput(value);
  if (normalizedList.length > 1) {
    target[key] = normalizedList.join(",");
    return;
  }
  target[key] = value;
}

function isBeijingCandidate(candidate) {
  const text = `${candidate.city || ""} ${candidate.expectCity || ""}`.toLowerCase();
  return text.includes("北京");
}

function parseSalaryRange(raw) {
  if (!raw) return null;
  const text = String(raw).toLowerCase();
  const match = text.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*k/);
  if (match) {
    return { low: Number(match[1]), high: Number(match[2]) };
  }
  const single = text.match(/(\d+(?:\.\d+)?)\s*k/);
  if (single) {
    const value = Number(single[1]);
    return { low: value, high: value };
  }
  return null;
}

function parseAge(raw) {
  if (!raw) return null;
  const match = String(raw).match(/(\d{2})/);
  return match ? Number(match[1]) : null;
}

function normalizeEducationLabel(raw) {
  const text = String(raw || "").trim().toLowerCase();
  if (!text) return "";
  if (text.includes("博士")) return "博士/博士后";
  if (text.includes("硕士")) return "硕士";
  if (text.includes("本科")) return "本科";
  if (text.includes("大专")) return "大专";
  if (text.includes("中专") || text.includes("中技")) return "中专/中技";
  if (text.includes("高中")) return "高中及以下";
  return String(raw || "").trim();
}

function buildCandidateSearchText(candidate) {
  const parts = [
    candidate.name,
    candidate.city,
    candidate.expectCity,
    candidate.expectTitle,
    candidate.expectSalary,
    candidate.degree,
    candidate.workYears,
    ...(candidate.tags || []),
    ...(candidate.workExperiences || []).flatMap((item) => [item.title, item.compName]),
    ...(candidate.eduExperiences || []).flatMap((item) => [item.schoolName, item.major])
  ];
  return parts.filter(Boolean).join(" ").toLowerCase();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}

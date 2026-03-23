/* @meta
{
  "name": "lpt/get_job_detail",
  "description": "Get recruiter job details from the manager page or a job detail page with API-first extraction.",
  "domain": "lpt.liepin.com",
  "args": {
    "job_id": { "required": false, "description": "Explicit ejobId / ejob_id. Preferred when known." },
    "job_url": { "required": false, "description": "Open a specific job page URL before extraction." },
    "job_index": { "required": false, "description": "0-based job index on the manager page, defaults to 0" },
    "job_keyword": { "required": false, "description": "Keyword to match a visible job row on the manager page" },
    "page_url": { "required": false, "description": "Defaults to https://lpt.liepin.com/job/manager when job_url is omitted" },
    "sfrom": { "required": false, "description": "Optional sfrom used by get-detail helper API." },
    "include_logs": { "required": false, "description": "Fetch operate logs too. Defaults to true." },
    "include_helper": { "required": false, "description": "Fetch job helper info too. Defaults to true." }
  },
  "readOnly": true
}
*/

async function run(args) {
  const pageUrl = args?.job_url || args?.page_url || "https://lpt.liepin.com/job/manager";

  if (!location.href.startsWith(pageUrl)) {
    location.href = pageUrl;
    return {
      pending: true,
      message: "Navigating to the job page, run again after the page finishes loading."
    };
  }

  if (/\/job\/manager/.test(location.pathname)) {
    const selected = pickVisibleJob({
      jobIndex: parseInt(args?.job_index || "0", 10),
      jobKeyword: args?.job_keyword || ""
    });

    if (!selected) {
      return {
        error: "Could not find a matching job row on the manager page.",
        currentUrl: location.href
      };
    }

    const managerJobId = extractJobIdFromHref(selected.href);
    return {
      source: "manager_dom",
      currentUrl: location.href,
      job: {
        jobId: managerJobId,
        title: selected.title,
        href: selected.href,
        preview: selected.preview,
        rawText: selected.rawText
      },
      note: selected.href
        ? "A job detail link was found. Re-run with job_url to extract the destination page."
        : "Only manager page row details were available."
    };
  }

  const jobId = resolveJobId(args);
  const includeLogs = args?.include_logs !== false && args?.include_logs !== "false" && args?.include_logs !== "0";
  const includeHelper = args?.include_helper !== false && args?.include_helper !== "false" && args?.include_helper !== "0";
  const sfrom = args?.sfrom || getQueryParam("sfrom") || undefined;

  if (jobId) {
    const apiResult = await fetchJobDetailApis({ jobId, sfrom, includeLogs, includeHelper });
    if (apiResult.ok) {
      return {
        source: "detail_api",
        currentUrl: location.href,
        jobId,
        requestContext: apiResult.requestContext,
        job: normalizeJobDetail(apiResult.detailData),
        logs: normalizeLogs(apiResult.logsData),
        helperInfo: apiResult.helperData || null,
        raw: {
          detail: apiResult.detailData,
          logs: apiResult.logsData,
          helper: apiResult.helperData,
          basicDetail: apiResult.basicData
        }
      };
    }
  }

  return {
    source: "detail_dom",
    currentUrl: location.href,
    jobId: resolveJobId(args),
    title: document.title || null,
    job: extractJobDetailFromPage(),
    warning: "API-first extraction failed or no ejobId was available, fell back to DOM extraction."
  };
}

function pickVisibleJob(options) {
  const jobKeyword = String(options.jobKeyword || "").trim();
  const jobIndex = Number.isFinite(options.jobIndex) ? options.jobIndex : 0;

  const jobs = Array.from(document.querySelectorAll("a"))
    .map((anchor, index) => {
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
    })
    .filter((item) => item.title && /(经理|工程师|专员|总监|运营|产品|开发|销售|设计)/.test(item.title));

  if (jobKeyword) {
    return jobs.find((item) => item.rawText.includes(jobKeyword) || item.title.includes(jobKeyword)) || null;
  }

  return jobs[jobIndex] || null;
}

function extractJobDetailFromPage() {
  const text = (document.body.innerText || "").trim();
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const heading = findHeading();

  return {
    title: heading || document.title || null,
    salary: findLineValue(lines, /(薪资|月薪|年薪)/),
    city: findLineValue(lines, /(城市|地点|工作地点)/),
    degree: findLineValue(lines, /(学历)/),
    workYears: findLineValue(lines, /(经验|工作年限)/),
    department: findLineValue(lines, /(部门)/),
    highlights: lines.filter((line) => /(亮点|福利|优势)/.test(line)).slice(0, 10),
    description: collectSection(lines, ["职位描述", "岗位职责", "工作职责"], ["任职要求", "职位要求", "职位亮点"]),
    requirements: collectSection(lines, ["任职要求", "职位要求"], ["企业优势", "职位亮点", "公司介绍"]),
    rawText: text
  };
}

async function fetchJobDetailApis(options) {
  const requestContext = {
    detail: {
      url: "https://api-lpt.liepin.com/api/com.liepin.job.b.ejobinfo.show-ejob-detail",
      method: "POST",
      form: { ejobId: String(options.jobId) }
    }
  };

  const detailJson = await postFormJson(requestContext.detail.url, requestContext.detail.form);
  if (!detailJson || detailJson.flag !== 1 || !detailJson.data) {
    return {
      ok: false,
      error: detailJson?.msg || "show-ejob-detail failed",
      requestContext
    };
  }

  let logsJson = null;
  if (options.includeLogs) {
    requestContext.logs = {
      url: "https://api-lpt.liepin.com/api/com.liepin.job.b.ejobinfo.get-ejob-operate-log-form-list",
      method: "POST",
      form: { ejobId: String(options.jobId) }
    };
    logsJson = await postFormJson(requestContext.logs.url, requestContext.logs.form, { handleErrorAuto: "false" });
  }

  let helperJson = null;
  if (options.includeHelper) {
    requestContext.helper = {
      url: "https://api-lpt.liepin.com/api/com.liepin.job.b.ejobext.get-job-helper-info",
      method: "POST",
      form: { ejobId: String(options.jobId) }
    };
    helperJson = await postFormJson(requestContext.helper.url, requestContext.helper.form);
  }

  let basicJson = null;
  if (options.sfrom) {
    requestContext.basicDetail = {
      url: "https://api-lpt.liepin.com/api/com.liepin.job.b.ejobinfo.get-detail",
      method: "POST",
      form: { ejobId: String(options.jobId), sfrom: String(options.sfrom) }
    };
    basicJson = await postFormJson(requestContext.basicDetail.url, requestContext.basicDetail.form);
  }

  return {
    ok: true,
    requestContext,
    detailData: detailJson.data,
    logsData: logsJson?.data || null,
    helperData: helperJson?.data || null,
    basicData: basicJson?.data || null
  };
}

async function postFormJson(url, form, extraForm) {
  const body = new URLSearchParams({
    ...stringifyForm(form),
    ...stringifyForm(extraForm || {})
  }).toString();

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
    },
    credentials: "include",
    body
  });

  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return {
      flag: 0,
      msg: "Non-JSON response",
      textPreview: text.slice(0, 500)
    };
  }
}

function stringifyForm(form) {
  const result = {};
  Object.keys(form || {}).forEach((key) => {
    const value = form[key];
    if (value != null && value !== "") {
      result[key] = String(value);
    }
  });
  return result;
}

function resolveJobId(args) {
  return String(
    args?.job_id
      || getQueryParam("ejob_id")
      || getQueryParam("ejobId")
      || ""
  ).trim() || null;
}

function getQueryParam(name) {
  return new URLSearchParams(location.search).get(name);
}

function extractJobIdFromHref(href) {
  if (!href) return null;
  try {
    const url = new URL(href, location.origin);
    return url.searchParams.get("ejob_id") || url.searchParams.get("ejobId");
  } catch {
    return null;
  }
}

function normalizeJobDetail(detail) {
  const job = detail || {};
  return {
    jobId: pickFirst(job, ["ejobId", "jobId"]),
    title: pickFirst(job, ["ejobTitle", "title", "jobTitle"]),
    salary: pickFirst(job, ["ejobSalaryStr", "salary", "salaryShow"]),
    city: pickFirst(job, ["ejobDqName", "dqName", "city"]),
    address: pickFirst(job, ["ejobAddress", "address"]),
    degree: pickFirst(job, ["detailEdulevelName", "eduLevelName"]),
    workYears: pickFirst(job, ["detailWorkYears", "workYears"]),
    recruitCount: pickFirst(job, ["detailRecruitCnt", "recruitCount"]),
    workdayCount: pickFirst(job, ["detailWorkdayCnt", "workdayCount"]),
    internMonth: pickFirst(job, ["internMonth"]),
    regularInfo: pickFirst(job, ["detailRegular"]),
    department: pickFirst(job, ["detailDept", "department"]),
    language: pickFirst(job, ["detailLanguageName", "languageName"]),
    industry: pickFirst(job, ["detailIndustryName", "industryName"]),
    employmentType: job.employmentType?.employmentTypeName || pickFirst(job, ["employmentTypeName"]),
    subtype: pickFirst(job, ["ejobSubType", "subType"]),
    typeCode: pickFirst(job, ["ejobTypeCode", "typeCode"]),
    statusCode: pickFirst(job, ["ejobStatusCode", "statusCode"]),
    auditCode: pickFirst(job, ["ejobAuditCode", "auditCode"]),
    managerAuditStatus: pickFirst(job, ["managerAuditStatus"]),
    connectNumber: pickFirst(job, ["connectNumber"]),
    totalApplyCount: pickFirst(job, ["ejobTotalApplyCnt", "totalApplyCount"]),
    labels: pickFirst(job, ["ejobLableList", "detailTags"]) || [],
    description: pickFirst(job, ["detailDuty", "description"]),
    sensitiveWords: pickFirst(job, ["sensitiveWords"]) || [],
    publicTime: pickFirst(job, ["ejobPublicTime", "publicTime"]),
    expireTime: job?.ejobExpireVo?.expireTime || pickFirst(job, ["expireTime"]),
    publisher: {
      name: pickFirst(job, ["usereName", "publisherName"]),
      title: pickFirst(job, ["usereTitle", "publisherTitle"]),
      pendant: pickFirst(job, ["userePendant"]),
      photo: pickFirst(job, ["userePhoto"])
    },
    publishInfo: {
      submitManagerAuditTime: pickFirst(job, ["submitManagerAuditTime"]),
      unAuditReason: pickFirst(job, ["ejobUnAuditReason"]),
      updateUrl: pickFirst(job, ["ejobUpdateUrl", "updateUrl"])
    }
  };
}

function normalizeLogs(logData) {
  if (!logData) return null;
  const list = Array.isArray(logData.list) ? logData.list : [];
  return {
    ejobCreateTime: logData.ejobCreateTime || null,
    count: list.length,
    list: list.map((item) => ({
      createTime: pickFirst(item, ["createtime", "createTime"]),
      name: pickFirst(item, ["name"]),
      userLogin: pickFirst(item, ["userLogin"]),
      operatorKind: pickFirst(item, ["operatorKind"]),
      raw: item
    }))
  };
}

function pickFirst(object, keys) {
  for (const key of keys) {
    if (object && object[key] != null && object[key] !== "") return object[key];
  }
  return null;
}

function findHeading() {
  const headings = Array.from(document.querySelectorAll("h1, h2, h3"));
  const match = headings.find((el) => {
    const text = (el.innerText || "").trim();
    return text && /(经理|工程师|专员|总监|运营|产品|开发|销售|设计)/.test(text);
  });
  return match ? (match.innerText || "").trim() : null;
}

function findLineValue(lines, pattern) {
  const direct = lines.find((line) => pattern.test(line));
  return direct || null;
}

function collectSection(lines, startPatterns, stopPatterns) {
  const startIndex = lines.findIndex((line) => startPatterns.some((pattern) => pattern === line || line.includes(pattern)));
  if (startIndex === -1) return [];

  const collected = [];
  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (i > startIndex && stopPatterns.some((pattern) => pattern === line || line.includes(pattern))) {
      break;
    }
    collected.push(line);
    if (collected.length >= 40) break;
  }
  return collected;
}

if (typeof module !== "undefined") {
  module.exports = run;
}

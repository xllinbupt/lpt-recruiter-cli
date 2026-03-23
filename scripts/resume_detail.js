/* @meta
{
  "name": "lpt/resume_detail",
  "description": "Open a Liepin recruiter resume detail page and extract structured information with DOM fallback.",
  "domain": "lpt.liepin.com",
  "args": {
    "url": { "required": true, "description": "Full resume/detail or cvview/showresumedetail URL" },
    "timeout_ms": { "required": false, "description": "Navigation settle timeout in ms, defaults to 2500" }
  },
  "readOnly": true
}
*/

async function run(args) {
  if (!args || !args.url) {
    return { error: "Missing argument: url" };
  }

  const timeoutMs = Math.max(1000, parseInt(args.timeout_ms || "2500", 10));

  if (location.href !== args.url) {
    location.href = args.url;
    return {
      pending: true,
      message: "Navigating to the resume detail page, run again after the page finishes loading."
    };
  }

  await sleep(timeoutMs);

  const params = Object.fromEntries(new URLSearchParams(location.search).entries());
  const resIdEncode = params.resIdEncode || null;
  if (!resIdEncode) {
    return {
      error: "Missing resIdEncode in current resume detail URL.",
      currentUrl: location.href
    };
  }

  const pageParamDto = buildPageParamDto(params);
  const apiAttempt = await tryResumeApi(pageParamDto);
  if (apiAttempt.ok) {
    return {
      source: "api",
      currentUrl: location.href,
      resIdEncode,
      pageParamDto,
      candidate: apiAttempt.candidate,
      extInfo: apiAttempt.extInfo,
      attachmentResume: apiAttempt.attachmentResume,
      portfolio: apiAttempt.portfolio,
      ask4RequestStatus: apiAttempt.ask4RequestStatus
    };
  }

  return {
    source: "dom_fallback",
    currentUrl: location.href,
    resIdEncode,
    pageParamDto,
    apiError: apiAttempt.error,
    candidate: extractFromDom()
  };
}

function buildPageParamDto(params) {
  const dto = {
    resIdEncode: params.resIdEncode,
    changeCategory: params.changeCategory || undefined,
    batchView: params.isBatch || undefined,
    sign: params.sign || undefined,
    source: params.source || undefined,
    applyJobName: params.apply_job_name || undefined,
    applyJobDq: params.apply_job_dq || undefined,
    usercIdEncode: params.usercIdEncode || undefined,
    sfrom: params.sfrom || undefined,
    searchKeys: params.searchKeys || undefined,
    sk: params.sk_id || undefined,
    ck: params.ck_id || undefined,
    fk: params.fk_id || undefined,
    position: params.position || undefined,
    sv: params.sv || undefined,
    ejobId: params.ejobId || undefined,
    applyId: params.applyId || "",
    category: params.category || undefined,
    recommendJobId: params.recommendEjobId || undefined,
    talentTestJobId: params.talent_test_job_id || undefined,
    dqCode: params.dqCode || undefined,
    jobtitleCode: params.jobtitleCode || undefined,
    sss: params.sss || undefined,
    sScene: params.sScene || undefined
  };

  Object.keys(dto).forEach((key) => dto[key] == null && delete dto[key]);
  return dto;
}

async function tryResumeApi(pageParamDto) {
  try {
    const body = new URLSearchParams({
      pageParamDto: JSON.stringify(pageParamDto)
    }).toString();

    const response = await fetch("https://api-lpt.liepin.com/api/com.liepin.rresume.usere.pc.get-resume-detail", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
      },
      credentials: "include",
      body
    });

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (error) {
      return {
        ok: false,
        error: {
          type: "parse_error",
          status: response.status,
          details: String(error),
          responsePreview: text.slice(0, 400)
        }
      };
    }

    const data = json?.data || {};
    const detail = data.resumeDetailed || null;
    if (json.flag !== 1 || !detail) {
      return {
        ok: false,
        error: {
          type: "api_error",
          status: response.status,
          flag: json.flag,
          code: json.code,
          msg: json.msg || null
        }
      };
    }

    return {
      ok: true,
      candidate: {
        baseInfo: detail.baseInfo || {},
        jobWantInfos: detail.jobWantInfos || [],
        workExperiences: detail.workExperiences || [],
        projectExperiences: detail.projectExperiences || [],
        eduExperiences: detail.eduExperiences || [],
        languages: detail.languages || [],
        usercTags: detail.usercTags || [],
        credentialNames: detail.credentialNames || [],
        selfDescr: detail.selfDescr || "",
        additionalInfo: detail.additionalInfo || "",
        refreshDate: detail.refreshDate || "",
        lowLevel: detail.lowLevel || false,
        onlineDesc: detail.onlineDesc || "",
        onlineCode: detail.onlineCode || null,
        format: detail.format || null,
        snapshot: detail.snapshot || null,
        snapShotId: detail.snapShotId || null,
        langKind: detail.langKind || null,
        anotherLangKind: detail.anotherLangKind || null,
        anotherResId: detail.anotherResId || null,
        secretUserc: detail.secretUserc || null,
        lpResume: detail.lpResume || null,
        tags: detail.tags || []
      },
      extInfo: data.extInfoDto || {},
      attachmentResume: data.attachmentResume || null,
      portfolio: data.portfolio || null,
      ask4RequestStatus: data.ask4RequestStatus ?? null
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        type: "fetch_error",
        details: String(error)
      }
    };
  }
}

function extractFromDom() {
  const bodyText = (document.body?.innerText || "").replace(/\u00a0/g, " ").trim();
  const lines = bodyText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const actionButtons = Array.from(document.querySelectorAll("button"))
    .map((el) => (el.innerText || el.textContent || "").trim())
    .filter(Boolean);

  return {
    title: document.title || null,
    summaryLines: lines.slice(0, 40),
    actionButtons,
    sections: {
      expect: findSection(lines, "求职意向"),
      work: findSection(lines, "工作经历"),
      project: findSection(lines, "项目经历"),
      education: findSection(lines, "教育经历"),
      skills: findSection(lines, "技能标签"),
      certificates: findSection(lines, "资格证书"),
      languages: findSection(lines, "语言能力")
    },
    rawText: bodyText
  };
}

function findSection(lines, heading) {
  const index = lines.findIndex((line) => line.includes(heading));
  if (index === -1) return null;
  const collected = [];
  for (let i = index; i < lines.length; i += 1) {
    const line = lines[i];
    if (i !== index && isLikelyNextSection(line)) break;
    collected.push(line);
  }
  return collected;
}

function isLikelyNextSection(line) {
  const headings = [
    "求职意向",
    "工作经历",
    "项目经历",
    "教育经历",
    "技能标签",
    "资格证书",
    "语言能力",
    "附件简历",
    "简历编号",
    "人才招聘记录",
    "简历备注"
  ];
  return headings.some((heading) => line.includes(heading));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}

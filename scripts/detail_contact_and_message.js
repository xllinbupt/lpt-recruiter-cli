/* @meta
{
  "name": "lpt/detail_contact_and_message",
  "description": "Open recruiter IM from a resume detail page, choose a job if needed, and send a custom message.",
  "domain": "lpt.liepin.com",
  "args": {
    "url": { "required": true, "description": "Full recruiter resume/detail URL." },
    "message": { "required": true, "description": "Custom text message to send." },
    "preferred_job_titles": { "required": false, "description": "Ordered preferred job titles for the job picker modal." },
    "timeout_ms": { "required": false, "description": "Timeout for waiting on chat UI, defaults to 12000." },
    "settle_ms": { "required": false, "description": "Navigation settle time, defaults to 2500." }
  },
  "readOnly": false
}
*/

async function run(args) {
  if (!args || !args.url || !args.message) {
    return { error: "Missing argument: url/message" };
  }

  const timeoutMs = Math.max(4000, parseInt(args.timeout_ms || "12000", 10));
  const settleMs = Math.max(1000, parseInt(args.settle_ms || "2500", 10));

  if (location.href !== args.url) {
    location.href = args.url;
    return {
      pending: true,
      message: "Navigating to the resume detail page, run again after the page finishes loading."
    };
  }

  await sleep(settleMs);

  const actionPath = [];
  const candidateName = getCandidateName();
  const existing = hasVisibleCustomMessage(args.message);
  if (existing) {
    return {
      sent: false,
      skipped: true,
      skipReason: "custom_message_already_visible",
      candidateName,
      currentUrl: location.href,
      actionPath
    };
  }

  const chatOpen = await ensureChatOpen(args, timeoutMs, actionPath);
  if (!chatOpen.ok) {
    return {
      error: chatOpen.error || "Could not open chat UI.",
      candidateName,
      currentUrl: location.href,
      actionPath
    };
  }

  const sendResult = await sendMessage(args.message, timeoutMs, actionPath);
  return {
    sent: sendResult.ok,
    candidateName,
    currentUrl: location.href,
    actionPath,
    chosenJob: chatOpen.chosenJob || null,
    confirmationVisible: sendResult.confirmationVisible,
    error: sendResult.ok ? null : sendResult.error || "Failed to verify sent message."
  };
}

function getCandidateName() {
  const title = String(document.title || "").trim();
  if (title) return title;
  const heading = Array.from(document.querySelectorAll("h1, h2, h3, span, div"))
    .map((el) => (el.innerText || el.textContent || "").trim())
    .find((text) => text && text.length < 40 && /先生|女士|\*\*/.test(text));
  return heading || null;
}

async function ensureChatOpen(args, timeoutMs, actionPath) {
  let input = findVisibleChatInput();
  if (input) {
    actionPath.push("chat_already_open");
    return { ok: true, chosenJob: null };
  }

  const continueButton = findVisibleButtonByText("继续沟通");
  if (continueButton) {
    continueButton.click();
    actionPath.push("click_continue");
    input = await waitFor(findVisibleChatInput, 4000);
    if (input) {
      return { ok: true, chosenJob: null };
    }
  }

  const immediateButton = findVisibleButtonByText("立即沟通");
  if (!immediateButton) {
    return {
      ok: false,
      error: "Could not find 立即沟通/继续沟通 button."
    };
  }

  immediateButton.click();
  actionPath.push("click_immediate");
  await sleep(600);

  const pickerResult = await handleJobPicker(args, actionPath);
  if (!pickerResult.ok) {
    return pickerResult;
  }

  dismissPromoPopup(actionPath);
  input = await waitFor(findVisibleChatInput, 2500);
  if (!input) {
    const continueAfterInitial = findVisibleButtonByText("继续沟通");
    if (continueAfterInitial) {
      continueAfterInitial.click();
      actionPath.push("click_continue_after_initial");
      await sleep(800);
      dismissPromoPopup(actionPath);
      input = await waitFor(findVisibleChatInput, 4000);
    }
  }

  if (!input) {
    return {
      ok: false,
      error: "Chat input did not appear after opening IM.",
      chosenJob: pickerResult.chosenJob || null
    };
  }

  return {
    ok: true,
    chosenJob: pickerResult.chosenJob || null
  };
}

async function handleJobPicker(args, actionPath) {
  const jobOptions = getVisibleJobOptions();
  if (!jobOptions.length) {
    actionPath.push("no_job_picker");
    return { ok: true, chosenJob: null };
  }

  const choice = pickBestJobOption(jobOptions, args.preferred_job_titles);
  if (choice?.element) {
    choice.element.click();
    actionPath.push(`pick_job:${choice.title}`);
    await sleep(300);
  }

  const confirmButton = findVisibleButtonByText("确认");
  if (!confirmButton) {
    await sleep(800);
    if (findVisibleChatInput() || findVisibleButtonByText("继续沟通")) {
      actionPath.push("job_picker_auto_progress");
      return {
        ok: true,
        chosenJob: choice?.title || null
      };
    }
    return {
      ok: false,
      error: "Job picker appeared but confirm button was missing.",
      chosenJob: choice?.title || null
    };
  }

  confirmButton.click();
  actionPath.push("confirm_job");
  await sleep(1200);

  return {
    ok: true,
    chosenJob: choice?.title || null
  };
}

function getVisibleJobOptions() {
  const nodes = Array.from(document.querySelectorAll("li"));
  return nodes
    .filter((el) => isVisible(el))
    .map((el) => ({
      element: el,
      title: compactText(el.innerText || el.textContent || "")
    }))
    .filter((item) => /\d+\s*-\s*\d+\s*k/i.test(item.title) || /k·/i.test(item.title));
}

function pickBestJobOption(options, preferredJobTitles) {
  const preferences = normalizePreferenceList(preferredJobTitles);
  const scored = options.map((item) => {
    const text = item.title.toLowerCase();
    let score = 0;

    preferences.forEach((term, index) => {
      if (text.includes(term.toLowerCase())) {
        score += 100 - index * 10;
      }
    });

    if (text.includes("agent")) score += 20;
    if (text.includes("ai")) score += 15;
    if (text.includes("产品经理")) score += 10;
    if (text.includes("北京")) score += 5;

    return {
      ...item,
      score
    };
  }).sort((a, b) => b.score - a.score);

  return scored[0] || null;
}

async function sendMessage(message, timeoutMs, actionPath) {
  dismissPromoPopup(actionPath);
  const input = findVisibleChatInput();
  if (!input) {
    return {
      ok: false,
      error: "Could not find visible chat input."
    };
  }

  input.focus();
  setNativeValue(input, message);
  fireInputEvents(input);

  const sendButton = findVisibleButtonByText("发送");
  if (sendButton) {
    sendButton.click();
    actionPath.push("click_send");
  } else {
    dispatchEnter(input);
    actionPath.push("press_enter");
  }

  const marker = message.slice(0, Math.min(24, message.length));
  const confirmationVisible = await waitFor(() => {
    const freshInput = findVisibleChatInput();
    const inputCleared = freshInput ? !String(freshInput.value || "").trim() : false;
    return inputCleared || document.body.innerText.includes(marker);
  }, timeoutMs);

  return {
    ok: !!confirmationVisible,
    confirmationVisible: !!confirmationVisible,
    error: confirmationVisible ? null : "Sent message could not be confirmed in chat UI."
  };
}

function hasVisibleCustomMessage(message) {
  return document.body.innerText.includes(message);
}

function dismissPromoPopup(actionPath) {
  const closeButton = findVisibleButtonByText("关闭");
  if (closeButton) {
    closeButton.click();
    actionPath.push("close_promo_popup");
  }
}

function findVisibleChatInput() {
  return Array.from(document.querySelectorAll("textarea"))
    .find((el) => isVisible(el) && (el.placeholder || "").includes("请输入文字"));
}

function findVisibleButtonByText(text) {
  return Array.from(document.querySelectorAll("button"))
    .find((el) => isVisible(el) && compactText(el.innerText || el.textContent || "") === text);
}

function normalizePreferenceList(input) {
  if (!input) return ["Agent 产品经理", "AI产品经理", "B 端产品经理"];
  if (Array.isArray(input)) return input.filter(Boolean);
  return String(input)
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function setNativeValue(element, value) {
  const prototype = element.tagName === "TEXTAREA"
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(element.__proto__, "value")
    || Object.getOwnPropertyDescriptor(prototype, "value");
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

function dispatchEnter(element) {
  element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter" }));
  element.dispatchEvent(new KeyboardEvent("keypress", { bubbles: true, key: "Enter", code: "Enter" }));
  element.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter" }));
}

function isVisible(element) {
  if (!element) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none"
    && style.visibility !== "hidden"
    && rect.width > 0
    && rect.height > 0;
}

function compactText(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

async function waitFor(fn, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = fn();
    if (value) return value;
    await sleep(200);
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}

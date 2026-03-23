/* @meta
{
  "name": "lpt/send_chat_message",
  "description": "Send or preview a recruiter IM message using a reusable LPT chat context.",
  "domain": "lpt.liepin.com",
  "args": {
    "message": { "required": true, "description": "Text message to send" },
    "confirm_send": { "required": false, "description": "Set to true to actually send. Default is preview-only." },
    "im_id": { "required": false, "description": "Existing recruiter imId" },
    "opposite_im_id": { "required": false, "description": "Existing oppositeImId" },
    "opposite_user_id": { "required": false, "description": "Existing oppositeUserId" },
    "im_user_type": { "required": false, "description": "Defaults to 2" },
    "opposite_im_user_type": { "required": false, "description": "Defaults to 0" },
    "chat_type": { "required": false, "description": "Defaults to 0" },
    "im_app": { "required": false, "description": "Defaults to 1" },
    "page_url": { "required": false, "description": "Used when context fields are omitted. Defaults to https://lpt.liepin.com/resume/apply" },
    "card_index": { "required": false, "description": "Used when context fields are omitted." },
    "candidate_keyword": { "required": false, "description": "Used when context fields are omitted." },
    "timeout_ms": { "required": false, "description": "Defaults to 12000" }
  },
  "readOnly": false
}
*/

async function run(args) {
  if (!args || !args.message) {
    return { error: "Missing argument: message" };
  }

  const confirmSend = normalizeBoolean(args.confirm_send);
  const timeoutMs = Math.max(3000, parseInt(args.timeout_ms || "12000", 10));

  let chatInfo = buildChatInfoFromArgs(args);
  if (!chatInfo) {
    const pageUrl = args.page_url || "https://lpt.liepin.com/resume/apply";
    if (!location.href.startsWith(pageUrl)) {
      location.href = pageUrl;
      return {
        pending: true,
        message: "Navigating to the inbound resume page to derive chat context, run again after the page finishes loading."
      };
    }

    installContextProbe();
    const card = pickInboundCard({
      cardIndex: parseInt(args.card_index || "0", 10),
      candidateKeyword: args.candidate_keyword || ""
    });

    if (!card) {
      return {
        error: "Could not find a matching inbound candidate card and no explicit chat context was provided.",
        currentUrl: location.href
      };
    }

    const baseline = window.__lptSendChatContextProbe.logs.length;
    card.replyButton.click();
    const context = await waitForChatContext(baseline, timeoutMs);
    if (!context.ok) {
      return {
        error: context.error || "Timed out waiting for chat context.",
        candidatePreview: card.preview,
        currentUrl: location.href
      };
    }

    chatInfo = context.chatInfo;
  }

  const sendPreview = buildSendPushPreview(chatInfo, args.message);
  if (!confirmSend) {
    return {
      source: "preview_only",
      note: "Set confirm_send=true to actually send the message.",
      chatInfo,
      sendPush: sendPreview
    };
  }

  const response = await fetch(sendPreview.url, {
    method: "POST",
    headers: sendPreview.headers,
    credentials: "include",
    body: sendPreview.body
  });

  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  return {
    source: "sent",
    request: {
      url: sendPreview.url,
      method: sendPreview.method,
      form: sendPreview.form
    },
    response: {
      status: response.status,
      ok: response.ok,
      json,
      textPreview: text.slice(0, 500)
    }
  };
}

function buildChatInfoFromArgs(args) {
  if (!args.im_id || !args.opposite_im_id || !args.opposite_user_id) {
    return null;
  }

  return {
    imUserType: String(args.im_user_type || "2"),
    imId: String(args.im_id),
    imApp: String(args.im_app || "1"),
    oppositeImId: String(args.opposite_im_id),
    oppositeUserId: String(args.opposite_user_id),
    oppositeImUserType: String(args.opposite_im_user_type || "0"),
    chatType: String(args.chat_type || "0")
  };
}

function buildSendPushPreview(chatInfo, message) {
  const payloadObject = {
    ext: {
      extType: 1,
      extBody: {
        bizType: "1",
        bizData: {
          quote: {}
        },
        bsData: {}
      }
    },
    bodies: [
      {
        msg: message,
        type: "txt"
      }
    ],
    push: "1"
  };

  const form = {
    imUserType: String(chatInfo.imUserType || "2"),
    imId: String(chatInfo.imId),
    imApp: String(chatInfo.imApp || "1"),
    save: "",
    count: "1",
    imClientId: generateClientId(),
    oppositeImId: String(chatInfo.oppositeImId),
    oppositeUserId: String(chatInfo.oppositeUserId),
    oppositeImUserType: String(chatInfo.oppositeImUserType || "0"),
    chatType: String(chatInfo.chatType || "0"),
    msgTime: String(Date.now()),
    msgType: "txt",
    payload: JSON.stringify(payloadObject)
  };

  return {
    url: "https://api-lpt.liepin.com/api/com.liepin.im.b.chat.send-push",
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8"
    },
    form,
    body: new URLSearchParams(form).toString(),
    payloadObject
  };
}

function installContextProbe() {
  if (window.__lptSendChatContextProbe?.installed) {
    return;
  }

  const logs = [];
  const push = (entry) => {
    logs.push(entry);
    if (logs.length > 100) logs.shift();
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__lptSendChatMeta = { method, url };
    return originalOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function(body) {
    const meta = this.__lptSendChatMeta || {};
    this.addEventListener("loadend", () => {
      const url = meta.url || "";
      if (!/to-chat2|chat-list|get-contact-list|before-chat/.test(url)) return;

      push({
        url,
        method: meta.method || "POST",
        body: typeof body === "string" ? body : "",
        status: this.status,
        responseText: typeof this.responseText === "string" ? this.responseText : ""
      });
    });
    return originalSend.call(this, body);
  };

  window.__lptSendChatContextProbe = {
    installed: true,
    logs
  };
}

function pickInboundCard(options) {
  const candidateKeyword = String(options.candidateKeyword || "").trim();
  const cardIndex = Number.isFinite(options.cardIndex) ? options.cardIndex : 0;

  const buttons = Array.from(document.querySelectorAll("button"))
    .filter((button) => (button.innerText || button.textContent || "").trim().includes("回复TA"));

  const cards = buttons.map((replyButton, index) => {
    const card = findCardContainer(replyButton);
    const rawText = ((card && card.innerText) || "").trim();
    return {
      index,
      replyButton,
      rawText,
      preview: rawText.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 12)
    };
  });

  if (candidateKeyword) {
    return cards.find((item) => item.rawText.includes(candidateKeyword)) || null;
  }

  return cards[cardIndex] || null;
}

function findCardContainer(replyButton) {
  let current = replyButton;
  while (current && current !== document.body) {
    const text = (current.innerText || "").trim();
    if (text.includes("回复TA") && text.includes("通过筛选")) return current;
    current = current.parentElement;
  }
  return replyButton.closest("li, article, section, div");
}

async function waitForChatContext(startIndex, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const logs = window.__lptSendChatContextProbe?.logs || [];
    const recent = logs.slice(startIndex);
    const openChat = recent.find((item) => item.url.includes("to-chat2") && item.status === 200);
    const chatList = recent.find((item) => item.url.includes("chat-list") && item.status === 200);
    if (openChat && chatList) {
      const parsed = parseChatInfo(chatList);
      if (parsed) {
        return {
          ok: true,
          openChat,
          chatInfo: parsed
        };
      }
    }
    await sleep(250);
  }
  return {
    ok: false,
    error: "Timed out waiting for to-chat2/chat-list response."
  };
}

function parseChatInfo(chatListEntry) {
  try {
    const json = JSON.parse(chatListEntry.responseText || "{}");
    const list = json?.data?.list || [];
    const sample = list.find((item) => item && item.imId && item.oppositeImId && item.oppositeUserId) || list[0];
    if (!sample) return null;

    return {
      imUserType: sample.imUserType || "2",
      imId: sample.imId,
      imApp: "1",
      oppositeImId: sample.oppositeImId,
      oppositeUserId: sample.oppositeUserId,
      oppositeImUserType: sample.oppositeImUserType || "0",
      chatType: sample.chatType || "0"
    };
  } catch {
    return null;
  }
}

function normalizeBoolean(value) {
  if (value === true || value === "true" || value === "1" || value === 1) {
    return true;
  }
  return false;
}

function generateClientId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID().replace(/-/g, "");
  }
  return String(Date.now()) + Math.random().toString(16).slice(2, 18);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (typeof module !== "undefined") {
  module.exports = run;
}

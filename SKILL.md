---
name: lpt-recruiter-cli
description: "Use when working with Liepin recruiter enterprise site `lpt.liepin.com`: reverse engineer recruiter-side APIs, search resumes, inspect candidate details, list jobs, read chat threads, prepare or send recruiter IM messages, and turn those LPT browser flows into reusable CLI or skill workflows."
---

# LPT Recruiter CLI

This skill packages recruiter-side Liepin (`lpt.liepin.com`) browser workflows and API findings into reusable scripts and references. Use it when the user wants to search recruiter resumes, inspect candidate detail pages, work with recruiter chat, list or inspect jobs, or continue turning LPT flows into CLI-style tools.

## Dependencies

This skill is not standalone. Another agent can only use it successfully if these prerequisites are available:

- `bb-browser`
  - required for the real browser tab, page eval, snapshot, and interaction flow
- `node`
  - required to run and compose the JavaScript scripts in `scripts/`
- a Chrome session that `bb-browser` can control
  - the browser must be discoverable by `bb-browser`
- an already logged-in `lpt.liepin.com` recruiter session
  - seeker-side Liepin login is not enough

Optional but useful:

- `gh`
  - only needed if the user wants to publish or maintain this skill on GitHub

## Before You Start

Always verify the environment first:

```bash
which bb-browser
which node
bb-browser tab
```

Expected outcome:

- `bb-browser` exists in `PATH`
- `node` exists in `PATH`
- `bb-browser tab` can see at least one controllable page target

If `bb-browser` shows `No page target found`, fix the browser connection first. Do not continue with LPT scripts until a real page target exists.

## Authentication Requirement

The operator must already be logged into:

- `https://lpt.liepin.com`

Many recruiter-side APIs will fail or degrade if:

- the browser is not logged in
- the session is expired
- the script is running on a non-LPT page
- the script tries to call a context-sensitive endpoint outside the current page flow

## When To Use

- The task is on `lpt.liepin.com`, not seeker-side Liepin
- The user wants recruiter-side actions such as resume search, detail lookup, inbound list handling, chat context, or job listing
- The user wants to reverse engineer or stabilize LPT APIs behind real browser flows
- The user wants to convert a working LPT browser flow into a reusable script, skill, MCP tool, or CLI command

## Core Rule

Most LPT endpoints depend on the real logged-in page context. Prefer driving the real page first, then intercepting or reusing page-native requests. Do not assume a backend API can be called cold from Node without the browser context.

## Capability Map

Read these scripts directly when you need them:

- `scripts/search_resume.js`
  - Resume search from the real recruiter search page
  - Supports structured keyword composition plus `city_code`, `workyears`, and salary post-filtering
- `scripts/resume_detail.js`
  - Resume detail extraction
  - API-first with DOM fallback because the main detail API is context-sensitive
- `scripts/inbound_list.js`
  - Recruiter inbound application list
- `scripts/open_chat_context.js`
  - Resolve chat context before reading or sending messages
- `scripts/list_conversations.js`
  - Recruiter chat/contact overview
- `scripts/list_chat_messages.js`
  - Read chat messages
- `scripts/send_chat_message.js`
  - High-risk write path for recruiter IM
- `scripts/change_inbound_status.js`
  - High-risk write path for recruiter inbound status changes
- `scripts/list_jobs.js`
  - Recruiter job list
- `scripts/get_job_detail.js`
  - Recruiter job detail
- `scripts/index.js`
  - Aggregated exports for the current script set

## Search Workflow

For resume search, use this strategy:

1. Build a structured keyword string instead of a natural-language sentence.
2. Put semantic terms into keywords.
3. Put hard constraints into explicit filters.
4. Rerank locally using business-priority terms.

### Keyword Composition

- Chinese terms: separate with spaces
- English terms: separate with commas
- Good:
  - `AI产品经理 招聘系统 人力数字化 Agent,CRM,Dify`
- Bad:
  - full natural-language requirement paragraphs inside one query string

### Search Inputs Already Supported

In `scripts/search_resume.js`, the useful inputs are:

- `query`
- `keywords`
- `core_terms`
- `background_terms`
- `city_code`
- `workyears`
- `salary_low_k`
- `salary_high_k`
- `preferred_terms`

### Recommended Search Pattern

For recruiter-style search requests, first search with:

- core role terms
- business/background terms
- city code
- work year range

Then rerank with:

- `preferred_terms`
- company names
- product/domain markers such as `招聘`, `招聘系统`, `HR`, `人力数字化`, `Agent`, `CRM`, `Dify`, `Coze`, `FastGPT`

## Read Before Write

Treat these scripts as write-risk operations:

- `scripts/send_chat_message.js`
- `scripts/change_inbound_status.js`

Default stance:

- prefer preview or prepare mode first
- confirm page context before sending or updating anything
- never assume “safe to send” without explicit user intent

## References

Load only the reference file you need:

- `references/lpt_api_map.md`
  - Full current interface map and risk/status table
- `references/job_detail_schema.md`
  - Job detail response schema
- `references/job_list_schema.md`
  - Job list response schema
- `references/chat_conversation_schema.md`
  - Conversation overview schema
- `references/chat_message_schema.md`
  - Chat read/send schema

## Practical Guidance

- If search quality looks wrong, first check whether the query was natural language instead of structured keywords.
- If detail APIs return `-1400`, reuse the current page URL context and retry inside the page.
- If chat operations fail, resolve context with `open_chat_context.js` before trying to read or send.
- If the user wants portability, keep this skill self-contained and copy updated scripts here instead of pointing back to another workspace.

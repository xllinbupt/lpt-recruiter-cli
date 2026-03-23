# LPT API Map

这份文档把当前已经确认或初步确认的猎聘企业版 `lpt` 接口，统一整理成一张总表。

目标：

1. 方便后续做 SDK / MCP / service wrapper。
2. 区分“已现场确认”和“前端 chunk 反推”。
3. 区分只读接口和写接口。
4. 给每条链路标清楚当前对应的原型文件和 schema 文件。

## 状态说明

- `confirmed_live`
  - 用已登录页面真实请求确认过
- `confirmed_bundle`
  - 从前端 chunk / bundle 明确反推出
- `prototype_only`
  - 原型已写，但字段或返回样本还没完全收紧

## 风险说明

- `low`
  - 只读，不会产生业务副作用
- `medium`
  - 可能改变页面状态，但通常不直接触达外部
- `high`
  - 会真正写业务数据、触达候选人或消耗资源

## 简历与搜索

| 能力 | 方法 | 接口 | 状态 | 风险 | 当前原型 |
|---|---|---|---|---|---|
| 搜索人才 | `POST` | `/api/com.liepin.searchfront4r.b.search` | `confirmed_live` | `low` | `search_resume.js` |
| 搜索建议 | `POST` | `/api/com.liepin.searchfront4r.b.get-suggest` | `confirmed_live` | `low` | 未单独封装 |
| 简历详情主接口 | `POST` | `/api/com.liepin.rresume.usere.pc.get-resume-detail` | `confirmed_live` | `low` | `resume_detail.js` |
| 简历评论列表 | `POST` | `/api/com.liepin.rresume.usere.comment.list-bpc` | `confirmed_live` | `low` | 未单独封装 |
| 简历风险提示 | `POST` | `/api/com.liepin.rresume.usere.pc.get-resume-bright-risk` | `confirmed_live` | `low` | 未单独封装 |
| 简历 QA | `POST` | `/api/com.liepin.rresume.usere.pc.get-resume-qa` | `confirmed_live` | `low` | 未单独封装 |
| 简历招聘记录 | `POST` | `/api/com.liepin.rresume.operatorrecord.get-resume-recruit-record` | `confirmed_live` | `low` | 未单独封装 |

## 主动投递

| 能力 | 方法 | 接口 | 状态 | 风险 | 当前原型 |
|---|---|---|---|---|---|
| 主动投递列表 | `POST` | `/api/com.liepin.rapply.platform.e.serch-by-usere.v2` | `confirmed_live` | `low` | `inbound_list.js` |
| 批量改投递状态 | `POST` | `/api/com.liepin.rapply.platform.e.batch-modify-applyStatus` | `confirmed_bundle` + 页面已见 | `high` | `change_inbound_status.js` |
| 批量删除投递 | `POST` | `/api/com.liepin.rapply.platform.e.batch-delete` | `confirmed_bundle` | `high` | 未单独封装 |

## IM 与会话

| 能力 | 方法 | 接口 | 状态 | 风险 | 当前原型 |
|---|---|---|---|---|---|
| 打开聊天 | `POST` | `/api/com.liepin.im.b.chat.to-chat2` | `confirmed_live` | `medium` | `open_chat_context.js` |
| 会话总览 | `POST` | `/api/com.liepin.im.b.contact.get-contact-list` | `confirmed_live` | `low` | `list_conversations.js` |
| 聊天前置 | `POST` | `/api/com.liepin.im.b.chat.before-chat` | `confirmed_live` | `low` | 间接使用 |
| 消息列表 | `POST` | `/api/com.liepin.im.b.chat.chat-list` | `confirmed_live` | `low` | `list_chat_messages.js` |
| 发送前输入上报 | `POST` | `/api/com.liepin.im.b.chat.input-report` | `confirmed_live` | `medium` | 未单独封装 |
| 发送文本消息 | `POST` | `/api/com.liepin.im.b.chat.send-push` | `confirmed_live` | `high` | `send_chat_message.js` |
| IM 预演 | 多接口 | `to-chat2 + chat-list + send-push preview` | `prototype_only` | `medium` | `prepare_send_im.js` |

## 职位列表与详情

| 能力 | 方法 | 接口 | 状态 | 风险 | 当前原型 |
|---|---|---|---|---|---|
| 职位列表主接口 | `POST` | `/api/com.liepin.kuafu.ejobmanage.pc.ejobinfo.query.get-ejob-list` | `confirmed_live` | `low` | `list_jobs.js` |
| 轻量职位列表 | `POST` | `/api/com.liepin.kuafu.ejobmanage.pc.get-ejob-list-from-manager` | `confirmed_bundle` | `low` | 兼容进 `list_jobs.js` |
| 另一套职位管理列表 | `POST` | `/api/com.liepin.job.b.ejobmanage.get-ejob-manage-list` | `confirmed_bundle` | `low` | 兼容进 `list_jobs.js` |
| 职位详情主接口 | `POST` | `/api/com.liepin.job.b.ejobinfo.show-ejob-detail` | `confirmed_bundle` | `low` | `get_job_detail.js` |
| 职位日志 | `POST` | `/api/com.liepin.job.b.ejobinfo.get-ejob-operate-log-form-list` | `confirmed_bundle` | `low` | `get_job_detail.js` |
| 职位 helper 信息 | `POST` | `/api/com.liepin.job.b.ejobext.get-job-helper-info` | `confirmed_bundle` | `low` | `get_job_detail.js` |
| 职位补充详情 | `POST` | `/api/com.liepin.job.b.ejobinfo.get-detail` | `confirmed_bundle` | `low` | `get_job_detail.js` |
| helper 改写职位 | `POST` | `/api/com.liepin.job.b.ejobedit.update-job-by-job-helper` | `confirmed_bundle` | `high` | 未单独封装 |
| 管理员审核职位 | `POST` | `/api/com.liepin.job.b.ejobaudit.audit-by-manager` | `confirmed_bundle` | `high` | 未单独封装 |

## 职位发布与管理

| 能力 | 方法 | 接口 | 状态 | 风险 | 当前原型 |
|---|---|---|---|---|---|
| 发布页初始化 | `POST` | `/api/com.liepin.kuafu.ejobmanage.pc.ejobinfo.query.get-ejob-publish-info` | `confirmed_live` | `low` | 未单独封装 |
| 海外地点配置 | `POST` | `/api/com.liepin.job.jobconfig.get-publish-overseadq` | `confirmed_live` | `low` | 未单独封装 |
| 地图开关 | `POST` | `/api/com.liepin.kuafu.address.pc.tencent-map-switch` | `confirmed_live` | `low` | 未单独封装 |
| AI 对话 id | `POST` | `/api/com.liepin.kuafu.job.ai.get-conversation-id` | `confirmed_live` | `low` | 未单独封装 |
| AI 入口展示 | `POST` | `/api/com.liepin.kuafu.job.ai.show-entrance` | `confirmed_live` | `low` | 未单独封装 |
| JD AI 配置 | `POST` | `/api/com.liepin.job.jobconfig.get-jobdesc-ai-config4e` | `confirmed_live` | `low` | 未单独封装 |
| 同事列表 | `GET` | `/api/com.liepin.job.b.ejobshare.get-workmate-list` | `confirmed_live` | `low` | 未单独封装 |
| 职位解析辅助 | `POST` | `/api/com.liepin.kuafu.ejobmanage.ejobhelper.parse-job` | `confirmed_live` | `medium` | 未单独封装 |
| 是否从 manager 发布 | `POST` | `/api/com.liepin.kuafu.ejobmanage.pc.is-publish-job-from-manager` | `confirmed_live` | `low` | 未单独封装 |

## 当前原型文件

| 文件 | 角色 |
|---|---|
| `search_resume.js` | 人才搜索 |
| `resume_detail.js` | 简历详情 |
| `inbound_list.js` | 主动投递列表 |
| `change_inbound_status.js` | 改主动投递状态 |
| `open_chat_context.js` | 打开聊天上下文 |
| `list_conversations.js` | 会话总览 |
| `list_chat_messages.js` | 消息列表 |
| `send_chat_message.js` | 发消息 |
| `prepare_send_im.js` | 发消息预演 |
| `list_jobs.js` | 职位列表 |
| `get_job_detail.js` | 职位详情 |
| `index.js` | 统一入口 |

## 当前 schema 文件

| 文件 | 说明 |
|---|---|
| `job_detail_schema.md` | 职位详情 schema |
| `job_list_schema.md` | 职位列表 schema |
| `chat_conversation_schema.md` | 会话总览 schema |
| `chat_message_schema.md` | 消息与发送 schema |

## 下一步最值得补的点

1. 把简历详情也补一份单独 `resume_detail_schema.md`
2. 把主动投递补一份 `inbound_schema.md`
3. 给高风险写接口统一补 `prepare_*` / `confirm_*` 双层模式
4. 在真实登录态里再抓一次职位详情与职位列表样本，收紧字段类型

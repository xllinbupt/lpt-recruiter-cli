# LPT Chat Conversation Schema

这份文档描述当前 `list_conversations.js` 的会话总览结构，以及它依赖的核心 IM 接口。

## 已确认链路

- `POST /api/com.liepin.im.b.chat.to-chat2`
  - 用于从候选人卡片打开聊天上下文
- `POST /api/com.liepin.im.b.contact.get-contact-list`
  - 当前 `list_conversations.js` 的核心来源
- `POST /api/com.liepin.im.b.chat.before-chat`
  - 会话打开前置接口

## 当前原型策略

- 从 `resume/apply -> 回复TA` 进入聊天
- 监听 `get-contact-list`
- 从返回里宽松识别“会话数组”
- 做统一字段归一化

## 当前归一化输出

`list_conversations.js` 当前把每条会话归一成：

```json
{
  "userId": "string",
  "oppositeUserId": "string",
  "imId": "string",
  "oppositeImId": "string",
  "imUserType": "string|number",
  "oppositeImUserType": "string|number",
  "chatType": "string|number",
  "name": "string",
  "avatar": "string",
  "lastMessageTime": "string|number",
  "lastMessagePreview": "string",
  "unreadCount": "string|number",
  "raw": {}
}
```

## 归一化字段来源

当前代码会从这些候选字段中择一取值：

- `userId | uid`
- `oppositeUserId | oppositeUid | usercId | usercIdEncode`
- `imId`
- `oppositeImId`
- `imUserType`
- `oppositeImUserType`
- `chatType`
- `contactName | resName | name | nickname`
- `avatar | headPic | avatarUrl`
- `msgTime | lastMsgTime | lastMessageTime`
- `lastMsg | lastMessage | msg`
- `payload | lastPayload | msgPayload`
- `unreadCount | unread | notReadCount`

## 现阶段结论

- `get-contact-list` 能作为“会话总览”接口使用。
- 这组字段目前还是宽松归一化，不排除后续还需要根据真实返回样本再收紧。
- 如果后面拿到稳定会话列表请求体，也值得补一版 API-direct 模式，不再依赖点击 `回复TA`。

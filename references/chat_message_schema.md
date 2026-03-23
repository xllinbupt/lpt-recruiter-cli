# LPT Chat Message Schema

这份文档描述当前 `list_chat_messages.js` 和 `send_chat_message.js` 涉及的消息读取与发送结构。

## 已确认接口

- `POST /api/com.liepin.im.b.chat.to-chat2`
- `POST /api/com.liepin.im.b.chat.chat-list`
- `POST /api/com.liepin.im.b.chat.input-report`
- `POST /api/com.liepin.im.b.chat.send-push`

## 读取消息

### 当前原型来源

`list_chat_messages.js` 当前通过：

1. 打开 `resume/apply`
2. 点击 `回复TA`
3. 监听 `chat-list`
4. 把返回里的 `data.list` 归一化

### `chatInfo` 结构

```json
{
  "totalCount": 0,
  "hasMore": false,
  "imUserType": "2",
  "imId": "string",
  "imApp": "1",
  "oppositeImId": "string",
  "oppositeUserId": "string",
  "oppositeImUserType": "0",
  "chatType": "0",
  "lastMessageId": "string",
  "lastMessageTime": "string|number"
}
```

### 单条消息归一化结构

```json
{
  "msgId": "string",
  "msgType": "string",
  "direction": "string|number",
  "msgTime": "string|number",
  "readflag": "string|number|boolean",
  "oppositeRead": "string|number|boolean",
  "userId": "string",
  "oppositeUserId": "string",
  "imId": "string",
  "oppositeImId": "string",
  "chatType": "string|number",
  "preview": "string",
  "payload": {}
}
```

### 已见原始字段

从此前真实 `chat-list` 返回里已经确认过这些字段：

- `msgSendImId`
- `userId`
- `oppositeUserId`
- `imId`
- `oppositeImId`
- `msgTime`
- `msgId`
- `msgType`
- `payload`
- `imUserType`
- `oppositeImUserType`
- `chatType`
- `direction`
- `readflag`
- `oppositeRead`
- `revokeFlag`

## 发送消息

### 发送前上报

- `POST /api/com.liepin.im.b.chat.input-report`

示例字段：

- `imId`
- `imApp`
- `oppositeImId`

### 真正发送接口

- `POST /api/com.liepin.im.b.chat.send-push`

### 当前发送表单结构

```json
{
  "imUserType": "2",
  "imId": "string",
  "imApp": "1",
  "save": "",
  "count": "1",
  "imClientId": "string",
  "oppositeImId": "string",
  "oppositeUserId": "string",
  "oppositeImUserType": "0",
  "chatType": "0",
  "msgTime": "string|number",
  "msgType": "txt",
  "payload": "{...json string...}"
}
```

### `payload` 解码结构

```json
{
  "ext": {
    "extType": 1,
    "extBody": {
      "bizType": "1",
      "bizData": {
        "quote": {}
      },
      "bsData": {}
    }
  },
  "bodies": [
    {
      "msg": "text",
      "type": "txt"
    }
  ],
  "push": "1"
}
```

## 现阶段结论

- `chat-list` 已经足够作为“消息列表主接口”。
- `send-push` 已经足够作为“文本消息主写接口”。
- 当前发送能力仍建议默认 preview，再人工确认。
- 页面还有 `wss://socket-long.liepin.com/mqtt` 活动，但文本消息最终写链路目前仍以 `send-push` 为准。

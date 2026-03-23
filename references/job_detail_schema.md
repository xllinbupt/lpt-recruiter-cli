# LPT Job Detail Schema

这份文档描述当前 `get_job_detail.js` 的 API-first 结果结构，基于猎聘企业版 `job-detail` 前端 chunk 反推出的接口和字段。

## 主接口

- `POST /api/com.liepin.job.b.ejobinfo.show-ejob-detail`
  - 主参数：`ejobId`
- `POST /api/com.liepin.job.b.ejobinfo.get-ejob-operate-log-form-list`
  - 主参数：`ejobId`
- `POST /api/com.liepin.job.b.ejobext.get-job-helper-info`
  - 主参数：`ejobId`
- `POST /api/com.liepin.job.b.ejobinfo.get-detail`
  - 主参数：`ejobId`
  - 可选：`sfrom`

## 典型原始字段

从 `show-ejob-detail` 前端使用痕迹里已确认到这些字段名：

- `ejobId`
- `ejobTitle`
- `ejobSalaryStr`
- `ejobDqName`
- `detailEdulevelName`
- `detailWorkYears`
- `detailDuty`
- `detailDept`
- `detailLanguageName`
- `detailIndustryName`
- `detailRecruitCnt`
- `detailWorkdayCnt`
- `detailRegular`
- `detailTags`
- `ejobAddress`
- `ejobExpireVo.expireTime`
- `ejobPublicTime`
- `ejobTypeCode`
- `ejobSubType`
- `ejobStatusCode`
- `ejobAuditCode`
- `managerAuditStatus`
- `ejobTotalApplyCnt`
- `connectNumber`
- `ejobLableList`
- `ejobUnAuditReason`
- `ejobUpdateUrl`
- `employmentType.employmentTypeName`
- `usereName`
- `usereTitle`
- `userePendant`
- `userePhoto`
- `sensitiveWords`
- `ejobActionList`

## 当前归一化输出

`get_job_detail.js` 当前会把主详情归一成下面这个结构：

```json
{
  "jobId": "string",
  "title": "string",
  "salary": "string",
  "city": "string",
  "address": "string",
  "degree": "string",
  "workYears": "string",
  "recruitCount": "string|number",
  "workdayCount": "string|number",
  "internMonth": "string|number",
  "regularInfo": "string|number",
  "department": "string",
  "language": "string",
  "industry": "string",
  "employmentType": "string",
  "subtype": "string|number",
  "typeCode": "string|number",
  "statusCode": "string|number",
  "auditCode": "string|number",
  "managerAuditStatus": "string|number",
  "connectNumber": "string|number",
  "totalApplyCount": "string|number",
  "labels": [],
  "description": "string",
  "sensitiveWords": [],
  "publicTime": "string",
  "expireTime": "string",
  "publisher": {
    "name": "string",
    "title": "string",
    "pendant": "string",
    "photo": "string"
  },
  "publishInfo": {
    "submitManagerAuditTime": "string",
    "unAuditReason": "string",
    "updateUrl": "string"
  }
}
```

## 日志结构

`get-ejob-operate-log-form-list` 当前归一为：

```json
{
  "ejobCreateTime": "string",
  "count": 0,
  "list": [
    {
      "createTime": "string",
      "name": "string",
      "userLogin": "string",
      "operatorKind": "string"
    }
  ]
}
```

## 现阶段结论

- `show-ejob-detail` 已经足够视为“职位详情主接口”。
- `get-detail` 更像补充接口，不像主详情来源。
- `get-job-helper-info` 是编辑辅助信息，不是主详情主体。
- 仍建议后续用已登录会话再抓一遍真实响应样本，补全字段类型和嵌套结构。

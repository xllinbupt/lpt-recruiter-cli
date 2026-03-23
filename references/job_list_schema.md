# LPT Job List Schema

这份文档描述当前 `list_jobs.js` 的字段归一化结果，以及我在职位列表相关前端 chunk 里看到的接口形态。

## 已确认主接口

这条是之前在企业版职位管理页现场确认到的主列表接口：

- `POST /api/com.liepin.kuafu.ejobmanage.pc.ejobinfo.query.get-ejob-list`

## 在前端 chunk 中看到的相关接口

从职位列表相关 chunk 里还看到了两条相近接口：

- `POST /api/com.liepin.kuafu.ejobmanage.pc.get-ejob-list-from-manager`
  - 更像“从职位管理里选职位”的轻量列表接口
- `POST /api/com.liepin.job.b.ejobmanage.get-ejob-manage-list`
  - 使用 `ejobManageQueryInputVo=<json>` 提交筛选条件

说明：

- 企业版职位体系里至少存在两套或多套列表接口。
- 当前原型 `list_jobs.js` 仍以已经现场确认过的 `get-ejob-list` 为优先目标。
- 为了兼容不同返回形态，我把字段归一化做成了“双命名兼容”。

## 在 chunk 中看到的列表字段

### 形态 A

- `ejobId`
- `ejobTitle`
- `ejobDqName`
- `ejobSalaryStr`
- `ejobTypeCode`
- `ejobActionType`

### 形态 B

- `ejob_id`
- `ejob_title`
- `ejobDqName`
- `ejobSalaryStr`
- `ejobManageStatus`
- `ejob_refreshtime`
- `ejob_createtime`
- `ejob_salarylow`
- `ejob_salaryhigh`
- `ejobBusinessVo`

## 当前归一化输出

`list_jobs.js` 当前归一成：

```json
{
  "ejobId": "string",
  "title": "string",
  "salary": "string",
  "salaryLow": "string|number",
  "salaryHigh": "string|number",
  "city": "string",
  "workYears": "string",
  "degree": "string",
  "status": "string|number",
  "refreshTime": "string",
  "createTime": "string",
  "recruitCount": "string|number",
  "industry": "string",
  "department": "string",
  "typeCode": "string|number",
  "businessInfo": {},
  "link": "string"
}
```

## 当前结论

- `get-ejob-list` 仍然可以视为职位管理主列表接口。
- `get-ejob-list-from-manager` 更像轻量选择器接口。
- `get-ejob-manage-list` 很可能是另一套职位管理实现或旧链路。
- 目前最稳的策略仍然是：
  - 优先拦截真实页面 XHR
  - 统一做字段归一化
  - DOM 作为兜底

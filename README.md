# 吴国强的知识库 / 小强问答（RAG Knowledge Base）

一个基于 **Nuxt 3 全栈** 的私有知识库 + AI 问答应用。上传 PDF/Word/文本等文件后，自动建立索引，可以用自然语言提问，AI 会基于知识库内容给出带引用来源的准确回答。

---

## ✨ 功能特性

- 📁 **文件上传与管理**：支持 PDF / DOCX / DOC / TXT / MD / JSON / CSV / HTML / 代码文件等 16+ 种格式
- 🤖 **小强问答（RAG）**：TF-IDF + 余弦相似度检索，配合 LLM 生成带引用来源的回答
- 💾 **零外部服务依赖**：使用 Node 22 内置 `node:sqlite` + 自研 TF-IDF 向量存储，**不需要 Python / ChromaDB / 向量数据库服务**
- 🔗 **多 LLM 提供商**：已适配 基元律动(TokenRhythm) / OpenAI 兼容接口 / Ollama 本地部署，也自带 Mock 演示模式
- 🛡️ **完善的错误兜底**：从接口层、解析层到 LLM 调用层，每一步都有 try/catch + 降级方案，服务不崩
- 🧠 **多层抗 AI 幻觉**：System Prompt 强约束 + 上下文注入 + 引用来源透明展示 + 0 分结果过滤

---

## 🧱 技术栈全景

### 前端

| 技术 | 版本 | 作用 |
|---|---|---|
| **Nuxt** | 3.21.11 | SSR 全栈框架，统一前后端 |
| **Vue** | 3.5.41 | 组合式 API 构建 UI |
| **Vite** | 7.3.6 | 极速构建 + HMR 热更新 |
| **Nitro / H3** | 2.13.4 | 服务端运行时 + HTTP 框架 |
| **CSS 变量** | - | 自定义主题系统，无 UI 库依赖 |

### 后端 / 数据

| 技术 | 说明 |
|---|---|
| **`node:sqlite`（Node 22 内置）** | 文件元数据 & RAG 索引元数据持久化，零 npm 依赖 |
| **自研 TF-IDF 向量存储** | 纯 TypeScript，CJK 中文 N-gram 分词 + 余弦相似度检索，持久化到本地 JSON |
| **pdfjs-dist** | Mozilla 官方 PDF 解析，支持压缩流 & CID 中文字体 |
| **mammoth** | DOCX / DOC 文本提取 |
| **原生 `node:fs` / `node:path`** | 文件 IO & 路径处理 |

### LLM 提供商（任选其一）

| Provider | 说明 | 默认模型 |
|---|---|---|
| `tokenrhythm` | ✅ 当前默认，基元律动（OpenAI 兼容） | `deepseek-v4-flash` |
| `openai` | 任意 OpenAI 兼容接口 | 用户指定 |
| `ollama` | 本地私有化部署 | `llama2` |
| `mock` | 模拟模式，无需真实服务 | - |

---

## 🏗️ 整体架构

### 分层数据流图

```
┌────────────────────────────────────────────────────────────────────┐
│                        浏览器 / Vue 3 前端                          │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                │
│  │ pages/index  │ │ pages/upload │ │ pages/chat   │                │
│  │ (管理首页)   │ │ (上传页)     │ │ (小强问答)   │                │
│  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘                │
│         │ composables:   │                │                        │
│         └──── useFiles ──┴──── useRAG ────┘                        │
│                       │ $fetch / multipart/form-data               │
└───────────────────────┼────────────────────────────────────────────┘
                        │  HTTP
┌───────────────────────▼────────────────────────────────────────────┐
│              Nitro / H3 服务端 (Nuxt Server Routes)                 │
│                                                                     │
│  API 路由层：                                                       │
│  ┌──────────────┐  ┌─────────────────┐  ┌───────────────────────┐  │
│  │ POST /upload │  │ GET  /api/files │  │ POST /api/rag/query   │  │
│  │ POST /migrate│  │ GET  /files/:id │  │ POST /api/rag/index   │  │
│  │              │  │ DEL  /files/:id │  │ GET  /api/rag/status  │  │
│  │              │  │                 │  │ DEL /rag/docs/:id     │  │
│  └──────┬───────┘  └────────┬────────┘  └───────────┬───────────┘  │
│         │                   │                        │              │
│  ┌──────▼───────────────────▼────────────────────────▼──────────┐ │
│  │                   RAG Engine ([ragEngine.ts])                 │ │
│  │  · indexFile() : 提取文本 → 分块(500字) → 向量化 → 入库       │ │
│  │  · query()     : TF-IDF Top-K → Prompt → LLM → answer+sources│ │
│  └──────┬───────────────────┬────────────────────────┬──────────┘ │
│         │                   │                        │            │
│  ┌──────▼──────┐   ┌────────▼──────────┐   ┌───────▼──────────┐ │
│  │ [database.ts]│   │ [textExtractor.ts]│   │ [vectorStore.ts] │ │
│  │ node:sqlite  │   │ pdfjs-dist        │   │ TF-IDF +         │ │
│  │ knowledge.db │   │ mammoth           │   │ CJK N-gram       │ │
│  │  files 表    │   │ 原生 fs(纯文本)    │   │ 余弦相似度       │ │
│  │ rag_index表  │   │                   │   │ .vector-store    │ │
│  └──────────────┘   └───────────────────┘   └──────────────────┘ │
│         │                    │                         │          │
└─────────┼────────────────────┼─────────────────────────┼──────────┘
          │                    ▼                         │
          │          ┌─────────────────┐                 │
          └────────► │ uploads/ 目录   │ ◄───────────────┘
  实际文件 ─────────► │  - knowledge.db           (SQLite)
  持久化             │  - .vector-store.json    (向量索引)
                     │  - {fileId}.pdf / .docx  (原始文件本体)
                     └─────────────────┘
```

### 核心流程

1. **上传流程**：`FileUpload.vue` → `POST /api/upload` → 校验大小 → 写入磁盘 → `fs.statSync()` 获取真实 size → 写入 SQLite `files` 表
2. **索引流程**：管理页点击"建立 RAG 索引" → `POST /api/rag/index` → `ragEngine.indexFile()` → pdfjs/mammoth 提取文本 → 按 500 字分块（超长段落 while-loop 强切）→ CJK N-gram 分词 → TF-IDF 计算 → 写入 `.vector-store.json` + SQLite `rag_index` 表
3. **问答流程**：`ChatPanel.vue` 输入问题 → `POST /api/rag/query` → `ragEngine.query()` → 统一词汇表下 TF-IDF 余弦相似度检索 Top-5 → 构造 System Prompt（注入上下文 + 抗幻觉约束）→ 加历史对话 → 调 LLM → 返回 `{answer, sources[], usage}`

---

## 📂 项目目录结构

```
ai/
├── assets/
│   └── css/
│       └── main.css                  # 全局样式 + CSS 变量主题系统
├── components/
│   ├── ChatPanel.vue                 # 小强问答聊天面板
│   ├── FileList.vue                  # 文件列表展示
│   ├── FileUpload.vue                # 文件上传组件
│   ├── FileViewer.vue                # 文件预览（PDF/文本/代码）
│   └── RAGManagement.vue             # RAG 索引管理
├── composables/
│   ├── useFiles.ts                   # 文件相关全局复用逻辑
│   └── useRAG.ts                     # 问答 & 索引相关全局复用逻辑
├── layouts/
│   └── default.vue                   # 默认布局（导航栏 + 主内容区）
├── pages/
│   ├── index.vue                     # 首页：知识库管理总览
│   ├── upload.vue                    # 上传页
│   └── chat.vue                      # 小强问答页
├── server/
│   ├── api/
│   │   ├── files.get.ts              #    GET /api/files         文件列表
│   │   ├── migrate.post.ts           #   POST /api/migrate       JSON→SQLite 迁移
│   │   ├── upload.post.ts            #   POST /api/upload        文件上传
│   │   ├── files/
│   │   │   ├── [id].get.ts           #    GET /api/files/:id     文件预览/下载
│   │   │   └── [id].delete.ts        # DELETE /api/files/:id     删除文件
│   │   └── rag/
│   │       ├── index.post.ts         #   POST /api/rag/index     构建 RAG 索引
│   │       ├── query.post.ts         #   POST /api/rag/query     小强问答
│   │       ├── status.get.ts         #    GET /api/rag/status    索引状态
│   │       └── docs/
│   │           └── [id].delete.ts    # DELETE /api/rag/docs/:id  删除索引
│   └── utils/
│       ├── database.ts               # node:sqlite 封装（files / rag_index 表 CRUD）
│       ├── fileUtils.ts              # 纯工具函数：文件 ID、扩展名、大小格式化
│       ├── llmProvider.ts            # LLM 统一封装：TokenRhythm / OpenAI / Ollama / Mock
│       ├── migrate.ts                # JSON 历史数据 → SQLite 迁移逻辑
│       ├── ragEngine.ts              # RAG 中枢：indexFile + query
│       ├── textExtractor.ts          # 文本提取 + 500 字分块
│       └── vectorStore.ts            # 自研 TF-IDF 向量存储 + CJK N-gram
├── types/
│   └── file.ts                       # 全局类型定义
├── uploads/                          # 持久化目录（自动创建）
│   ├── knowledge.db                  # SQLite 数据库
│   ├── .vector-store.json            # 向量索引（TF-IDF）
│   └── {fileId}.pdf / .docx ...      # 原始文件本体
├── .env                              # 环境变量（API Key 等，不提交 git）
├── .env.example                      # 环境变量模板
├── nuxt.config.ts                    # Nuxt 配置（uploadDir、rag、maxFileSize）
├── package.json                      # 依赖清单
└── tsconfig.json                     # TS 配置
```

---

## 🚀 快速开始

### 环境要求

- **Node.js >= 22.0.0**（必需，因为用到了内置 `node:sqlite` 模块）
- **npm >= 10**

### 1. 安装依赖

```bash
npm install
```

> ✅ 说明：本项目不需要 Python、不需要 better-sqlite3、不需要 ChromaDB，`npm install` 即可完成。

### 2. 配置环境变量

复制 `.env.example` 为 `.env`，填写你的配置：

```bash
# .env
# 上传目录（相对或绝对路径，默认 ./uploads）
UPLOAD_DIR=./uploads

# 最大上传文件大小（字节），默认 50MB
MAX_FILE_SIZE=52428800

# ============ LLM 配置（小强问答使用） ============
# 可选: tokenrhythm | openai | ollama | mock
RAG_PROVIDER=tokenrhythm

# 基元律动（推荐，已配置好 API Key）
RAG_ENDPOINT=https://tokenrhythm.studio/v1
RAG_MODEL=deepseek-v4-flash
RAG_API_KEY=sk_tr_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### 3. 启动开发服务器

```bash
npm run dev
```

访问浏览器：**http://localhost:3000/**

### 4. 使用流程

1. 打开首页 → 上传简历、文档等文件
2. 点击「管理 RAG 索引」→ 选中文件 → 点击「建立索引」等待处理完成
3. 切换到「小强问答」页面 → 用自然语言提问 → AI 会基于知识库内容回答并显示引用来源

---

## 🔌 API 文档

所有接口返回格式统一为 JSON：

```json
{
  "success": true,
  "message": "...",
  "data": {}
}
```

错误时 HTTP 状态码为 4xx/5xx，消息体由 H3 `createError` 生成。

---

### 1. 文件上传

```
POST /api/upload
Content-Type: multipart/form-data
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `file` | File | 上传的文件（可多个同名字段） |

**响应示例**：

```json
{
  "success": true,
  "message": "成功上传 1 个文件",
  "files": [
    {
      "id": "1786097621779-xgugryv",
      "name": "1786097621779-xgugryv.pdf",
      "originalName": "吴国强2sz.pdf",
      "size": 245760,
      "mimeType": "application/pdf",
      "uploadedAt": "2026-08-07T...",
      "path": "C:\\Users\\...\\uploads\\1786097621779-xgugryv.pdf"
    }
  ]
}
```

**错误码**：`400` 无文件、`413` 超限、`500` 写入失败

---

### 2. 文件列表

```
GET /api/files
```

**响应**：

```json
{
  "success": true,
  "total": 1,
  "files": [ { "...FileRecord" } ]
}
```

---

### 3. 文件预览 / 下载

```
GET /api/files/:id
```

- 返回文件二进制流，`Content-Type` 为真实 MIME，`Content-Disposition` 支持 inline 预览
- 实际文件大小从磁盘 `fs.statSync` 读取，**不信任历史记录**，避免 `Content-Length: undefined`

---

### 4. 删除文件

```
DELETE /api/files/:id
```

**响应**：

```json
{ "success": true, "message": "文件已删除" }
```

---

### 5. 构建 RAG 索引

```
POST /api/rag/index
Content-Type: application/json

{ "fileIds": ["file-id-1", "file-id-2"] }
```

**响应**：

```json
{
  "success": true,
  "total": 1,
  "successCount": 1,
  "failedCount": 0,
  "results": [
    {
      "success": true,
      "docId": "1786097621779-xgugryv",
      "chunksIndexed": 5,
      "totalChars": 2480,
      "message": "成功索引 5 个文本块"
    }
  ]
}
```

**错误码**：`400` fileIds 为空

---

### 6. 小强问答（核心接口）

```
POST /api/rag/query
Content-Type: application/json

{
  "question": "吴国强有多少年工作经验？",
  "chatHistory": [
    { "role": "user", "content": "你好" },
    { "role": "assistant", "content": "您好，有什么可以帮您？" }
  ]
}
```

| 参数 | 必填 | 说明 |
|---|---|---|
| `question` | ✅ | 用户当前问题，不能为空字符串 |
| `chatHistory` | ❌ | 历史对话数组，支持多轮上下文 |

**响应**：

```json
{
  "success": true,
  "answer": "根据简历内容，吴国强有 8 年工作经验，求职意向为前端开发工程师。",
  "sources": [
    {
      "docId": "1786097621779-xgugryv",
      "fileName": "吴国强2sz.pdf",
      "content": "8年工作经验 | 求职意向：前端开发工程师...",
      "score": 0.8742
    }
  ],
  "usage": {
    "promptTokens": 412,
    "completionTokens": 28,
    "totalTokens": 440
  }
}
```

**错误码**：`400` question 为空；`500` 时**不会抛错**，而是在 `answer` 中返回错误信息 + 降级的检索内容。

---

### 7. RAG 索引状态

```
GET /api/rag/status
```

**响应**：

```json
{
  "success": true,
  "stats": { "totalDocs": 1, "totalChunks": 5 },
  "indexedDocs": [
    { "docId": "...", "fileName": "...", "indexedAt": "...", "chunksCount": 5 }
  ],
  "llmConfig": {
    "provider": "tokenrhythm",
    "endpoint": "https://tokenrhythm.studio/v1",
    "model": "deepseek-v4-flash"
  }
}
```

---

### 8. 删除文档索引

```
DELETE /api/rag/docs/:id
```

同时清理向量数据和 SQLite 中的 rag_index 记录，但**不删除物理文件本体**。

---

### 9. JSON → SQLite 数据迁移

```
POST /api/migrate
```

用于从旧版本（JSON 文件存储 `.records.json` / `.rag-index.json`）迁移到 SQLite。已存在的主键自动跳过，可重复调用。

---

## 🛡️ 错误兜底机制（分层防御）

### 第 1 层：API 路由 — 参数强校验

| 文件 | 校验内容 |
|---|---|
| [upload.post.ts](file:///c:/Users/wu/Desktop/ai/server/api/upload.post.ts) | formData 存在性、单文件大小超限（HTTP 413）、最外层 try/catch 包装 500 |
| [index.post.ts](file:///c:/Users/wu/Desktop/ai/server/api/rag/index.post.ts) | `fileIds` 必须是非空数组（HTTP 400） |
| [query.post.ts](file:///c:/Users/wu/Desktop/ai/server/api/rag/query.post.ts) | `question` 必须是非空字符串（HTTP 400） |

### 第 2 层：文本提取 — 解析失败不中断

- **PDF**：`pdfjs` 异常 → 返回空字符串，不影响其他文件索引
- **DOCX**：`mammoth` 异常 → 二进制清洗兜底
- **未知类型**：正则过滤非可见字符
- **超长单行**：while-loop 强切 500 字，保证任何文本都能分块

### 第 3 层：RAG Engine — 双链路 try/catch

- **`indexFile()`**：任何异常都返回 `{success: false, message: '索引失败: xxx'}`，不抛错
- **`query()`**：LLM API 失败（网络/限流/Key 错）→ 降级返回错误说明 + 已检索到的内容片段，用户至少还能看到检索结果

### 第 4 层：向量存储 — 持久化损坏自恢复

`.vector-store.json`：
- 不存在 → 空库启动
- 损坏 / parse 失败 → catch 兜底空库
- 老格式（数组）→ 打日志并跳过，提示重新建索引

### 第 5 层：LLM Provider — 无服务也能演示

- Provider 未配置 → 自动 Mock 模式，返回引导配置文案
- HTTP 非 200 → 抛错交给 RagEngine 接住降级
- SSE 流式解析单条失败 → 跳过不中断整条流

### 第 6 层：数据层 — 防御性编程

- SQLite：`mkdirSync(recursive: true)` 首次部署不用建目录
- `getDatabase()`：模块级单例，不重复打开连接
- 查询空结果：返回 `null`，调用方判空不崩

---

## 🧠 AI 幻觉处理（RAG 抗幻觉多层机制）

### 1. System Prompt 强约束（指令约束）

[ragEngine.ts#L211-L213](file:///c:/Users/wu/Desktop/ai/server/utils/ragEngine.ts#L211-L213)

```text
你是小强问答助手，服务于吴国强的知识库。
请基于检索到的相关文档内容来回答用户的问题。

如果检索到的内容足以回答问题，请根据内容给出准确回答。
如果检索到的内容不足以回答问题，请明确告知用户。

检索到的相关文档：
{上下文内容...}
```

→ 通过指令级约束让 LLM 优先"说不知道"而不是瞎编。

### 2. 上下文注入（数据约束）

- 每次请求都把 **Top-5 相关文档块** 拼进 system prompt
- 上下文为空时显式写入 `"（知识库中暂未检索到相关内容）"`，强制模型诚实
- 内容带上文件编号（`[文件名]: 内容`），引导模型在回答中引用

### 3. 引用来源透明化（可验证）

前端 ChatPanel 展示「引用来源」区块，每条包含：
- 真实文件名
- 相似度得分（分数越高越可信）
- 原文内容片段

→ 用户可点开原文核对，AI 编造成本高，能及时发现不一致。

### 4. 0 分结果过滤（检索噪声过滤）

`sources.filter(s => s.score > 0)` 只展示实际命中的块，避免 LLM 被不相关内容带偏。

### 5. CJK N-gram 分词保证召回质量

- 中文词：2-gram + 3-gram 组合，召回准确率远高于空格分词
- 统一词汇表检索，**消除向量维度不一致导致的假阴性 0 分**
- 检索到的内容越准确、越相关，LLM 编造空间越小

### 可选进一步增强

| 措施 | 说明 |
|---|---|
| 温度限制 | 调 `temperature: 0.2`，降低随机性 |
| 引用锚点校验 | 要求 LLM 在回答中标 `[来源1]`，后端校验引用 ID 真实存在 |
| 事实命中率校验 | 对答案每个关键事实句与 sources 原文做 `includes()` 扫描，低于阈值加警告 |
| 空库直接拒答 | `stats.totalDocs === 0` 时不调 LLM，直接回"请先上传文件并建立索引" |

---

## ⚙️ 配置详解（nuxt.config.ts + .env）

### .env 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `UPLOAD_DIR` | `./uploads` | 持久化目录（SQLite、向量文件、原始文件都在这） |
| `MAX_FILE_SIZE` | `52428800` (50MB) | 单文件最大字节数 |
| `RAG_PROVIDER` | `mock` | `tokenrhythm` / `openai` / `ollama` / `mock` |
| `RAG_ENDPOINT` | *(provider 默认)* | LLM 服务地址 |
| `RAG_MODEL` | *(provider 默认)* | 模型名 |
| `RAG_API_KEY` | *(空)* | TokenRhythm / OpenAI 需要 |

### nuxt.config.ts 运行时配置

```typescript
export default defineNuxtConfig({
  runtimeConfig: {
    uploadDir: process.env.UPLOAD_DIR || './uploads',
    rag: {
      provider: process.env.RAG_PROVIDER,
      endpoint: process.env.RAG_ENDPOINT,
      model: process.env.RAG_MODEL,
      apiKey: process.env.RAG_API_KEY
    },
    public: {
      maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '52428800')
    }
  }
})
```

---

## 🧪 测试与覆盖率

项目包含完整的测试套件（vitest），覆盖：

- `fileUtils.ts` — **90.7%**：formatFileSize 边界（NaN、负数、0、超大值）
- `vectorStore.ts` — **91.3%**：TF-IDF 增删查、统一词汇表、老格式兼容、resetDefaultStore
- `ragEngine.ts` — **82.2%**：索引流程、query、索引删除、统计信息
- `textExtractor.ts` — **48.1%**：分块逻辑（超长单行、空文本），PDF/DOCX 因外部依赖偏低
- `llmProvider.ts` — **21.5%**：Mock 模式，真实 API 调用需网络未测

运行测试：

```bash
npm run test
npm run coverage   # 生成覆盖率报告到 coverage/
```

---

## 🚢 部署建议

### 方案 1：PM2 + Nginx（推荐生产）

```bash
# 1. 构建生产包
npm run build

# 2. 安装 PM2
npm install -g pm2

# 3. 启动
pm2 start .output/server/index.mjs --name knowledge-base

# 4. Nginx 反代（建议带 HTTPS）
# location / {
#   proxy_pass http://127.0.0.1:3000;
#   client_max_body_size 50m;   # 与 MAX_FILE_SIZE 匹配
# }
```

**注意事项**：
- `uploads/` 目录必须挂持久化卷（Docker 场景 `-v ./uploads:/app/uploads`）
- `.env` 放服务器本地，不要提交 git（已在 `.gitignore`）
- Linux 环境确保 UTF-8 locale，避免中文文件名乱码

### 方案 2：内网穿透（临时分享）

```bash
npx localtunnel --port 3000
# 或 ngrok http 3000
```

适合演示用，有效期较短。

---

## 📜 License

MIT

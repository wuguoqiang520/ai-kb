/**
 * 文本提取模块
 *
 * 负责从多种格式的文件中提取纯文本，并按段落分块（chunking），
 * 为后续向量化与检索提供结构化输入。支持格式包括：
 * - 纯文本类：TXT / MD / JSON / CSV / HTML / CSS / JS / TS / PY / JAVA
 * - PDF：通过 pdfjs-dist 解析每页文本
 * - DOCX / DOC：通过 mammoth 提取原始文本
 *
 * 在项目角色：作为 RAG 流程的入口环节，由 ragEngine.indexFile 调用，
 * 产出的 Chunk[] 交由 vectorStore 进行向量化存储。
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

/**
 * 文本块接口
 * 表示文档切分后的一个最小检索单元
 */
export interface Chunk {
  id: string                 // 文本块唯一 ID
  docId: string              // 所属文档 ID
  content: string            // 文本块内容
  metadata: {
    startLine?: number       // 起始行号（可选）
    endLine?: number         // 结束行号（可选）
    page?: number            // 页码（PDF 适用，可选）
  }
}

/**
 * 文本提取结果接口
 * 描述一份文档提取后的完整产物
 */
export interface ExtractedText {
  docId: string              // 文档 ID
  chunks: Chunk[]            // 切分后的文本块数组
  totalChars: number         // 原始文本总字符数
  fileName: string           // 文件名
}

// 单个文本块的最大字符数
const CHUNK_SIZE = 500
// 文本块之间的重叠字符数（当前实现中作为常量保留）
const CHUNK_OVERLAP = 50

/**
 * 从文件中提取文本并分块
 * 根据扩展名选择对应的提取策略
 * @param filePath 文件绝对路径
 * @param fileName 原始文件名（用于判断扩展名）
 * @param docId 文档 ID
 * @returns 提取结果（含分块）
 */
export async function extractTextFromFile(
  filePath: string,
  fileName: string,
  docId: string
): Promise<ExtractedText> {
  const ext = path.extname(fileName).toLowerCase() // 取扩展名并转小写

  let text = ''

  switch (ext) {
    // 纯文本类文件，直接以 UTF-8 读取
    case '.txt':
    case '.md':
    case '.json':
    case '.csv':
    case '.html':
    case '.css':
    case '.js':
    case '.ts':
    case '.py':
    case '.java':
      text = fs.readFileSync(filePath, 'utf-8')
      break
    case '.pdf':
      // #region debug-point pdf-extraction-start
      console.log(`[DEBUG-TEXT] Starting PDF extraction: ${filePath}`)
      // #endregion
      text = await extractPdfText(filePath) // 调用 pdfjs-dist 解析
      // #region debug-point pdf-extraction-result
      console.log(`[DEBUG-TEXT] PDF extraction result: length=${text.length}, preview="${text.slice(0, 200)}"`)
      // #endregion
      break
    case '.docx':
    case '.doc':
      text = await extractDocxText(filePath) // 调用 mammoth 解析
      break
    default:
      // 兜底：读取后过滤掉非可见 ASCII 与非中文字符
      text = fs.readFileSync(filePath, 'utf-8').replace(/[^\x20-\x7E\u4e00-\u9fff]/g, ' ')
  }

  const chunks = chunkText(text, docId) // 按段落分块

  return {
    docId,
    chunks,
    totalChars: text.length,
    fileName
  }
}

/**
 * 将长文本按段落分块
 * 策略：先按空行切段落，累积到 CHUNK_SIZE 时切出，超长段落按 CHUNK_SIZE 强制切割
 * @param text 原始文本
 * @param docId 文档 ID
 * @returns 文本块数组
 */
function chunkText(text: string, docId: string): Chunk[] {
  if (!text.trim()) return [] // 空文本直接返回空数组

  const chunks: Chunk[] = []
  let chunkIndex = 0

  // 按段落分割（连续两个换行视为段落分隔）
  const paragraphs = text.split(/\n\s*\n/)

  let currentChunk = ''
  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) continue // 跳过空段落

    // 累积超过 CHUNK_SIZE 时，先把已有内容切出
    if (currentChunk.length + trimmed.length > CHUNK_SIZE && currentChunk.length > 0) {
      chunks.push(createChunk(currentChunk, docId, chunkIndex++))
      currentChunk = trimmed
    } else {
      currentChunk = currentChunk ? currentChunk + '\n\n' + trimmed : trimmed
    }

    // 超长段落直接切割
    while (currentChunk.length >= CHUNK_SIZE) {
      chunks.push(createChunk(currentChunk.slice(0, CHUNK_SIZE), docId, chunkIndex++))
      currentChunk = currentChunk.slice(CHUNK_SIZE)
    }
  }

  // 收尾：把剩余内容作为最后一个块
  if (currentChunk.trim()) {
    chunks.push(createChunk(currentChunk, docId, chunkIndex))
  }

  if (chunks.length === 0 && text.trim()) {
    // 兜底：直接按 CHUNK_SIZE 切割
    const t = text.trim()
    for (let i = 0; i < t.length; i += CHUNK_SIZE) {
      chunks.push(createChunk(t.slice(i, i + CHUNK_SIZE), docId, chunkIndex++))
    }
  }

  return chunks
}

/**
 * 创建单个文本块对象
 * @param content 文本块内容
 * @param docId 文档 ID
 * @param index 块在文档中的序号
 * @returns Chunk 实例
 */
function createChunk(content: string, docId: string, index: number): Chunk {
  return {
    id: `${docId}-chunk-${index}`, // 拼接唯一 ID
    docId,
    content: content.slice(0, CHUNK_SIZE), // 截断到最大长度
    metadata: {}
  }
}

/**
 * 从 PDF 文件中提取文本
 * 使用 pdfjs-dist 逐页解析文本内容
 * 采用 createRequire 同步加载以规避 Nitro/esbuild 对 ESM 动态 import 的路径改写
 * @param filePath PDF 文件路径
 * @returns 拼接后的纯文本，失败返回空字符串
 */
async function extractPdfText(filePath: string): Promise<string> {
  try {
    // #region debug-point pdf-extraction-loader
    console.log(`[DEBUG-TEXT] PDF loader: createRequire for pdfjs-dist, filePath=${filePath}, exists=${fs.existsSync(filePath)}, fileSize=${fs.existsSync(filePath) ? fs.statSync(filePath).size : 'N/A'}`)
    // #endregion

    // 使用 createRequire 从当前模块位置解析依赖，避免 Nitro 构建后 import.meta.url 为 undefined 时路径错乱
    const _require = createRequire(import.meta.url || `file://${process.cwd()}/textExtractor.js`)

    // pdfjs-dist 新版为 ESM（.mjs），无法 require，必须用动态 import() 加载 file:// URL
    const pdfjsPath = _require.resolve('pdfjs-dist/legacy/build/pdf.mjs')
    const pdfjs = await import(pathToFileURL(pdfjsPath).href)

    // 显式配置 worker：使用同目录下的 worker 入口，避免 Nitro 打包后 worker 文件路径解析失败
    // 注意：workerSrc 必须是 file:// 协议的 URL，Windows 下裸路径（c:\...）无法被 ESM loader 加载
    try {
      const workerPath = _require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
      if (pdfjs.GlobalWorkerOptions) {
        pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href
      }
      console.log(`[DEBUG-TEXT] PDF worker configured: ${pdfjs.GlobalWorkerOptions.workerSrc}`)
    } catch (workerErr: any) {
      console.warn(`[DEBUG-TEXT] PDF worker resolve failed (ignoring): ${workerErr?.message}`)
    }

    const rawBuffer = fs.readFileSync(filePath)
    const data = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength)

    console.log(`[DEBUG-TEXT] PDF: calling getDocument, data byteLength=${data.byteLength}`)

    const doc = await pdfjs.getDocument({
      data,
      // 禁用使用系统字体渲染时可能导致的 worker 通信问题
      useSystemFonts: false,
      // 纯 Node 环境，关闭字体流优化，避免内部报错
      disableFontFace: true
    }).promise

    console.log(`[DEBUG-TEXT] PDF: doc loaded, numPages=${doc.numPages}`)

    const textParts: string[] = []
    // 逐页提取文本
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      // 将页内所有文本项拼接为一段
      const pageText = content.items
        .map((item: { str?: string }) => item.str || '')
        .join(' ')
      if (pageText.trim()) {
        textParts.push(pageText)
      }
      console.log(`[DEBUG-TEXT] PDF: page ${i} extracted, pageText length=${pageText.length}`)
    }

    const result = textParts.join('\n')
    console.log(`[DEBUG-TEXT] PDF extraction done: total length=${result.length}, pages with text=${textParts.length}`)
    return result
  } catch (e: any) {
    console.error(`[DEBUG-TEXT] PDF import error: ${e?.message || e}`, e?.stack?.split('\n').slice(0, 5).join('\n'))
    return '' // 解析失败返回空字符串，避免中断流程
  }
}

/**
 * 从 DOCX/DOC 文件中提取文本
 * 优先使用 mammoth 提取原始文本，失败时回退到二进制清洗
 * @param filePath 文档路径
 * @returns 提取的纯文本
 */
async function extractDocxText(filePath: string): Promise<string> {
  try {
    const { default: mammoth } = await import('mammoth') // 动态导入 mammoth
    const result = await mammoth.extractRawText({ path: filePath })
    return result.value // 返回提取的纯文本
  } catch (e: any) {
    console.error(`[DEBUG-TEXT] DOCX import error: ${e?.message || e}`)
    // 兜底：以二进制读取并过滤掉非可见 ASCII、非中文、非换行字符
    return fs.readFileSync(filePath, 'binary').replace(/[^\x20-\x7E\u4e00-\u9fff\n]/g, ' ')
  }
}

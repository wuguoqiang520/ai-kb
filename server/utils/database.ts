/**
 * SQLite 数据库层
 *
 * 使用 Node 22 内置的 node:sqlite（零依赖，无需安装 better-sqlite3）
 * 替代原有的 JSON 文件存储（.records.json / .rag-index.json）
 * 负责管理两类数据：
 * - files 表：上传文件的元数据记录
 * - rag_index 表：RAG 索引的文档元数据
 *
 * 在项目角色：作为结构化数据的持久化层，被 API 路由和 RAG 引擎调用
 */
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite'
import type { FileRecord } from './fileUtils'

/**
 * 安全加载 node:sqlite 模块
 * 使用 createRequire 同步加载，避免顶层 await 导致 esbuild 构建失败
 * Node 22 中 node:sqlite 仍为实验特性，需要 --experimental-sqlite 启动标志
 */
let DatabaseSync: typeof DatabaseSyncType
try {
  // 构建后 import.meta.url 可能为 undefined，加 fallback
  const _require = createRequire(import.meta.url || `file://${process.cwd()}/database.js`)
  DatabaseSync = _require('node:sqlite').DatabaseSync
} catch (_err: any) {
  if (_err?.code === 'ERR_UNKNOWN_BUILTIN_MODULE' || _err?.code === 'MODULE_NOT_FOUND') {
    throw new Error(
      'node:sqlite 模块未启用！请使用 --experimental-sqlite 标志启动 Node.js：\n' +
      '  node --experimental-sqlite server/index.mjs\n' +
      '这是因为 Node 22 中 node:sqlite 仍为实验特性，需要显式开启。'
    )
  }
  throw _err
}

/** 数据库实例 + 记录其创建时的目录（模块级单例） */
let dbInstance: DatabaseSync | null = null
let dbPath: string | null = null

/**
 * 返回绝对路径（项目全局统一入口，避免 Windows + Nitro 相对路径工作目录漂移问题）
 * 规则：
 *  - 传入路径已经是绝对 → 原样返回
 *  - 传入路径是相对的 → 基于当前工作目录 resolve 成绝对
 */
export function resolvePath(p: string, uploadDir?: string): string {
  if (path.isAbsolute(p)) return p
  // 优先基于 uploadDir 解析（相对路径很可能是相对于 uploads/ 的相对路径，如 "uploads\\xx.pdf"）
  if (uploadDir) {
    const basedOnUploadDir = path.resolve(uploadDir, '..', p)
    if (fs.existsSync(basedOnUploadDir)) return basedOnUploadDir
  }
  return path.resolve(p)
}

/**
 * 初始化/获取 SQLite 数据库单例
 * 数据库文件存放在 uploadDir 下的 knowledge.db
 * @param uploadDir 上传目录路径（推荐传入绝对路径，内部会再 resolve 一次）
 * @returns DatabaseSync 实例
 */
export function getDatabase(uploadDir: string): DatabaseSync {
  const absUploadDir = path.isAbsolute(uploadDir) ? uploadDir : path.resolve(uploadDir)
  const newDbPath = path.join(absUploadDir, 'knowledge.db')

  if (dbInstance && dbPath === newDbPath) return dbInstance
  if (dbInstance && dbPath !== newDbPath) {
    console.warn(`[Database] 目录从 ${dbPath} 变更为 ${newDbPath}，重建数据库连接`)
    dbInstance = null
  }

  // 确保目录存在
  if (!fs.existsSync(absUploadDir)) {
    fs.mkdirSync(absUploadDir, { recursive: true })
  }

  dbPath = newDbPath
  dbInstance = new DatabaseSync(newDbPath)

  // 开启 WAL 模式，提升并发读性能
  try { dbInstance.exec('PRAGMA journal_mode = WAL') } catch (_) { /* 部分环境不支持则忽略 */ }

  // 创建表结构
  dbInstance.exec(`
    CREATE TABLE IF NOT EXISTS files (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      originalName  TEXT NOT NULL,
      size          INTEGER NOT NULL DEFAULT 0,
      mimeType      TEXT NOT NULL,
      uploadedAt    TEXT NOT NULL,
      path          TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rag_index (
      docId     TEXT PRIMARY KEY,
      fileName  TEXT NOT NULL,
      indexedAt TEXT NOT NULL
    );

    -- 按上传时间查询频繁，添加索引
    CREATE INDEX IF NOT EXISTS idx_files_uploadedAt ON files(uploadedAt);
  `)

  return dbInstance
}

// ==================== 文件记录 CRUD ====================

/**
 * 插入一条文件记录
 */
export function insertFile(uploadDir: string, record: FileRecord): void {
  const db = getDatabase(uploadDir)
  db.prepare(`
    INSERT INTO files (id, name, originalName, size, mimeType, uploadedAt, path)
    VALUES ($id, $name, $originalName, $size, $mimeType, $uploadedAt, $path)
  `).run({
    $id: record.id,
    $name: record.name,
    $originalName: record.originalName,
    $size: record.size,
    $mimeType: record.mimeType,
    $uploadedAt: record.uploadedAt,
    $path: record.path
  })
}

/**
 * 把一条数据库 FileRecord 的 path 修正为绝对路径（双保险）
 * 历史数据里可能写入了相对路径 "uploads\\xxx.pdf"，必须统一解析成绝对路径
 * 供 fs.existsSync / fs.readFileSync 等调用
 */
function normalizeRecordPath<T extends { path: string }>(record: T, uploadDir: string): T {
  if (record && typeof record.path === 'string') {
    record = { ...record, path: resolvePath(record.path, uploadDir) }
  }
  return record
}

/**
 * 查询所有文件记录，按上传时间倒序
 * 返回的每条记录的 path 字段已归一化为绝对路径
 */
export function getAllFiles(uploadDir: string): FileRecord[] {
  const db = getDatabase(uploadDir)
  const rows = db.prepare(`
    SELECT * FROM files ORDER BY datetime(uploadedAt) DESC
  `).all() as unknown as FileRecord[]
  return rows.map(r => normalizeRecordPath(r, uploadDir))
}

/**
 * 根据 ID 查询单个文件记录
 * 返回的记录的 path 字段已归一化为绝对路径
 */
export function getFileById(uploadDir: string, id: string): FileRecord | null {
  const db = getDatabase(uploadDir)
  const row = db.prepare(`SELECT * FROM files WHERE id = ?`).get(id)
  if (!row) return null
  return normalizeRecordPath(row as FileRecord, uploadDir)
}

/**
 * 根据 ID 删除文件记录
 */
export function deleteFileRecord(uploadDir: string, id: string): boolean {
  const db = getDatabase(uploadDir)
  const result = db.prepare(`DELETE FROM files WHERE id = ?`).run(id)
  // @ts-expect-error node:sqlite 返回的 info 类型
  return (result?.changes ?? 0) > 0
}

// ==================== RAG 索引元数据 CRUD ====================

/** RAG 索引记录类型 */
export interface RAGIndexRecord {
  docId: string
  fileName: string
  indexedAt: string
}

/**
 * 插入或更新 RAG 索引记录（存在则替换）
 */
export function upsertRAGIndex(uploadDir: string, record: RAGIndexRecord): void {
  const db = getDatabase(uploadDir)
  db.prepare(`
    INSERT OR REPLACE INTO rag_index (docId, fileName, indexedAt)
    VALUES ($docId, $fileName, $indexedAt)
  `).run({
    $docId: record.docId,
    $fileName: record.fileName,
    $indexedAt: record.indexedAt
  })
}

/**
 * 查询所有 RAG 索引记录
 */
export function getAllRAGIndex(uploadDir: string): RAGIndexRecord[] {
  const db = getDatabase(uploadDir)
  return db.prepare(
    `SELECT * FROM rag_index ORDER BY datetime(indexedAt) DESC`
  ).all() as unknown as RAGIndexRecord[]
}

/**
 * 根据 docId 查询单个 RAG 索引记录
 */
export function getRAGIndexById(uploadDir: string, docId: string): RAGIndexRecord | null {
  const db = getDatabase(uploadDir)
  const row = db.prepare(`SELECT * FROM rag_index WHERE docId = ?`).get(docId)
  return (row as RAGIndexRecord) || null
}

/**
 * 根据 docId 删除 RAG 索引记录
 */
export function deleteRAGIndex(uploadDir: string, docId: string): boolean {
  const db = getDatabase(uploadDir)
  const result = db.prepare(`DELETE FROM rag_index WHERE docId = ?`).run(docId)
  // @ts-expect-error node:sqlite 返回的 info 类型
  return (result?.changes ?? 0) > 0
}

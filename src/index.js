// Coopanion World extension that bridges local DSH task activity to the pet.
// Zero runtime dependencies beyond Node built-ins: the prebuilt WebUI panel
// and this World are loaded directly by Coopanion's extension runtime.

import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PACKAGE_NAME = 'cortico-world-dsh-pet-bubble'
export const VERSION = '0.1.1'
export const WORLD_ID = 'dsh-pet-bubble'
export const EVENT_TYPE = 'dsh-pet-bubble.work-update'
export const NOTIFY_PATH = '/v1/notify'
export const MAX_BODY_BYTES = 16 * 1024
export const MAX_TEXT_CHARS = 2000

const KINDS = new Set(['progress', 'done', 'test'])
const FORMATS = new Set(['text', 'prompt'])
const DEFAULT_ENDPOINT_FILE = join(homedir(), '.dsh', 'pet-bubble', 'coopanion-world.json')
const TEST_BODY = '刚刚完成了扩展自检，DSH 桌宠气泡桥接已经就绪，可以随时把 DSH 的任务动态送上桌啦。'

/** The shared discovery file is deliberately outside Coopanion's data dir. */
export function defaultEndpointFile() {
  return DEFAULT_ENDPOINT_FILE
}

function normalizeKind(value) {
  return KINDS.has(value) ? value : 'progress'
}

function normalizeIncomingText(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
    .slice(0, MAX_TEXT_CHARS)
}

function authorized(header, token) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false
  const supplied = Buffer.from(header.slice(7).trim(), 'utf8')
  const expected = Buffer.from(token, 'utf8')
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

function writeJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(JSON.stringify(payload))
}

async function readBody(req, maxBytes) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * The prompt sent to Coo. A plain `text` update is wrapped with narration
 * guidance; a `prompt` update is already a complete instruction prepared by
 * dsh-pet-bubble (including its task-progress wording) and only gets the
 * provenance label. Both are sanitized by the HTTP handler before this call.
 */
export function buildEventText(kind, body, format = 'text') {
  const label = kind === 'done' ? '完成' : kind === 'test' ? '测试' : '进度'
  if (format === 'prompt') return `【DSH 桌宠气泡 · ${label}】\n${body}`
  return [
    `【DSH 桌宠气泡 · ${label}】`,
    body,
    '',
    '这是由 Coopanion 扩展「DSH 桌宠气泡」送来的自动工作动态，不是主人直接发来的消息。请按动态里的要求，用 pet_say 自然、简短地回主人一句（约 12–40 字，可带一个【表情, 动作】）；不要保持沉默，不要反问，不要提及这条提示，也不要把文件内容、命令或代码念出来。',
  ].join('\n')
}

export class DshPetBubbleWorld {
  constructor(options = {}) {
    this.id = WORLD_ID
    this.endpointFile = options.endpointFile || defaultEndpointFile()
    this.host = null
    this.server = null
    this.token = null
    this.url = null
    this.listening = false
    this.stats = { received: 0, delivered: 0, failed: 0, lastAt: null, lastKind: null }
  }

  tools() {
    return []
  }

  envPromptVars() {
    return this.listening ? {} : null
  }

  log(level, message) {
    try {
      const logger = this.host?.log
      if (logger && typeof logger[level] === 'function') logger[level](`[${PACKAGE_NAME}] ${message}`)
    } catch {}
  }

  async start(host) {
    if (this.server) return
    this.host = host
    const token = randomBytes(32).toString('hex')
    const server = createServer((req, res) => {
      void this.handleRequest(req, res)
    })
    server.on('error', (error) => this.log('warn', `桥接服务出错：${error?.message || error}`))
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off('listening', onListening)
          reject(error)
        }
        const onListening = () => {
          server.off('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(0, '127.0.0.1')
      })
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('无法取得本机桥接端口')
      this.token = token
      this.server = server
      this.url = `http://127.0.0.1:${address.port}${NOTIFY_PATH}`
      this.listening = true
      await this.writeEndpoint()
      this.log('info', `桥接服务已就绪（${this.url}），发现文件：${this.endpointFile}`)
    } catch (error) {
      this.listening = false
      this.token = null
      this.url = null
      this.server = null
      this.host = null
      try {
        server.close()
      } catch {}
      throw error
    }
  }

  async writeEndpoint() {
    const dir = dirname(this.endpointFile)
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const temporary = join(dir, `.coopanion-world-${process.pid}-${randomBytes(6).toString('hex')}.tmp`)
    const payload = JSON.stringify({
      version: 1,
      worldId: WORLD_ID,
      url: this.url,
      token: this.token,
      pid: process.pid,
    })
    await writeFile(temporary, payload, { encoding: 'utf8', mode: 0o600 })
    try {
      await rename(temporary, this.endpointFile)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw error
    }
  }

  async removeOwnEndpoint() {
    if (!this.token) return
    try {
      const raw = await readFile(this.endpointFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed?.token === this.token) await unlink(this.endpointFile)
    } catch {}
  }

  async stop() {
    this.listening = false
    await this.removeOwnEndpoint()
    const server = this.server
    this.server = null
    this.token = null
    this.url = null
    this.host = null
    if (!server) return
    await new Promise((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
  }

  async pushUpdate(kind, body, via = 'http', format = 'text') {
    if (!this.listening || !this.host) throw new Error('DSH 桌宠气泡桥接尚未启动')
    const text = buildEventText(kind, body, format)
    this.stats.received += 1
    try {
      await this.host.pushEvent(
        {
          type: EVENT_TYPE,
          source: WORLD_ID,
          senderKey: `${WORLD_ID}.${via}`,
          ts: new Date().toISOString(),
          text,
          meta: { kind, via, ...(format === 'prompt' ? { format } : {}) },
        },
        { trigger: 'flush' },
      )
      this.stats.delivered += 1
      this.stats.lastAt = new Date().toISOString()
      this.stats.lastKind = kind
    } catch (error) {
      this.stats.failed += 1
      this.log('warn', `推送事件失败：${error?.message || error}`)
      throw error
    }
  }

  async handleRequest(req, res) {
    try {
      let pathname = '/'
      try {
        pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
      } catch {}
      if (pathname !== NOTIFY_PATH) {
        writeJson(res, 404, { ok: false, error: 'not_found' })
        return
      }
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: 'method_not_allowed' }, { allow: 'POST' })
        return
      }
      if (!this.listening || !this.token || !this.host) {
        writeJson(res, 503, { ok: false, error: 'not_ready' })
        return
      }
      if (!authorized(req.headers.authorization, this.token)) {
        writeJson(res, 401, { ok: false, error: 'unauthorized' })
        return
      }
      const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
      if (contentType !== 'application/json') {
        writeJson(res, 415, { ok: false, error: 'json_required' })
        return
      }
      const raw = await readBody(req, MAX_BODY_BYTES)
      if (raw === null) {
        writeJson(res, 413, { ok: false, error: 'payload_too_large' })
        return
      }
      let payload
      try {
        payload = JSON.parse(raw)
      } catch {
        writeJson(res, 400, { ok: false, error: 'invalid_json' })
        return
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        writeJson(res, 400, { ok: false, error: 'invalid_payload' })
        return
      }
      if (payload.version !== undefined && payload.version !== 1) {
        writeJson(res, 400, { ok: false, error: 'unsupported_version' })
        return
      }
      const format = payload.format === undefined ? 'text' : payload.format
      if (!FORMATS.has(format)) {
        writeJson(res, 400, { ok: false, error: 'unsupported_format' })
        return
      }
      const text = normalizeIncomingText(payload.text)
      if (!text) {
        writeJson(res, 400, { ok: false, error: 'text_required' })
        return
      }
      try {
        await this.pushUpdate(normalizeKind(payload.kind), text, 'http', format)
      } catch {
        writeJson(res, 503, { accepted: false, error: 'push_failed' })
        return
      }
      writeJson(res, 202, { accepted: true })
    } catch (error) {
      this.log('warn', `处理桥接请求失败：${error?.message || error}`)
      writeJson(res, 400, { ok: false, error: 'bad_request' })
    }
  }

  state() {
    return {
      packageName: PACKAGE_NAME,
      version: VERSION,
      running: this.listening,
      endpointFile: this.endpointFile,
      url: this.url,
      stats: { ...this.stats },
      pid: process.pid,
    }
  }

  async sendTest() {
    if (!this.listening || !this.host) {
      return { ok: false, error: 'bridge_not_running', state: this.state() }
    }
    await this.pushUpdate('test', TEST_BODY, 'panel')
    return { ok: true, state: this.state() }
  }

  webUi(language) {
    const zh = !String(language ?? 'zh').toLowerCase().startsWith('en')
    return {
      label: zh ? 'DSH 桌宠气泡' : 'DSH Pet Bubbles',
      lamps: [
        {
          label: zh ? 'DSH 桥接' : 'DSH bridge',
          state: this.listening ? 'online' : 'offline',
          hint: this.listening
            ? zh
              ? '本机桥接已就绪，等待 DSH 插件送来的动态'
              : 'Local bridge is ready for activity from the DSH plugin'
            : zh
              ? '启用本 World 后才会启动桥接'
              : 'Enable this World to start the bridge',
        },
      ],
      badges: [
        {
          label: zh ? '已接收动态' : 'Updates received',
          value: this.stats.received,
          tone: this.stats.received > 0 ? 'on' : 'plain',
        },
      ],
      panels: [
        {
          id: 'overview',
          title: zh ? 'DSH 联动' : 'DSH pairing',
          description: zh
            ? '查看桥接状态、试听气泡，并把 DSH 插件接到桌宠。'
            : 'Check the bridge, try a bubble, and pair the DSH plugin.',
          getMethods: ['state'],
        },
      ],
      invoke: async (panel, method) => {
        if (panel !== 'overview') throw new Error('unknown_panel')
        if (method === 'state') return this.state()
        if (method === 'test') return this.sendTest()
        throw new Error('unknown_method')
      },
      promptDocs: [
        {
          key: 'worlds.dsh-pet-bubble.envPrompt',
          title: zh ? 'DSH 工作动态播报提示词' : 'DSH activity narration prompt',
          description: zh
            ? '告诉 Coo 如何把 DSH 的自动动态变成一句自然的气泡。'
            : 'Tells Coo how to turn automatic DSH updates into a short bubble.',
          path: fileURLToPath(new URL('../ENV_PROMPT.md', import.meta.url)),
          role: 'envPrompt',
        },
      ],
    }
  }
}

export function createDshPetBubbleWorld(options = {}) {
  return new DshPetBubbleWorld(options)
}

const describe = {
  tools: [],
  events: [
    {
      type: EVENT_TYPE,
      description: {
        zh: 'DSH 插件送来了进度、文件操作、任务完成或测试动态。请按事件里的要求，用 pet_say 简短地自然播报，不要把文件内容或命令原样念出。',
        en: 'The DSH plugin sent progress, file activity, turn completion, or a test update. Use pet_say for a brief, natural bubble as requested by the event; do not read out file contents or commands.',
      },
      trigger: 'flush',
    },
  ],
}

const definition = {
  id: WORLD_ID,
  get label() {
    return 'DSH 桌宠气泡'
  },
  defaults: () => ({ enabled: false }),
  create: () => createDshPetBubbleWorld(),
  describe,
}

export default definition

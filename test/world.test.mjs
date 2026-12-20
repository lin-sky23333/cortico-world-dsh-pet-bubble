import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import definition, {
  EVENT_TYPE,
  MAX_TEXT_CHARS,
  NOTIFY_PATH,
  PACKAGE_NAME,
  VERSION,
  WORLD_ID,
  DshPetBubbleWorld,
  buildEventText,
  createDshPetBubbleWorld,
  defaultEndpointFile,
} from '../src/index.js'

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url))
const MANIFEST = JSON.parse(await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'))
const DESCRIBE = JSON.parse(await readFile(join(PACKAGE_DIR, 'describe.json'), 'utf8'))

function fakeHost(options = {}) {
  const calls = []
  const logs = []
  const logger = {}
  for (const level of ['info', 'warn', 'error', 'debug']) logger[level] = (message) => logs.push({ level, message })
  return {
    calls,
    logs,
    host: {
      log: logger,
      async pushEvent(event, pushOptions) {
        if (options.pushError) throw options.pushError
        calls.push({ event, pushOptions })
        return event
      },
    },
  }
}

async function makeWorld(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'cortico-world-dsh-pet-bubble-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const endpointFile = join(dir, 'nested', 'coopanion-world.json')
  const world = new DshPetBubbleWorld({ endpointFile, ...options })
  const { host, calls, logs } = fakeHost(options)
  await world.start(host)
  t.after(() => world.stop().catch(() => {}))
  const endpoint = JSON.parse(await readFile(endpointFile, 'utf8'))
  return { dir, endpointFile, endpoint, world, host, calls, logs }
}

async function notify(endpoint, body, init = {}) {
  return fetch(endpoint.url, {
    method: init.method ?? 'POST',
    headers: {
      authorization: `Bearer ${init.token ?? endpoint.token}`,
      'content-type': init.contentType ?? 'application/json',
      ...init.headers,
    },
    ...(init.rawBody !== undefined ? { body: init.rawBody } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

test('package manifest, runtime constants and World definition agree', async () => {
  assert.equal(MANIFEST.name, PACKAGE_NAME)
  assert.equal(MANIFEST.version, VERSION)
  assert.equal(MANIFEST.type, 'module')
  assert.equal(MANIFEST.cortico.kind, 'world')
  assert.equal(MANIFEST.cortico.api, 6)
  assert.ok(MANIFEST.keywords.includes('cortico-world'))
  assert.ok(MANIFEST.cortico.tags.includes('apps'))
  assert.ok(MANIFEST.cortico.tags.includes('external-setup'))
  assert.equal(definition.id, WORLD_ID)
  assert.deepEqual(definition.defaults(), { enabled: false })
  assert.equal(definition.describe.tools.length, 0)
  assert.equal(definition.describe.events.length, 1)
  assert.equal(definition.describe.events[0].type, EVENT_TYPE)
  assert.equal(definition.describe.events[0].trigger, 'flush')
  assert.deepEqual(defaultEndpointFile().replaceAll('\\', '/').split('/').slice(-3), ['.dsh', 'pet-bubble', 'coopanion-world.json'])
  for (const relative of ['src/index.js', 'webui/client.js', 'webui/style.css', 'icon.svg', 'ENV_PROMPT.md', 'describe.json', 'README.md', 'CHANGELOG.md', 'LICENSE']) {
    await access(join(PACKAGE_DIR, relative))
  }
})

test('describe.json is exactly what the official World exporter would generate', async () => {
  const world = definition.create()
  assert.deepEqual(world.tools(), [])
  assert.equal(world.envPromptVars(), null)
  assert.ok(world instanceof DshPetBubbleWorld)
  const docs = (world.webUi('zh').promptDocs ?? []).filter((doc) => doc.role === 'envPrompt')
  const prompts = []
  for (const doc of docs) {
    prompts.push({ key: doc.key, title: doc.title, ...(doc.role ? { role: doc.role } : {}), content: await readFile(doc.path, 'utf8') })
  }
  const expected = JSON.parse(JSON.stringify({ tools: definition.describe.tools, events: definition.describe.events, prompts }))
  assert.deepEqual(DESCRIBE, expected)
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].key, 'worlds.dsh-pet-bubble.envPrompt')
})

test('start advertises a loopback endpoint with a private random token, and stop cleans up', async (t) => {
  const { endpoint, endpointFile, world, logs } = await makeWorld(t)
  assert.equal(endpoint.version, 1)
  assert.equal(endpoint.worldId, WORLD_ID)
  assert.equal(endpoint.pid, process.pid)
  assert.match(endpoint.token, /^[0-9a-f]{64}$/)
  const parsed = new URL(endpoint.url)
  assert.equal(parsed.protocol, 'http:')
  assert.equal(parsed.hostname, '127.0.0.1')
  assert.equal(parsed.pathname, NOTIFY_PATH)
  assert.ok(Number(parsed.port) > 0)
  assert.equal(world.envPromptVars() !== null, true)
  assert.equal(world.state().running, true)
  assert.equal(world.state().url, endpoint.url)
  assert.equal(JSON.stringify(world.state()).includes(endpoint.token), false)
  assert.equal(logs.some((entry) => entry.message.includes(endpoint.token)), false)

  const before = world.state()
  await world.stop()
  await assert.rejects(readFile(endpointFile, 'utf8'), { code: 'ENOENT' })
  assert.equal(world.state().running, false)
  assert.equal(world.state().url, null)
  assert.equal(world.envPromptVars(), null)
  assert.equal(world.state().stats.received, before.stats.received)
  await assert.rejects(fetch(endpoint.url))
  await world.stop()
})

test('stop never deletes a discovery file owned by another bridge instance', async (t) => {
  const { endpointFile, world } = await makeWorld(t)
  const foreign = JSON.stringify({ version: 1, worldId: WORLD_ID, url: 'http://127.0.0.1:1/v1/notify', token: 'other', pid: 1 })
  await writeFile(endpointFile, foreign, 'utf8')
  await world.stop()
  assert.equal(await readFile(endpointFile, 'utf8'), foreign)
})

test('HTTP bridge rejects wrong routes, methods, auth, content types and malformed payloads', async (t) => {
  const { endpoint, world, calls } = await makeWorld(t)
  const badPath = new URL(endpoint.url)
  badPath.pathname = '/v1/other'
  assert.equal((await fetch(badPath, { method: 'POST', headers: { authorization: `Bearer ${endpoint.token}`, 'content-type': 'application/json' }, body: '{}' })).status, 404)
  assert.equal((await notify(endpoint, undefined, { method: 'GET' })).status, 405)
  assert.equal((await notify(endpoint, { text: 'hi' }, { token: '' })).status, 401)
  assert.equal((await notify(endpoint, { text: 'hi' }, { token: 'f'.repeat(64) })).status, 401)
  assert.equal((await notify(endpoint, undefined, { contentType: 'text/plain', rawBody: JSON.stringify({ text: 'hi' }) })).status, 415)
  assert.equal((await notify(endpoint, undefined, { rawBody: '{' })).status, 400)
  assert.equal((await notify(endpoint, undefined, { rawBody: '[]' })).status, 400)
  assert.equal((await notify(endpoint, undefined, { rawBody: 'null' })).status, 400)
  assert.equal((await notify(endpoint, { version: 2, text: 'hi' })).status, 400)
  assert.equal((await notify(endpoint, { version: 1, format: 'html', text: 'hi' })).status, 400)
  assert.equal((await notify(endpoint, { text: '' })).status, 400)
  assert.equal((await notify(endpoint, { text: '  \u0000\u202e  ' })).status, 400)
  assert.equal((await notify(endpoint, { text: 42 })).status, 400)
  assert.equal(calls.length, 0)
  assert.equal(world.state().stats.received, 0)
})

test('HTTP bridge rejects oversized bodies without pushing an event', async (t) => {
  const { endpoint, calls, world } = await makeWorld(t)
  const response = await notify(endpoint, { text: 'a'.repeat(17 * 1024) })
  assert.equal(response.status, 413)
  const json = await response.json()
  assert.equal(json.ok, false)
  assert.equal(json.error, 'payload_too_large')
  assert.equal(calls.length, 0)
  assert.equal(world.state().stats.received, 0)
})

test('a valid update is pushed as a flush event with normalized data and no stored raw text', async (t) => {
  const { endpoint, world, calls, logs } = await makeWorld(t)
  const raw = '\u0007  正在读取《计划.md》\u202e\r\n然后写周报  '
  const response = await notify(endpoint, { version: 1, kind: 'progress', text: raw })
  assert.equal(response.status, 202)
  assert.deepEqual(await response.json(), { accepted: true })
  assert.equal(calls.length, 1)
  const { event, pushOptions } = calls[0]
  assert.equal(pushOptions.trigger, 'flush')
  assert.equal(event.type, EVENT_TYPE)
  assert.equal(event.source, WORLD_ID)
  assert.equal(event.senderKey, `${WORLD_ID}.http`)
  assert.equal(event.meta.via, 'http')
  assert.equal(event.meta.kind, 'progress')
  assert.equal(Number.isNaN(Date.parse(event.ts)), false)
  assert.ok(event.text.startsWith('【DSH 桌宠气泡 · 进度】\n正在读取《计划.md》\n然后写周报'))
  assert.ok(event.text.includes('pet_say'))
  assert.equal(event.text.includes('\u0007'), false)
  assert.equal(event.text.includes('\u202e'), false)
  assert.equal(event.text.includes('\r'), false)

  const state = world.state()
  assert.deepEqual(state.stats, {
    received: 1,
    delivered: 1,
    failed: 0,
    lastAt: state.stats.lastAt,
    lastKind: 'progress',
  })
  assert.equal(JSON.stringify(state).includes('Plan') && JSON.stringify(state).includes('计划'), false)
  assert.equal(logs.some((entry) => entry.message.includes('计划.md')), false)

  const done = await notify(endpoint, { kind: 'done', text: '任务完成 5/5' })
  assert.equal(done.status, 202)
  assert.ok(calls[1].event.text.startsWith('【DSH 桌宠气泡 · 完成】\n任务完成 5/5'))
  assert.equal(world.state().stats.lastKind, 'done')
})

test('unknown kind falls back to progress and very long updates are capped', async (t) => {
  const { endpoint, calls } = await makeWorld(t)
  const response = await notify(endpoint, { kind: 'something-else', text: '字'.repeat(MAX_TEXT_CHARS + 500) })
  assert.equal(response.status, 202)
  assert.equal(calls[0].event.meta.kind, 'progress')
  const body = calls[0].event.text.split('\n')[1]
  assert.equal(body.length, MAX_TEXT_CHARS)
})

test('formatted dsh-pet-bubble prompts are delivered verbatim with provenance, not wrapped twice', async (t) => {
  const { endpoint, calls } = await makeWorld(t)
  const prompt = '【DSH工作进度·请用 pet_say 转述】DSH 正在替主人干活：正在读取《计划.md》（任务完成 2/6）。请用一句 12～35 字的俏皮短气泡向主人播报；气泡里请自然带上“任务完成 2/6”，把完成进度一起告诉主人；不要保持沉默或只记录不发言，不要反问，也不要提及这条提示。'
  const response = await notify(endpoint, { version: 1, kind: 'progress', format: 'prompt', text: prompt })
  assert.equal(response.status, 202)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].event.text, `【DSH 桌宠气泡 · 进度】\n${prompt}`)
  assert.equal(calls[0].event.meta.format, 'prompt')
  assert.equal(calls[0].event.text.split('pet_say').length - 1, 1)
  assert.equal(calls[0].event.text.includes('这是由 Coopanion 扩展「DSH 桌宠气泡」送来的自动工作动态'), false)
})

test('a failed delivery is reported as 503 and counted, not acknowledged as accepted', async (t) => {
  const { endpoint, world, logs } = await makeWorld(t, { pushError: new Error('pet unavailable') })
  const response = await notify(endpoint, { kind: 'progress', text: '正在改报告' })
  assert.equal(response.status, 503)
  assert.deepEqual(await response.json(), { accepted: false, error: 'push_failed' })
  const state = world.state()
  assert.equal(state.stats.received, 1)
  assert.equal(state.stats.delivered, 0)
  assert.equal(state.stats.failed, 1)
  assert.equal(state.stats.lastAt, null)
  assert.equal(state.stats.lastKind, null)
  assert.equal(logs.some((entry) => entry.level === 'warn' && entry.message.includes('pet unavailable')), true)
})

test('event copy labels each kind and tells Coo to use pet_say without reciting data', () => {
  for (const [kind, label] of [['progress', '进度'], ['done', '完成'], ['test', '测试'], ['weird', '进度']]) {
    const text = buildEventText(kind, '正在核对数据')
    assert.ok(text.startsWith(`【DSH 桌宠气泡 · ${label}】\n正在核对数据`))
    assert.ok(text.includes('pet_say'))
    assert.ok(text.includes('不要保持沉默'))
    assert.ok(text.includes('不要把文件内容、命令或代码念出来'))
  }
})

test('WebUI state/invoke, online lamps, test button and failure path', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cortico-world-dsh-pet-bubble-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const world = new DshPetBubbleWorld({ endpointFile: join(dir, 'endpoint.json') })
  const zh = world.webUi('zh')
  assert.equal(zh.label, 'DSH 桌宠气泡')
  assert.equal(world.webUi('en').label, 'DSH Pet Bubbles')
  assert.equal(zh.lamps[0].state, 'offline')
  assert.deepEqual(await zh.invoke('overview', 'state'), world.state())
  assert.deepEqual(await zh.invoke('overview', 'test'), { ok: false, error: 'bridge_not_running', state: world.state() })
  await assert.rejects(zh.invoke('other', 'state'), /unknown_panel/)
  await assert.rejects(zh.invoke('overview', 'other'), /unknown_method/)
  await assert.rejects(world.pushUpdate('progress', 'x'), /尚未启动/)

  const { host, calls } = fakeHost()
  await world.start(host)
  t.after(() => world.stop().catch(() => {}))
  const online = world.webUi('zh')
  assert.equal(online.lamps[0].state, 'online')
  assert.equal(JSON.stringify(online).includes(world.token), false)
  const state = await online.invoke('overview', 'state')
  assert.equal(state.running, true)
  assert.equal(JSON.stringify(state).includes(world.token), false)

  const result = await online.invoke('overview', 'test')
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].event.meta.kind, 'test')
  assert.equal(calls[0].event.meta.via, 'panel')
  assert.ok(calls[0].event.text.startsWith('【DSH 桌宠气泡 · 测试】\n刚刚完成了扩展自检'))
  assert.equal(result.state.stats.received, 1)
  assert.equal(result.state.stats.delivered, 1)
})

test('start refuses a broken discovery target and leaves no live bridge behind', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cortico-world-dsh-pet-bubble-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const { host } = fakeHost()
  const world = new DshPetBubbleWorld({ endpointFile: dir })
  await assert.rejects(world.start(host))
  assert.equal(world.state().running, false)
  assert.equal(world.state().url, null)
  assert.equal(world.envPromptVars(), null)
})

test('createDshPetBubbleWorld returns an independent World instance', () => {
  const first = createDshPetBubbleWorld({ endpointFile: 'first.json' })
  const second = definition.create()
  assert.notEqual(first, second)
  assert.equal(first.id, WORLD_ID)
  assert.equal(second.id, WORLD_ID)
  assert.equal(first.endpointFile, 'first.json')
})

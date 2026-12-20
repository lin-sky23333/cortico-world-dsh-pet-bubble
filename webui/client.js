/**
 * Prebuilt ESM WebUI for the DSH Pet Bubbles World.
 * No imports or build step: Coopanion serves this file directly.
 */

function node(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function textFor(language) {
  const zh = !String(language ?? 'zh').toLowerCase().startsWith('en')
  return zh
    ? {
        title: 'DSH 桌宠气泡',
        subtitle: 'DSH 在干活，桌宠用自己的语气冒个泡。',
        running: '桥接运行中',
        stopped: '桥接未启动',
        waiting: '等待 DSH 动态',
        connected: (count) => `已接收 ${count} 条动态`,
        howTitle: '三步接上 DSH',
        step1: '安装并启用本扩展',
        step2: '在 DSH 安装 dsh-pet-bubble 0.3.0 或更新版本',
        step3: '照常让 DSH 干活，剩下的交给它',
        howHint:
          '插件会自动读取下面的发现文件，不用手动填地址或令牌。扩展未启用或 Coopanion 没开时，DSH 插件会自动回退到控制台播报。',
        tryTitle: '先听个响',
        tryHint: '不用启动 DSH，也能让桌宠先试播一句。每次试播会触发一轮桌宠模型调用。',
        tryButton: '试播一句',
        trying: '正在交给桌宠…',
        trySent: '测试动态已交给 Coo，看看桌宠有没有冒泡吧～',
        tryStopped: '桥接没有运行，先确认本扩展已启用，再重启 Coopanion。',
        fail: '操作失败：',
        detailsTitle: '桥接状态',
        endpoint: '本机接收地址',
        file: '自动发现文件',
        last: '最近一次动态',
        never: '还没有收到动态',
        received: '已接收',
        delivered: '已送达 Coo',
        failed: '推送失败',
        privacy: '仅在本机回环地址监听，随机令牌认证；面板和日志不会显示令牌。',
        version: '扩展版本',
        copy: '复制路径',
        copied: '发现文件路径已复制。',
        copyFail: '复制失败，请手动选择路径复制。',
        kinds: { progress: '任务进度', done: '任务完成', test: '试播测试' },
        loading: '正在读取桥接状态…',
        unavailable: '读不到扩展状态，请稍后重试。',
      }
    : {
        title: 'DSH Pet Bubbles',
        subtitle: 'DSH does the work; your pet narrates it in its own voice.',
        running: 'Bridge is running',
        stopped: 'Bridge is not running',
        waiting: 'Waiting for DSH',
        connected: (count) => `${count} update${count === 1 ? '' : 's'} received`,
        howTitle: 'Pair DSH in three steps',
        step1: 'Install and enable this extension',
        step2: 'Install dsh-pet-bubble 0.3.0 or newer in DSH',
        step3: 'Use DSH normally — the updates find their own way here',
        howHint:
          'The plugin discovers the file below automatically; no URL or token needs typing. If this extension is disabled or Coopanion is closed, the DSH plugin falls back to console narration.',
        tryTitle: 'Hear a sample',
        tryHint: 'Try a bubble without running DSH. Each test triggers one pet model turn.',
        tryButton: 'Send a test bubble',
        trying: 'Handing it to the pet…',
        trySent: 'Test update handed to Coo — watch for a bubble!',
        tryStopped: 'The bridge is not running. Enable this extension, then restart Coopanion.',
        fail: 'Request failed: ',
        detailsTitle: 'Bridge status',
        endpoint: 'Local receive URL',
        file: 'Discovery file',
        last: 'Latest update',
        never: 'Nothing received yet',
        received: 'Received',
        delivered: 'Delivered to Coo',
        failed: 'Push failures',
        privacy: 'Listens on loopback only and authenticates with a random token. The token never appears in this panel or logs.',
        version: 'Extension version',
        copy: 'Copy path',
        copied: 'Discovery file path copied.',
        copyFail: 'Copy failed. Select and copy the path manually.',
        kinds: { progress: 'Task progress', done: 'Turn finished', test: 'Test bubble' },
        loading: 'Reading bridge status…',
        unavailable: 'Could not read the extension state. Try again shortly.',
      }
}

function append(parent, ...children) {
  for (const child of children) if (child) parent.append(child)
  return parent
}

/** @param {import('cortico/web/shared/client-panel.ts').WebUiPanelContext} ctx */
function mount(ctx) {
  const t = textFor(ctx.language)
  const root = ctx.root
  root.textContent = ''
  let disposed = false
  let busy = false
  let state = null
  let timer = null
  let noticeTimer = null

  const page = node('section', 'dpbw')

  // Hero
  const hero = node('header', 'dpbw-hero')
  const logo = node('div', 'dpbw-logo')
  logo.setAttribute('aria-hidden', 'true')
  const logoSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  logoSvg.setAttribute('viewBox', '0 0 48 48')
  logoSvg.innerHTML =
    '<path d="M10 8h28a6 6 0 0 1 6 6v13a6 6 0 0 1-6 6H27L17 42v-9h-7a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z" fill="currentColor"/><circle cx="16" cy="21" r="2.6" fill="#168d99"/><circle cx="24" cy="21" r="2.6" fill="#168d99"/><circle cx="32" cy="21" r="2.6" fill="#168d99"/>'
  logo.append(logoSvg)
  const heroText = node('div', 'dpbw-heroText')
  append(heroText, node('h2', 'dpbw-title', t.title), node('p', 'dpbw-subtitle', t.subtitle))
  append(hero, logo, heroText)
  page.append(hero)

  // Status pills
  const pills = node('div', 'dpbw-pills')
  const bridgePill = node('span', 'dpbw-pill dpbw-pill--off', t.stopped)
  const pluginPill = node('span', 'dpbw-pill dpbw-pill--plain', t.waiting)
  append(pills, bridgePill, pluginPill)
  page.append(pills)

  // How to pair
  const how = node('section', 'dpbw-card dpbw-how')
  how.append(node('h3', 'dpbw-cardTitle', t.howTitle))
  const steps = node('ol', 'dpbw-steps')
  for (const step of [t.step1, t.step2, t.step3]) steps.append(node('li', '', step))
  how.append(steps)
  how.append(node('p', 'dpbw-hint', t.howHint))
  page.append(how)

  // Try it
  const tryCard = node('section', 'dpbw-card dpbw-try')
  const tryCopy = node('div', 'dpbw-tryCopy')
  append(tryCopy, node('h3', 'dpbw-cardTitle', t.tryTitle), node('p', 'dpbw-hint', t.tryHint))
  const testButton = node('button', 'dpbw-button', t.tryButton)
  testButton.type = 'button'
  testButton.disabled = true
  testButton.addEventListener('click', () => void sendTest())
  append(tryCard, tryCopy, testButton)
  page.append(tryCard)

  // Details
  const details = node('section', 'dpbw-card dpbw-details')
  details.append(node('h3', 'dpbw-cardTitle', t.detailsTitle))
  const rows = node('dl', 'dpbw-rows')
  const makeRow = (label, valueNode, action) => {
    const row = node('div', 'dpbw-row')
    row.append(node('dt', '', label))
    const dd = node('dd', '')
    dd.append(valueNode)
    if (action) dd.append(action)
    row.append(dd)
    rows.append(row)
    return valueNode
  }

  const endpointValue = node('code', 'dpbw-code', '—')
  makeRow(t.endpoint, endpointValue)
  const fileValue = node('code', 'dpbw-code dpbw-path', '—')
  const copyButton = node('button', 'dpbw-copy', t.copy)
  copyButton.type = 'button'
  copyButton.disabled = true
  copyButton.addEventListener('click', () => void copyPath())
  makeRow(t.file, fileValue, copyButton)
  const lastValue = node('span', '', t.never)
  makeRow(t.last, lastValue)
  const counts = node('div', 'dpbw-counts')
  const countReceived = node('span', 'dpbw-count')
  const countDelivered = node('span', 'dpbw-count')
  const countFailed = node('span', 'dpbw-count')
  append(counts, countReceived, countDelivered, countFailed)
  makeRow(t.received + ' / ' + t.delivered + ' / ' + t.failed, counts)
  details.append(rows)
  const foot = node('div', 'dpbw-foot')
  const versionEl = node('span', 'dpbw-version', '')
  append(foot, node('span', 'dpbw-privacy', t.privacy), versionEl)
  details.append(foot)
  page.append(details)

  // Notice line
  const notice = node('p', 'dpbw-notice', '')
  notice.setAttribute('role', 'status')
  notice.setAttribute('aria-live', 'polite')
  page.append(notice)

  root.append(page)

  function say(message, bad) {
    if (noticeTimer !== null) {
      window.clearTimeout(noticeTimer)
      noticeTimer = null
    }
    notice.textContent = message || ''
    notice.classList.toggle('dpbw-notice--bad', Boolean(bad))
    notice.classList.toggle('dpbw-notice--good', Boolean(message) && !bad)
    if (message) {
      noticeTimer = window.setTimeout(() => {
        notice.textContent = ''
        notice.classList.remove('dpbw-notice--good', 'dpbw-notice--bad')
        noticeTimer = null
      }, 6000)
    }
  }

  function formatTime(value) {
    if (!value) return t.never
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return t.never
    try {
      return new Intl.DateTimeFormat(String(ctx.language ?? 'zh').toLowerCase().startsWith('en') ? 'en' : 'zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(date)
    } catch {
      return date.toLocaleString()
    }
  }

  function render(next) {
    if (!next || typeof next !== 'object') return
    state = next
    const running = next.running === true
    const stats = next.stats && typeof next.stats === 'object' ? next.stats : {}
    const received = Number.isFinite(stats.received) ? stats.received : 0
    const delivered = Number.isFinite(stats.delivered) ? stats.delivered : 0
    const failed = Number.isFinite(stats.failed) ? stats.failed : 0

    bridgePill.textContent = running ? t.running : t.stopped
    bridgePill.className = 'dpbw-pill ' + (running ? 'dpbw-pill--on' : 'dpbw-pill--off')
    if (received > 0) {
      pluginPill.textContent = t.connected(received)
      pluginPill.className = 'dpbw-pill dpbw-pill--on'
    } else {
      pluginPill.textContent = t.waiting
      pluginPill.className = 'dpbw-pill dpbw-pill--plain'
    }

    endpointValue.textContent = typeof next.url === 'string' && next.url ? next.url : '—'
    fileValue.textContent = typeof next.endpointFile === 'string' ? next.endpointFile : '—'
    const kind = next.stats?.lastKind
    lastValue.textContent = stats.lastAt
      ? `${formatTime(stats.lastAt)}${kind ? ' · ' + (t.kinds[kind] || kind) : ''}`
      : t.never
    countReceived.textContent = `${t.received} ${received}`
    countDelivered.textContent = `${t.delivered} ${delivered}`
    countFailed.textContent = `${t.failed} ${failed}`
    countFailed.classList.toggle('dpbw-count--bad', failed > 0)
    versionEl.textContent = `${t.version} ${next.version || '—'}`
    testButton.disabled = busy || !running
    copyButton.disabled = !fileValue.textContent || fileValue.textContent === '—'
  }

  async function refresh(showError) {
    try {
      const next = await ctx.invoke('state', [])
      if (!disposed) {
        render(next)
        if (showError) say('')
      }
    } catch (error) {
      if (!disposed && showError) say(t.unavailable + (error?.message ? ` (${error.message})` : ''), true)
    }
  }

  async function sendTest() {
    if (busy || disposed) return
    busy = true
    testButton.disabled = true
    testButton.textContent = t.trying
    say('')
    try {
      const result = await ctx.invoke('test', [])
      if (disposed) return
      if (result?.state) render(result.state)
      if (result && result.ok === false) say(t.tryStopped, true)
      else say(t.trySent, false)
    } catch (error) {
      if (!disposed) say(t.fail + String(error?.message || error), true)
    } finally {
      busy = false
      if (!disposed) {
        testButton.textContent = t.tryButton
        testButton.disabled = !state?.running
      }
    }
  }

  async function copyPath() {
    const value = state?.endpointFile
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      say(t.copied, false)
    } catch {
      say(t.copyFail, true)
    }
  }

  ctx.own({
    dispose() {
      disposed = true
      if (timer !== null) window.clearInterval(timer)
      if (noticeTimer !== null) window.clearTimeout(noticeTimer)
      timer = null
      noticeTimer = null
    },
  })

  say(t.loading, false)
  timer = window.setInterval(() => {
    if (!document.hidden) void refresh(false)
  }, 4000)
  return refresh(true)
}

export default {
  panels: {
    overview: { mount },
  },
}

// Accessibility of the live screens (docs/design-system.md §17), what the token audit (audit-contrast) and the lint
// (vault-ui/*) can't see: axe-core (WCAG 2.2 A/AA + best practice: names of buttons, links and fields, text contrast
// as painted — opacity, tints, overlays —, ARIA validity, nested controls) on every route of the test database, in
// four states: the list, the first record opened beside it, that record in edit mode (E) and the create form (N).
// Plus two checks axe doesn't make: text under 12 px, and mouse-only targets (cursor: pointer with nothing focusable
// in or around them — unreachable from the keyboard).
// Usage: npm run build; node scripts/audit-a11y.mjs <outDir> [light|dark]
// Env: AUDIT_SETS=empty,demo,states (data sets of «Тестовий режим»; `empty` is audited in the list state only),
// AUDIT_STATES=list,open,edit,new, AUDIT_ROUTES=/ideas,/notes, AUDIT_RULES=color-contrast,button-name (only these
// axe rules). Prints the findings grouped by rule and element (deduplicated across routes), writes a11y-<theme>.json;
// exit 1 when anything is found. With Git Bash — MSYS_NO_PATHCONV=1.
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

const out = process.argv[2] ?? 'audit-a11y'
const theme = process.argv[3] ?? 'light'
const SETS = (process.env.AUDIT_SETS ?? 'empty,demo,states').split(',')
const STATES = (process.env.AUDIT_STATES ?? 'list,open,edit,new').split(',')
const RULES = process.env.AUDIT_RULES?.split(',')
mkdirSync(out, { recursive: true })
// axe-core comes with @storybook/addon-a11y.
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

const ROUTES = process.env.AUDIT_ROUTES?.split(',') ?? [
  '/',
  '/ideas',
  '/boards',
  '/boards/{board}',
  '/calendar',
  '/checklists',
  '/checklists/{checklist}',
  '/freelance',
  '/freelance/p/{platform}',
  '/freelance/templates',
  '/freelance/portfolio',
  '/freelance/flags',
  '/freelance/goals',
  '/freelance/calculator',
  '/finance',
  '/finance/income',
  '/finance/expenses',
  '/finance/withdrawals',
  '/finance/debts',
  '/finance/plans',
  '/clients',
  '/clients/{client}',
  '/projects/{project}',
  '/notes',
  '/claude',
  '/snippets',
  '/components',
  '/components/{component}',
  '/libraries',
  '/problems',
  '/designs',
  '/designs/boards/{moodboard}',
  '/bookmarks',
  '/english',
  '/jobs',
  '/jobs/applications',
  '/jobs/interviews',
  '/jobs/companies',
  '/jobs/resumes',
  '/jobs/questions',
  '/jobs/stats',
  '/jobs/boards',
  '/knowledge',
  '/review',
  '/tags',
  '/trash',
  '/dev',
  '/settings',
  '/guide'
]

const LOOKUPS = {
  board: ['boards.list'],
  project: ['projects.list'],
  client: ['clients.list'],
  component: ['components.list'],
  checklist: ['checklists.list', { kind: 'run' }],
  moodboard: ['moodboards.list'],
  platform: ['platforms.list', undefined, (xs) => xs.find((x) => x.kind === 'upwork') ?? xs[0]]
}

/** Runs in the page: axe plus the two own checks; every node gets a key that is the same on every route. */
async function scan(rules) {
  const key = (el) => {
    const slots = []
    for (let n = el; n && slots.length < 3; n = n.parentElement)
      if (n.dataset?.slot) slots.push(n.dataset.slot)
    const name = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)
    const cls = String(el.className?.baseVal ?? el.className ?? '')
      .split(/\s+/)
      .filter((c) => /^(text-|bg-|opacity-|size-)/.test(c))
      .slice(0, 6)
      .join(' ')
    return `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''} {${slots.join('<')}} .${cls} «${name.replace(/\d+/g, '#')}»`
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && el.checkVisibility({ opacityProperty: true })
  }
  const res = await window.axe.run(document, {
    resultTypes: ['violations', 'incomplete'],
    ...(rules
      ? { runOnly: { type: 'rule', values: rules } }
      : {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
          }
        }),
    // One window, not a document of landmarks: the sidebar and the page are the layout. Scrollers: Chromium (130+)
    // puts a scroller without focusable content in the Tab order itself — axe still asks for a tabindex.
    rules: rules
      ? {}
      : { region: { enabled: false }, 'scrollable-region-focusable': { enabled: false } }
  })
  const pick = (list, kind) =>
    list.flatMap((v) =>
      v.nodes.map((n) => {
        const el = document.querySelector(n.target.flat().join(' '))
        const d = n.any[0]?.data ?? n.all[0]?.data
        return {
          kind,
          rule: v.id,
          help: v.help,
          key: el ? key(el) : n.html.slice(0, 120),
          detail:
            v.id === 'color-contrast' && d
              ? `${d.contrastRatio}:1 ${d.fgColor} on ${d.bgColor} ${d.fontSize}`
              : n.failureSummary?.split('\n').slice(1, 2).join('').trim().slice(0, 140),
          html: n.html.slice(0, 200)
        }
      })
    )
  const found = [
    ...pick(res.violations, 'violation'),
    // «Can't tell» contrast (gradient, image, pseudo-element under the text) — worth a look, not a failure.
    ...pick(
      res.incomplete.filter((v) => v.id === 'color-contrast'),
      'incomplete'
    )
  ]
  if (rules) return found
  // Text under 12 px (§3): the parent of every visible text node.
  const seen = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement
    if (!el || seen.has(el) || !t.textContent.trim()) continue
    seen.add(el)
    const size = parseFloat(getComputedStyle(el).fontSize)
    if (size < 12 && visible(el) && !el.closest('.sr-only, [aria-hidden=true], svg, .cm-editor'))
      found.push({
        kind: 'violation',
        rule: 'text-under-12px',
        help: 'Текст дрібніший за 12px',
        key: key(el),
        detail: `${size}px`,
        html: el.outerHTML.slice(0, 200)
      })
  }
  // Mouse-only: the outermost element with a pointer cursor, nothing focusable on it, above or inside it.
  const FOCUSABLE =
    'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable=true]'
  for (const el of document.body.querySelectorAll('*')) {
    const style = getComputedStyle(el)
    // pointer-events: none — the pointer never lands here (a label styled as a button).
    if (style.cursor !== 'pointer' || style.pointerEvents === 'none') continue
    if (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') continue
    if (el.closest(FOCUSABLE) || el.querySelector(FOCUSABLE) || el.closest('label')) continue
    if (!visible(el) || el.closest('[aria-hidden=true], [inert]')) continue
    found.push({
      kind: 'violation',
      rule: 'pointer-only',
      help: 'Клікабельне мишею, але недосяжне з клавіатури',
      key: key(el),
      detail: '',
      html: el.outerHTML.slice(0, 200)
    })
  }
  return found
}

/** A modal form: 30 × Tab and 30 × Shift+Tab never leave it, and every stop shows where the focus is. */
async function focusTrap(win) {
  const found = []
  for (const key of ['Tab', 'Shift+Tab'])
    for (let i = 0; i < 30; i++) {
      await win.keyboard.press(key)
      const s = await win.evaluate(() => {
        const el = document.activeElement
        const modal = document.querySelector('[role=dialog][aria-modal=true], [role=dialog]')
        if (!modal) return null
        if (!el || el === document.body) return 'body'
        return modal.contains(el)
          ? null
          : `${el.tagName.toLowerCase()} «${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}»`
      })
      if (s) {
        found.push({
          kind: 'violation',
          rule: 'focus-trap',
          help: 'Фокус виходить з модального вікна',
          key: `${key} → ${s}`,
          detail: '',
          html: ''
        })
        return found
      }
    }
  return found
}

async function launch(set) {
  const userData = mkdtempSync(join(tmpdir(), 'vault-a11y-'))
  const app = await electron.launch({
    args: [resolve('.'), `--user-data-dir=${userData}`, '--vault-sandbox'],
    env: { ...process.env, NODE_ENV: 'production', VAULT_NO_NOTIFY: '1', VAULT_FAKE_LINK_META: '1' }
  })
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(String(e)))
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.setSize(1440, 900)
    w.setContentSize(1440, 900)
  })
  await win.waitForLoadState('domcontentloaded')
  const rpc = (p, a) => win.evaluate(([p, a]) => window.vault.rpc(p, a), [p, a])
  await rpc('settings.update', { theme, quickAddShortcut: 'CommandOrControl+Alt+Shift+F9' })
  if (set !== 'empty') {
    const r = await rpc('sandbox.fill', set)
    if (!r.ok) throw new Error(`fill ${set}: ${r.error}`)
  }
  // A string is evaluated as a script (CDP, outside the page's CSP).
  await win.evaluate(AXE)
  await win.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important }'
  })
  return { app, win, rpc, errors, userData }
}

const findings = new Map()
const note = (where, list) => {
  for (const f of list) {
    const k = `${f.rule}|${f.key}`
    const e = findings.get(k) ?? { ...f, where: new Set(), count: 0 }
    e.where.add(where)
    e.count++
    findings.set(k, e)
  }
}

for (const set of SETS) {
  const { app, win, rpc, errors, userData } = await launch(set)
  const goTo = async (route) => {
    await win.evaluate((h) => (location.hash = `#${h}`), route)
    await win.waitForTimeout(1000)
  }
  const audit = async (where) => note(where, await win.evaluate(scan, RULES))
  const states = set === 'empty' ? ['list'] : STATES
  for (const raw of ROUTES) {
    let route = raw
    for (const [token, [path, arg, choose = (xs) => xs[0]]] of Object.entries(LOOKUPS)) {
      if (!route?.includes(`{${token}}`)) continue
      const r = await rpc(path, arg)
      const list = r.ok ? (Array.isArray(r.data) ? r.data : (r.data?.items ?? [])) : []
      const hit = choose(list)
      route = hit ? route.replace(`{${token}}`, hit.id) : null
    }
    if (!route) continue
    process.stderr.write(`${theme} ${set} ${raw}\n`)
    await goTo(route)
    if (states.includes('list')) await audit(`${set} ${raw}`)
    if (states.includes('open') || states.includes('edit')) {
      const row = win.locator('[data-slot=page] [data-row-key]').first()
      if (await row.count()) {
        await row.click({ timeout: 3000 }).catch(() => {})
        await win.waitForTimeout(1000)
        if (await win.locator('[data-detail-mode]').count()) {
          if (states.includes('open')) await audit(`${set} ${raw} open`)
          if (states.includes('edit')) {
            await win.keyboard.press('e')
            await win.waitForTimeout(800)
            if (await win.locator('[data-detail-mode=edit]').count())
              await audit(`${set} ${raw} edit`)
          }
        }
      }
    }
    if (states.includes('new')) {
      await goTo('/__none')
      await goTo(route)
      const before = await win.locator('[role=dialog], [data-detail-mode=edit]').count()
      await win.keyboard.press('n')
      await win.waitForTimeout(900)
      if ((await win.locator('[role=dialog], [data-detail-mode=edit]').count()) > before) {
        await audit(`${set} ${raw} new`)
        note(`${set} ${raw} new`, await focusTrap(win))
      }
      await win.keyboard.press('Escape')
      await win.waitForTimeout(300)
      if (await win.locator('[role=alertdialog]').count()) await win.keyboard.press('Escape')
      await win.waitForTimeout(300)
      const lost = await win.evaluate(() => document.activeElement === document.body)
      if (lost)
        note(`${set} ${raw} new`, [
          {
            kind: 'violation',
            rule: 'focus-lost',
            help: 'Після закриття форми створення фокус на <body>',
            key: raw,
            detail: '',
            html: ''
          }
        ])
    }
  }
  if (errors.length) console.error(`${set}: page errors`, [...new Set(errors)].slice(0, 5))
  await app.close()
  rmSync(`${userData}-sandbox`, { recursive: true, force: true, maxRetries: 3 })
  rmSync(userData, { recursive: true, force: true, maxRetries: 3 })
}

const all = [...findings.values()].map((f) => ({ ...f, where: [...f.where] }))
writeFileSync(join(out, `a11y-${theme}.json`), JSON.stringify(all, null, 1))
const byRule = Map.groupBy(all, (f) => `${f.kind === 'incomplete' ? '? ' : ''}${f.rule}`)
let failed = 0
for (const [rule, list] of [...byRule].sort()) {
  if (!rule.startsWith('?')) failed += list.length
  console.log(`\n## ${rule}: ${list.length} element(s) — ${list[0].help}`)
  for (const f of list.sort((a, b) => b.where.length - a.where.length).slice(0, 25))
    console.log(
      `- ${f.key} | ${f.detail ?? ''} | ${f.where.length} screen(s): ${f.where.slice(0, 3).join(', ')}`
    )
}
console.log(`\n${theme}: ${failed} finding(s)`)
process.exit(failed ? 1 : 0)

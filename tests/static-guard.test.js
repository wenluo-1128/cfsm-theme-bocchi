import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC_DIR = path.join(ROOT, 'src')
const DIST_DIR = path.join(ROOT, 'dist')

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else if (/\.(js|vue|css|html)$/i.test(entry.name)) out.push(full)
  }
  return out
}

test('src contains no forbidden unsafe APIs, admin endpoints, or REST setInterval polling', () => {
  const files = walkFiles(SRC_DIR)
  assert.ok(files.length > 0, 'src/ has no source files yet')

  const forbidden = [
    /\bv-html\b/,
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /\binsertAdjacentHTML\b/,
    /\bnew\s+Function\b/,
    /\beval\s*\(/,
    /javascript:/i,
    /\/admin\/api/,
    /\/updateDatabase/,
    /\/clearHistory/,
    /Alro Server Monitor/i,
    /@qq\.com/i,
    /@gmail\.com/i,
    /43\.139\.9\.53/,
    /38\.47\.112\.176/,
    /213\.210\.5\.50/,
    /06181128\.xyz/i,
    /alrowen\.com/i
  ]

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8')
    for (const pattern of forbidden) {
      assert.equal(pattern.test(content), false, `Forbidden pattern ${pattern} in ${path.relative(ROOT, file)}`)
    }
    if (/setInterval\s*\(/.test(content)) {
      // Allow setInterval only for non-REST local clock/UI tick, never calling fetch/api
      assert.equal(/setInterval[\s\S]{0,200}(fetch|api|servers|history)/i.test(content), false, `Potential REST polling in ${file}`)
    }
    // Check target="_blank" tags have rel="noopener noreferrer"
    const blankTags = content.match(/<a\b[^>]*target="_blank"[^>]*>/g) || []
    for (const tag of blankTags) {
      assert.match(tag, /rel="[^"]*noopener[^"]*noreferrer[^"]*"/, `Missing noopener noreferrer in ${path.relative(ROOT, file)}`)
    }
  }
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  for (const pattern of forbidden) {
    assert.equal(pattern.test(indexHtml), false, `Forbidden pattern ${pattern} in index.html`)
  }
})

test('dist output contains only index.html and assets/ with attribution footer when built', () => {
  if (!fs.existsSync(DIST_DIR)) return
  const top = fs.readdirSync(DIST_DIR).sort()
  assert.deepEqual(top, ['assets', 'index.html'])
  const html = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8')
  const assetTexts = fs.readdirSync(path.join(DIST_DIR, 'assets'))
    .filter((n) => n.endsWith('.js'))
    .map((n) => fs.readFileSync(path.join(DIST_DIR, 'assets', n), 'utf8'))
    .join('\n')
  assert.ok(
    (html + assetTexts).includes('Powered by CF Server Monitor'),
    'Missing required footer attribution: Powered by CF Server Monitor'
  )
})

test('ServerDetailModal reuses dashboard subscribe=all WS and never opens a duplicate WS connection', () => {
  const modalPath = path.join(SRC_DIR, 'components', 'ServerDetailModal.vue')
  assert.ok(fs.existsSync(modalPath), 'Missing ServerDetailModal.vue')
  const content = fs.readFileSync(modalPath, 'utf8')
  assert.equal(/LiveSocketManager/.test(content), false, 'ServerDetailModal must not instantiate LiveSocketManager')
  assert.equal(/new\s+WebSocket\b/.test(content), false, 'ServerDetailModal must not open a raw WebSocket')
})

test('GitHub build-dist workflow sanitizes runtime env injections cleanly', () => {
  const ymlPath = path.join(ROOT, '.github', 'workflows', 'build-dist.yml')
  const yml = fs.readFileSync(ymlPath, 'utf8')
  assert.match(yml, /isSafeBackgroundUrl/, 'Workflow must validate BACKGROUND_IMAGE URLs')
  assert.match(yml, /isSafeHttpUrl/, 'Workflow must validate API_BASE http/https URLs')
  assert.equal(yml.includes('url("${esc(process.env.BACKGROUND_IMAGE)}")'), false, 'Raw esc() interpolation in CSS url() is unsafe')
})

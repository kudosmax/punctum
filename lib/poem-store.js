'use strict'

const { app, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

const EXT = '.md'
/* 예전 글은 .txt로 저장돼 있다. 읽을 때는 둘 다 받아들이고, 시작할 때 한 번 .md로 바꾼다. */
const LEGACY_EXT = '.txt'
const extOf = (name) =>
  name.endsWith(EXT) ? EXT : name.endsWith(LEGACY_EXT) ? LEGACY_EXT : null
const UNTITLED = '제목 없음'
const NEW_FOLDER = '새 폴더'
const MAX_NAME_LENGTH = 60
const MAX_DEPTH = 4

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json')
const defaultFolder = () => path.join(app.getPath('documents'), '글')

/* 앱 이름이 시쓰기 → Punctum으로 바뀌면서 설정 위치가 바뀌었다.
   새 설정이 없으면 예전 설정(폴더 위치 등)을 그대로 물려받는다. */
const migrateLegacySettings = async () => {
  try {
    await fs.access(settingsPath())
    return
  } catch {
    /* 새 설정이 없을 때만 이어서 진행 */
  }
  try {
    const legacy = path.join(app.getPath('appData'), '시쓰기', 'settings.json')
    const raw = await fs.readFile(legacy, 'utf8')
    await fs.mkdir(path.dirname(settingsPath()), { recursive: true })
    await fs.writeFile(settingsPath(), raw)
    return
  } catch {
    /* 예전 설정 파일이 없으면 아래에서 예전 기본 폴더를 찾아본다 */
  }
  try {
    const oldDefault = path.join(app.getPath('documents'), '시')
    await fs.access(oldDefault)
    await fs.mkdir(path.dirname(settingsPath()), { recursive: true })
    await fs.writeFile(
      settingsPath(),
      JSON.stringify({ folder: oldDefault, folders: [oldDefault] }, null, 2)
    )
  } catch {
    /* 예전 설치가 없으면 새 기본값으로 시작 */
  }
}

const readSettings = async () => {
  try {
    const raw = await fs.readFile(settingsPath(), 'utf8')
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

const writeSettings = async (patch) => {
  const current = await readSettings()
  const next = { ...current, ...patch }
  await fs.writeFile(settingsPath(), JSON.stringify(next, null, 2))
}

const getFolder = async () => {
  const settings = await readSettings()
  const folder = settings.folder || defaultFolder()
  await fs.mkdir(folder, { recursive: true })
  return folder
}

/* 폴더를 바꾸면 최근 폴더 목록에도 기억해둔다 */
const setFolder = async (folder) => {
  const settings = await readSettings()
  const known = [...new Set([folder, ...(settings.folders || [])])].slice(0, 8)
  await writeSettings({ folder, folders: known })
}

const knownFolders = async () => {
  const settings = await readSettings()
  const current = settings.folder || defaultFolder()
  const list = [...new Set([defaultFolder(), ...(settings.folders || [])])]
  return { current, list }
}

/* ── 즐겨찾기 ──
   파일은 순수 텍스트라 안에 표시를 넣을 수 없다. 대신 설정 파일에
   폴더별로 즐겨찾기한 글의 경로 목록을 보관한다. */
const getFavorites = async () => {
  const settings = await readSettings()
  const folder = settings.folder || defaultFolder()
  const map = settings.favorites || {}
  return Array.isArray(map[folder]) ? map[folder] : []
}

const saveFavorites = async (rels) => {
  const settings = await readSettings()
  const folder = settings.folder || defaultFolder()
  const map = { ...(settings.favorites || {}), [folder]: [...new Set(rels)] }
  await writeSettings({ favorites: map })
}

/* 루트 폴더 밖으로 나가는 경로를 차단하고 절대 경로를 돌려준다 */
const resolveInside = async (rel) => {
  const folder = await getFolder()
  const full = path.resolve(folder, rel || '')
  if (full !== folder && !full.startsWith(folder + path.sep)) {
    throw new Error('저장 폴더 밖의 경로는 사용할 수 없습니다.')
  }
  return full
}

const parentOf = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
const joinRel = (dir, name) => (dir ? `${dir}/${name}` : name)

/* 파일·폴더 이름으로 쓸 수 있게 다듬는다. 쓸 게 없으면 빈 문자열 */
const cleanName = (text) =>
  String(text || '')
    .replace(/[/\\:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim()

const sanitizeName = (title) => cleanName(title) || UNTITLED

const exists = async (filePath) => {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

const uniqueName = async (dirFull, base, ext) => {
  if (!(await exists(path.join(dirFull, base + ext)))) return base
  let counter = 2
  while (await exists(path.join(dirFull, `${base} ${counter}${ext}`))) {
    counter += 1
  }
  return `${base} ${counter}`
}

/* ── 폴더 트리 읽기 ── */
const walk = async (folder, rel, depth, out) => {
  const entries = await fs.readdir(path.join(folder, rel), { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const childRel = joinRel(rel, entry.name)
    if (entry.isDirectory()) {
      if (depth >= MAX_DEPTH) continue
      out.dirs.push({ rel: childRel, name: entry.name })
      await walk(folder, childRel, depth + 1, out)
    } else if (entry.isFile() && extOf(entry.name)) {
      const ext = extOf(entry.name)
      const full = path.join(folder, childRel)
      const [body, stat] = await Promise.all([fs.readFile(full, 'utf8'), fs.stat(full)])
      out.poems.push({
        rel: childRel.slice(0, -ext.length),
        name: entry.name.slice(0, -ext.length),
        dir: rel,
        body,
        mtime: stat.mtimeMs
      })
    }
  }
}

/* ── 예전 .txt 글을 .md로 바꿔둔다 ──
   같은 이름의 .md가 이미 있으면 건드리지 않는다. 폴더마다 한 번만 돈다. */
const migrated = new Set()

const migrateLegacyPoems = async (folder, rel = '', depth = 0) => {
  let entries
  try {
    entries = await fs.readdir(path.join(folder, rel), { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const childRel = joinRel(rel, entry.name)
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) await migrateLegacyPoems(folder, childRel, depth + 1)
    } else if (entry.isFile() && entry.name.endsWith(LEGACY_EXT)) {
      const from = path.join(folder, childRel)
      const to = from.slice(0, -LEGACY_EXT.length) + EXT
      if (await exists(to)) continue
      try {
        await fs.rename(from, to)
      } catch {
        /* 못 바꾼 파일은 그대로 두고 계속 읽는다 */
      }
    }
  }
}

const listPoems = async () => {
  const folder = await getFolder()
  if (!migrated.has(folder)) {
    migrated.add(folder)
    await migrateLegacyPoems(folder)
  }
  const out = { dirs: [], poems: [] }
  await walk(folder, '', 0, out)
  const dirs = [...out.dirs].sort((a, b) => a.rel.localeCompare(b.rel, 'ko'))
  const poems = [...out.poems].sort((a, b) => b.mtime - a.mtime)
  /* 파일이 사라진 즐겨찾기는 세지 않는다 — 목록은 비었는데 개수만 남는 걸 막는다 */
  const have = new Set(poems.map((p) => p.rel))
  const favorites = (await getFavorites()).filter((rel) => have.has(rel))
  return { folder, dirs, poems, favorites }
}

/* 아직 .txt로 남아 있는 글도 찾아준다 (.md가 있으면 그쪽이 우선) */
const poemFile = async (rel) => {
  const base = await resolveInside(rel)
  if (await exists(base + EXT)) return base + EXT
  if (await exists(base + LEGACY_EXT)) return base + LEGACY_EXT
  return base + EXT
}

/* ── 글 파일 ── */
const createPoem = async (dirRel) => {
  const dirFull = await resolveInside(dirRel)
  await fs.mkdir(dirFull, { recursive: true })
  const name = await uniqueName(dirFull, UNTITLED, EXT)
  await fs.writeFile(path.join(dirFull, name + EXT), '', { flag: 'wx' })
  return { rel: joinRel(dirRel || '', name), name, dir: dirRel || '', body: '', mtime: Date.now() }
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* "밤"과 "밤 2"처럼 같은 제목에 번호만 붙은 파일은 이름을 유지한다 */
const matchesTitle = (name, target) =>
  name === target || new RegExp(`^${escapeRegExp(target)} \\d+$`).test(name)

const savePoem = async (rel, title, body) => {
  const fileFull = await poemFile(rel)
  const base = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel
  const dirRel = parentOf(rel)
  const target = sanitizeName(title)

  if (matchesTitle(base, target)) {
    await fs.writeFile(fileFull, body)
    return { rel, name: base }
  }

  const dirFull = path.dirname(fileFull)
  const finalName = await uniqueName(dirFull, target, EXT)
  const finalPath = path.join(dirFull, finalName + EXT)
  if (await exists(fileFull)) {
    await fs.rename(fileFull, finalPath)
  }
  await fs.writeFile(finalPath, body)
  return { rel: joinRel(dirRel, finalName), name: finalName }
}

const movePoem = async (rel, targetDir) => {
  const base = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel
  if (parentOf(rel) === (targetDir || '')) return { rel, name: base, dir: targetDir || '' }
  const fileFull = await poemFile(rel)
  const dirFull = await resolveInside(targetDir)
  const finalName = await uniqueName(dirFull, base, EXT)
  await fs.rename(fileFull, path.join(dirFull, finalName + EXT))
  return { rel: joinRel(targetDir || '', finalName), name: finalName, dir: targetDir || '' }
}

const deletePoem = async (rel) => {
  const fileFull = await poemFile(rel)
  if (await exists(fileFull)) {
    await shell.trashItem(fileFull)
  }
}

/* ── 폴더 ── */
const createFolder = async (parentRel) => {
  const parentFull = await resolveInside(parentRel)
  await fs.mkdir(parentFull, { recursive: true })
  const name = await uniqueName(parentFull, NEW_FOLDER, '')
  await fs.mkdir(path.join(parentFull, name))
  return { rel: joinRel(parentRel || '', name), name }
}

const renameFolder = async (rel, newName) => {
  if (!rel) throw new Error('최상위 폴더의 이름은 여기서 바꿀 수 없습니다.')
  const full = await resolveInside(rel)
  const parentRel = parentOf(rel)
  const target = sanitizeName(newName)
  const currentName = rel.slice(rel.lastIndexOf('/') + 1)
  if (target === currentName) return { rel, name: currentName }
  const finalName = await uniqueName(path.dirname(full), target, '')
  await fs.rename(full, path.join(path.dirname(full), finalName))
  return { rel: joinRel(parentRel, finalName), name: finalName }
}

/* 옮겨 갈 자리에 같은 이름의 폴더가 이미 있으면 그 안으로 합친다.
   숫자를 붙여 "안희연 2" 같은 짝퉁 폴더를 만들지 않기 위해서다.
   파일 이름이 겹칠 때만 그 파일에 숫자를 붙인다. */
const mergeInto = async (fromFull, toFull) => {
  await fs.mkdir(toFull, { recursive: true })
  for (const entry of await fs.readdir(fromFull, { withFileTypes: true })) {
    const src = path.join(fromFull, entry.name)
    if (entry.isDirectory()) {
      await mergeInto(src, path.join(toFull, entry.name))
      continue
    }
    const ext = path.extname(entry.name)
    const base = entry.name.slice(0, entry.name.length - ext.length)
    const finalName = await uniqueName(toFull, base, ext)
    await fs.rename(src, path.join(toFull, finalName + ext))
  }
  await fs.rmdir(fromFull).catch(() => {})
}

const moveFolder = async (rel, targetDir) => {
  if (!rel) throw new Error('최상위 폴더는 옮길 수 없습니다.')
  const target = targetDir || ''
  if (target === rel || target.startsWith(rel + '/')) {
    throw new Error('폴더를 자기 자신 안으로 옮길 수 없습니다.')
  }
  const name = rel.slice(rel.lastIndexOf('/') + 1)
  if (parentOf(rel) === target) return { rel, name }
  const full = await resolveInside(rel)
  const dirFull = await resolveInside(target)
  const dest = path.join(dirFull, name)
  if (await exists(dest)) {
    await mergeInto(full, dest)
  } else {
    await fs.rename(full, dest)
  }
  return { rel: joinRel(target, name), name }
}

/* 이름을 지정해 폴더를 만든다 (이미 있으면 그대로 쓴다) */
const ensureFolder = async (rel) => {
  const full = await resolveInside(rel)
  await fs.mkdir(full, { recursive: true })
  return { rel, name: rel.slice(rel.lastIndexOf('/') + 1) }
}

/* ── 저자별 정리 ──
   저자 칸에 적은 이름과 같은 폴더로 글을 모은다.
   무엇이 옮겨질지 먼저 계산해 보여주고(tidyPlan), 사용자가 확인하면 실행한다(tidyApply). */
const AUTHOR_RE = /^저자:\s*(.*)$/

const authorOf = (body) => {
  const first = (body || '').split('\n')[0]
  const match = first ? first.match(AUTHOR_RE) : null
  return match ? match[1] : ''
}

const baseName = (rel) => (rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel)

/* 두 경로가 위에서부터 몇 칸이나 같은 길을 걷는지 */
const sharedDepth = (a, b) => {
  const x = a ? a.split('/') : []
  const y = b ? b.split('/') : []
  let n = 0
  while (n < x.length && n < y.length && x[n] === y[n]) n += 1
  return n
}

/* 저자 이름과 같은 폴더가 이미 있으면 그 폴더를 쓴다.
   여러 개면 지금 글이 있는 자리에서 가장 가까운 것을 고른다.
   하나도 없으면 그 글이 지금 있는 자리 안에 새로 만든다 —
   안쪽에 있던 글을 바깥으로 끌어내지 않기 위해서다. */
const authorFolderFor = (name, poemDir, dirs) => {
  const matches = dirs.filter((d) => d.name === name)
  if (!matches.length) return joinRel(poemDir || '', name)
  return matches.sort((a, b) => {
    const d = sharedDepth(b.rel, poemDir) - sharedDepth(a.rel, poemDir)
    return d !== 0 ? d : a.rel.length - b.rel.length
  })[0].rel
}

const tidyPlan = async () => {
  const { poems, dirs } = await listPoems()
  const known = new Set(dirs.map((d) => d.rel))
  const moves = []
  const newFolders = []
  for (const poem of poems) {
    const author = cleanName(authorOf(poem.body))
    /* 저자가 없거나, 이름이 점으로 시작해 목록에 안 보이게 될 폴더는 건너뛴다 */
    if (!author || author.startsWith('.')) continue
    /* 이미 저자 이름의 폴더 안에 있으면 어디에 있든 그대로 둔다 */
    if (baseName(poem.dir) === author) continue
    const targetDir = authorFolderFor(author, poem.dir, dirs)
    if (poem.dir === targetDir) continue
    moves.push({ rel: poem.rel, name: poem.name, targetDir })
    if (!known.has(targetDir) && !newFolders.includes(targetDir)) newFolders.push(targetDir)
  }
  return { moves, newFolders }
}

const tidyApply = async (moves) => {
  const moved = []
  let failed = 0
  for (const move of moves || []) {
    try {
      /* 옮길 글이 실제로 있을 때만 폴더를 만든다.
         먼저 만들어 두면 옮기기가 막혔을 때 빈 폴더만 남는다. */
      if (!(await exists(await poemFile(move.rel)))) continue
      await ensureFolder(move.targetDir)
      const result = await movePoem(move.rel, move.targetDir)
      if (result.rel !== move.rel) moved.push({ from: move.rel, to: result.rel })
    } catch (error) {
      /* 하나가 막혀도 나머지는 계속 옮긴다 */
      console.error('정리 실패:', move.rel, error)
      failed += 1
    }
  }
  return { moved, failed }
}

const deleteFolder = async (rel) => {
  if (!rel) throw new Error('최상위 폴더는 삭제할 수 없습니다.')
  const full = await resolveInside(rel)
  if (await exists(full)) {
    await shell.trashItem(full)
  }
}

module.exports = {
  migrateLegacySettings,
  getFolder,
  setFolder,
  knownFolders,
  getFavorites,
  saveFavorites,
  listPoems,
  createPoem,
  savePoem,
  movePoem,
  deletePoem,
  createFolder,
  ensureFolder,
  renameFolder,
  moveFolder,
  deleteFolder,
  tidyPlan,
  tidyApply
}

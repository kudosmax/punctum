'use strict'

const { app, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

const EXT = '.txt'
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

const sanitizeName = (title) => {
  const clean = String(title || '')
    .replace(/[/\\:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim()
  return clean || UNTITLED
}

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
    } else if (entry.isFile() && entry.name.endsWith(EXT)) {
      const full = path.join(folder, childRel)
      const [body, stat] = await Promise.all([fs.readFile(full, 'utf8'), fs.stat(full)])
      out.poems.push({
        rel: childRel.slice(0, -EXT.length),
        name: entry.name.slice(0, -EXT.length),
        dir: rel,
        body,
        mtime: stat.mtimeMs
      })
    }
  }
}

const listPoems = async () => {
  const folder = await getFolder()
  const out = { dirs: [], poems: [] }
  await walk(folder, '', 0, out)
  const dirs = [...out.dirs].sort((a, b) => a.rel.localeCompare(b.rel, 'ko'))
  const poems = [...out.poems].sort((a, b) => b.mtime - a.mtime)
  const favorites = await getFavorites()
  return { folder, dirs, poems, favorites }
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
  const fileFull = (await resolveInside(rel)) + EXT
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
  const fileFull = (await resolveInside(rel)) + EXT
  const dirFull = await resolveInside(targetDir)
  const finalName = await uniqueName(dirFull, base, EXT)
  await fs.rename(fileFull, path.join(dirFull, finalName + EXT))
  return { rel: joinRel(targetDir || '', finalName), name: finalName, dir: targetDir || '' }
}

const deletePoem = async (rel) => {
  const fileFull = (await resolveInside(rel)) + EXT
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
  const finalName = await uniqueName(dirFull, name, '')
  await fs.rename(full, path.join(dirFull, finalName))
  return { rel: joinRel(target, finalName), name: finalName }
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
  renameFolder,
  moveFolder,
  deleteFolder
}

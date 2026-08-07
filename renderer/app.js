'use strict'

const FONT_KEY = 'siwrite.font'
const SIDEBAR_KEY = 'siwrite.sidebar'
const EXPANDED_KEY = 'siwrite.expanded'
const SAVE_DELAY = 400

const $ = (id) => document.getElementById(id)
const listEl = $('list')
const titleEl = $('title')
const authorEl = $('author')
const bodyEl = $('body')
const fontEl = $('font')
const folderEl = $('folder')

let poems = []
let dirs = []
let activeRel = null
let selectedDir = ''
let renamingDir = null
let expanded = new Set()
let favorites = new Set() /* 즐겨찾기한 글의 경로 */
let picked = new Set() /* 여러 개 고르기로 선택한 항목. 'poem:경로' 또는 'folder:경로' */
let lastPicked = null /* Shift로 범위를 잡을 때 기준이 되는 항목의 키 */
let favOpen = localStorage.getItem('punctum.favOpen') !== 'closed' /* 즐겨찾기 폴더 펼침 여부 (기본 펼침) */
let pendingSave = null
let saveTimer = null

const report = (error) => {
  console.error(error)
  alert(error && error.message ? error.message : '작업에 실패했습니다.')
}

const parentOf = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
const displayTitle = (poem) => poem.title.trim() || '제목 없음'

/* 저자는 파일 맨 위 "저자: 이름" 한 줄로 저장한다 (없으면 그대로 본문) */
const AUTHOR_RE = /^저자:\s*(.*)$/
const splitAuthor = (raw) => {
  const lines = (raw || '').split('\n')
  const match = lines[0] ? lines[0].match(AUTHOR_RE) : null
  if (!match) return { author: '', body: raw || '' }
  const rest = lines[1] === '' ? lines.slice(2) : lines.slice(1)
  return { author: match[1], body: rest.join('\n') }
}
const joinAuthor = (author, body) =>
  author.trim() ? `저자: ${author.trim()}\n\n${body}` : body

const firstLine = (raw) => {
  const { body } = splitAuthor(raw)
  const line = (body || '').split('\n').find((l) => l.trim().length)
  return line ? line.trim() : '빈 글'
}

/* prefix 경로가 바뀌었을 때(폴더 이름 변경·이동) 하위 경로 문자열을 갱신한다 */
const remapRel = (value, oldRel, newRel) => {
  if (value === oldRel) return newRel
  if (value.startsWith(oldRel + '/')) return newRel + value.slice(oldRel.length)
  return value
}

/* 폴더 경로가 oldRel → newRel로 바뀐 뒤 화면 상태 전체를 따라 옮긴다 */
const applyRelRemap = (oldRel, newRel, newName) => {
  dirs = dirs.map((d) => ({
    ...d,
    rel: remapRel(d.rel, oldRel, newRel),
    name: d.rel === oldRel ? newName : d.name
  }))
  poems = poems.map((p) => ({
    ...p,
    rel: remapRel(p.rel, oldRel, newRel),
    dir: remapRel(p.dir, oldRel, newRel)
  }))
  expanded = new Set([...expanded].map((e) => remapRel(e, oldRel, newRel)))
  persistExpanded()
  if ([...favorites].some((f) => f === oldRel || f.startsWith(oldRel + '/'))) {
    favorites = new Set([...favorites].map((f) => remapRel(f, oldRel, newRel)))
    persistFavorites()
  }
  selectedDir = remapRel(selectedDir, oldRel, newRel)
  if (activeRel) activeRel = remapRel(activeRel, oldRel, newRel)
  if (pendingSave) pendingSave = { ...pendingSave, rel: remapRel(pendingSave.rel, oldRel, newRel) }
}

// ── 접기/펼치기 상태 ──
const persistExpanded = () => {
  localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]))
}

const expandTo = (dirRel) => {
  let current = dirRel
  while (current) {
    expanded.add(current)
    current = parentOf(current)
  }
  persistExpanded()
}

// ── 즐겨찾기 ──
const persistFavorites = () => {
  window.si.saveFavorites([...favorites]).catch(report)
}

const toggleFavorite = (rel) => {
  if (!rel) return
  if (favorites.has(rel)) favorites.delete(rel)
  else favorites.add(rel)
  persistFavorites()
  renderTree()
}

/* 글 하나의 경로가 바뀌었을 때(제목 변경·이동) 즐겨찾기 경로도 따라간다 */
const remapFavorite = (oldRel, newRel) => {
  if (oldRel === newRel || !favorites.has(oldRel)) return
  favorites.delete(oldRel)
  favorites.add(newRel)
  persistFavorites()
}

/* 별 아이콘 — 채워진 별(즐겨찾기됨) / 빈 별 */
const starSvg = (filled) =>
  `<svg width="15" height="15" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.6 5.27 5.82.85-4.21 4.1.99 5.79L12 16.98l-5.2 2.73.99-5.79-4.21-4.1 5.82-.85L12 3.2z"/></svg>`

// ── 편집기 위쪽 별 단추 상태 ──
const favBtn = $('favBtn')
const updateFavBtn = () => {
  const on = Boolean(activeRel && favorites.has(activeRel))
  favBtn.classList.toggle('on', on)
  favBtn.title = on ? '즐겨찾기 해제' : '즐겨찾기에 추가'
}

// ── 폴더 트리 그리기 ──
/* 즐겨찾기: 목록 맨 위에 붙는 폴더처럼 접었다 편다.
   펼치면 그 아래에 즐겨찾기한 글이 들어가고, 나머지 폴더 트리는 그대로 아래에 남는다. */
const favSection = () => {
  const frag = document.createDocumentFragment()
  const row = document.createElement('div')
  row.className = 'item folder fav-view'
  row.tabIndex = 0

  const arrow = document.createElement('span')
  arrow.className = 'arrow' + (favOpen ? ' open' : '')
  arrow.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>'
  row.appendChild(arrow)

  const star = document.createElement('span')
  star.className = 'fav-view-star'
  star.innerHTML = starSvg(true)
  row.appendChild(star)

  const label = document.createElement('span')
  label.className = 'fav-view-label'
  label.textContent = '즐겨찾기'
  row.appendChild(label)

  const count = document.createElement('span')
  count.className = 'count'
  if (favorites.size) count.textContent = String(favorites.size)
  row.appendChild(count)

  const kids = document.createElement('div')
  kids.className = 'children' + (favOpen ? ' open' : '')
  const inner = document.createElement('div')
  inner.className = 'children-inner'
  const faved = poems.filter((p) => favorites.has(p.rel))
  if (faved.length) {
    faved.forEach((poem) => inner.appendChild(poemRow(poem, 1)))
  } else {
    const note = document.createElement('div')
    note.className = 'fav-empty'
    note.textContent = '글 위의 별을 눌러 즐겨찾기에 담아보세요.'
    inner.appendChild(note)
  }
  kids.appendChild(inner)

  const toggle = () => {
    favOpen = !favOpen
    localStorage.setItem('punctum.favOpen', favOpen ? 'open' : 'closed')
    arrow.classList.toggle('open', favOpen)
    kids.classList.toggle('open', favOpen)
  }
  row.addEventListener('click', toggle)
  row.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() }
  })

  frag.appendChild(row)
  frag.appendChild(kids)
  return frag
}

const renderTree = () => {
  listEl.innerHTML = ''
  listEl.appendChild(favSection())
  if (!dirs.length && !poems.length) {
    const note = document.createElement('div')
    note.className = 'empty-list'
    note.innerHTML = '아직 쓴 글이 없어요.<br>＋ 를 눌러 시작하세요.'
    listEl.appendChild(note)
    updateFavBtn()
    return
  }
  renderLevel('', 0, listEl)
  updateFavBtn()
}

const renderLevel = (parent, depth, container) => {
  dirs
    .filter((d) => parentOf(d.rel) === parent)
    .forEach((dir) => {
      container.appendChild(folderRow(dir, depth))
      /* 자식들은 접힘 전개를 위해 감싸는 칸 안에 넣는다 */
      const kids = document.createElement('div')
      kids.className = 'children' + (expanded.has(dir.rel) ? ' open' : '')
      const inner = document.createElement('div')
      inner.className = 'children-inner'
      kids.appendChild(inner)
      renderLevel(dir.rel, depth + 1, inner)
      container.appendChild(kids)
    })
  poems
    .filter((p) => p.dir === parent)
    .forEach((poem) => container.appendChild(poemRow(poem, depth)))
}

// ── 끌어다 놓기 ──
const DRAG_MIME = 'application/x-siwrite'

/* 받을 폴더는 한 곳뿐이다. 어느 줄 위에 있든 "글이 들어갈 폴더"만 표시한다.
   줄 안쪽의 글자·화살표를 지날 때마다 dragleave가 터져 깜빡이던 문제를 없애기 위해
   표시 상태를 한 곳에서만 관리하고, 목록 바깥으로 나갈 때만 지운다. */
let dropDir = null

const paintDrop = () => {
  listEl.querySelectorAll('.item.drop').forEach((el) => el.classList.remove('drop'))
  listEl.classList.toggle('drop-root', dropDir === '')
  if (dropDir) {
    const row = listEl.querySelector(`.item.folder[data-rel="${CSS.escape(dropDir)}"]`)
    if (row) row.classList.add('drop')
  }
}

const setDropDir = (rel) => {
  if (rel === dropDir) return
  dropDir = rel
  paintDrop()
}

const clearDrop = () => {
  if (dropDir === null) return
  dropDir = null
  paintDrop()
}

const makeDraggable = (item, type, rel) => {
  item.draggable = true
  item.addEventListener('dragstart', (e) => {
    /* 여러 개를 고른 상태에서 그중 하나를 끌면 고른 것 전부가 함께 움직인다 */
    const many = picked.size > 1 && picked.has(`${type}:${rel}`)
    const payload = many
      ? { type: 'many', items: [...picked].map((k) => ({ type: k.slice(0, k.indexOf(':')), rel: k.slice(k.indexOf(':') + 1) })) }
      : { type, rel }
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload))
    e.dataTransfer.effectAllowed = 'move'
    commitSave()
  })
  item.addEventListener('dragend', clearDrop)
}

const makeDropTarget = (item, targetDir) => {
  item.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setDropDir(targetDir)
  })
  item.addEventListener('drop', (e) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return
    e.preventDefault()
    e.stopPropagation()
    clearDrop()
    handleDrop(targetDir, e)
  })
}

const handleDrop = async (targetDir, e) => {
  try {
    const data = JSON.parse(e.dataTransfer.getData(DRAG_MIME))
    if (data.type === 'many') await moveManyTo(data.items, targetDir)
    else if (data.type === 'poem') await movePoemTo(data.rel, targetDir)
    else await moveFolderTo(data.rel, targetDir)
  } catch (error) {
    report(error)
  }
}

const movePoemTo = async (rel, targetDir) => {
  await commitSave()
  const moved = await window.si.movePoem(rel, targetDir)
  poems = poems.map((p) =>
    p.rel === rel ? { ...p, rel: moved.rel, name: moved.name, dir: moved.dir } : p
  )
  if (activeRel === rel) activeRel = moved.rel
  remapFavorite(rel, moved.rel)
  if (picked.delete(`poem:${rel}`)) picked.add(`poem:${moved.rel}`)
  expandTo(targetDir)
  renderTree()
}

/* 여러 개를 한꺼번에 옮긴다. 화면은 마지막에 한 번만 다시 그린다.
   폴더를 먼저 옮긴다 — 글이 그 폴더 안에 있으면 경로가 함께 따라가기 때문이다. */
const moveManyTo = async (items, targetDir) => {
  await commitSave()
  const folders = items.filter((i) => i.type === 'folder').map((i) => i.rel)
  const inMoved = (rel) => folders.some((f) => rel === f || rel.startsWith(f + '/'))

  for (const rel of folders) {
    if (targetDir === rel || targetDir.startsWith(rel + '/')) continue /* 자기 안으로는 못 넣는다 */
    try {
      const moved = await window.si.moveFolder(rel, targetDir)
      if (moved.rel !== rel) applyRelRemap(rel, moved.rel, moved.name)
    } catch (error) {
      report(error)
    }
  }

  for (const item of items) {
    if (item.type !== 'poem' || inMoved(item.rel)) continue /* 옮긴 폴더에 딸려간 글은 건너뛴다 */
    try {
      const moved = await window.si.movePoem(item.rel, targetDir)
      poems = poems.map((p) =>
        p.rel === item.rel ? { ...p, rel: moved.rel, name: moved.name, dir: moved.dir } : p
      )
      if (activeRel === item.rel) activeRel = moved.rel
      remapFavorite(item.rel, moved.rel)
    } catch (error) {
      report(error)
    }
  }
  picked = new Set()
  expandTo(targetDir)
  renderTree()
}

const moveFolderTo = async (rel, targetDir) => {
  if (targetDir === rel || targetDir.startsWith(rel + '/')) return
  await commitSave()
  const moved = await window.si.moveFolder(rel, targetDir)
  if (moved.rel !== rel) applyRelRemap(rel, moved.rel, moved.name)
  expandTo(targetDir)
  renderTree()
}

/* 목록 항목을 키보드(Tab + Enter)로도 다룰 수 있게 한다 */
const makeKeyboardRow = (item) => {
  item.tabIndex = 0
  item.addEventListener('keydown', (e) => {
    if (e.target !== item) return /* 이름 입력칸 등의 키는 건드리지 않는다 */
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    item.click()
  })
}

const folderRow = (dir, depth) => {
  const item = document.createElement('div')
  item.className =
    'item folder' +
    (dir.rel === selectedDir ? ' selected' : '') +
    (picked.has(`folder:${dir.rel}`) ? ' picked' : '')
  item.dataset.rel = dir.rel /* 끌어다 놓을 때 받을 폴더를 찾기 위한 표시 */
  item.dataset.kind = 'folder'
  item.style.paddingLeft = 10 + depth * 16 + 'px'
  makeKeyboardRow(item)
  makeDraggable(item, 'folder', dir.rel)
  makeDropTarget(item, dir.rel)

  const arrow = document.createElement('span')
  arrow.className = 'arrow' + (expanded.has(dir.rel) ? ' open' : '')
  arrow.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>'
  item.appendChild(arrow)

  if (renamingDir === dir.rel) {
    const input = document.createElement('input')
    input.className = 'rename'
    input.value = dir.name
    item.appendChild(input)
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finishRename(dir.rel, input.value) }
      if (e.key === 'Escape') { renamingDir = null; renderTree() }
    })
    input.addEventListener('blur', () => finishRename(dir.rel, input.value))
    setTimeout(() => { input.focus(); input.select() }, 0)
    return item
  }

  const name = document.createElement('span')
  name.className = 'fname'
  name.textContent = dir.name
  item.appendChild(name)

  item.addEventListener('click', (e) => {
    if (handlePick('folder', dir.rel, e)) return
    selectedDir = dir.rel
    const willOpen = !expanded.has(dir.rel)
    if (willOpen) expanded.add(dir.rel)
    else expanded.delete(dir.rel)
    persistExpanded()
    /* 트리를 다시 그리지 않고 접힘 상태만 바꿔 부드럽게 전개한다 */
    arrow.classList.toggle('open', willOpen)
    const kids = item.nextElementSibling
    if (kids && kids.classList.contains('children')) kids.classList.toggle('open', willOpen)
    listEl.querySelectorAll('.item.folder.selected').forEach((el) => el.classList.remove('selected'))
    item.classList.add('selected')
  })
  item.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!picked.has(`folder:${dir.rel}`)) setPicked([`folder:${dir.rel}`])
    onContext('folder', dir.rel)
  })
  return item
}

const poemRow = (poem, depth) => {
  const item = document.createElement('div')
  const faved = favorites.has(poem.rel)
  item.className =
    'item poem' +
    (poem.rel === activeRel ? ' active' : '') +
    (faved ? ' faved' : '') +
    (picked.has(`poem:${poem.rel}`) ? ' picked' : '')
  item.dataset.rel = poem.rel
  item.dataset.kind = 'poem'
  item.style.paddingLeft = 24 + depth * 16 + 'px'
  makeKeyboardRow(item)
  makeDraggable(item, 'poem', poem.rel)
  makeDropTarget(item, poem.dir) /* 시 위에 놓으면 그 시가 있는 폴더로 */

  const prow = document.createElement('div')
  prow.className = 'prow'
  prow.innerHTML = '<div class="t"></div><div class="p"></div>'
  prow.querySelector('.t').textContent = displayTitle(poem)
  prow.querySelector('.p').textContent = firstLine(poem.body)
  item.appendChild(prow)

  const star = document.createElement('button')
  star.className = 'fav-star'
  star.tabIndex = -1
  star.title = faved ? '즐겨찾기 해제' : '즐겨찾기에 추가'
  star.setAttribute('aria-label', star.title)
  star.innerHTML = starSvg(faved)
  star.addEventListener('click', (e) => {
    e.stopPropagation() /* 별을 눌러도 글이 열리지 않게 */
    toggleFavorite(poem.rel)
  })
  item.appendChild(star)

  item.addEventListener('click', (e) => onPoemClick(poem.rel, e))
  item.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!picked.has(`poem:${poem.rel}`)) setPicked([`poem:${poem.rel}`])
    onContext('poem', poem.rel)
  })
  return item
}

/* ── 여러 개 고르기 (글·폴더 모두) ──
   그냥 누르면 평소대로 열거나 접었다 편다. ⌘를 누른 채면 하나씩 더하고 뺀다.
   Shift를 누른 채면 직전에 누른 것부터 지금 것까지 한 번에 고른다. */
const keyOf = (kind, rel) => `${kind}:${rel}`

const setPicked = (keys) => {
  picked = new Set(keys)
  listEl.querySelectorAll('.item[data-rel]').forEach((el) => {
    el.classList.toggle('picked', picked.has(keyOf(el.dataset.kind, el.dataset.rel)))
  })
}

/* 화면에 보이는 차례대로 — Shift로 범위를 잡을 때 쓴다 */
const visibleKeys = () =>
  [...listEl.querySelectorAll('.item[data-rel]')].map((el) => keyOf(el.dataset.kind, el.dataset.rel))

/* ⌘·Shift로 고르는 중이면 true를 돌려준다 (평소 동작은 건너뛴다) */
const handlePick = (kind, rel, e) => {
  const key = keyOf(kind, rel)
  if (e.metaKey || e.ctrlKey) {
    const next = new Set(picked)
    if (!next.delete(key)) next.add(key)
    lastPicked = key
    setPicked(next)
    return true
  }
  if (e.shiftKey && lastPicked) {
    const order = visibleKeys()
    const from = order.indexOf(lastPicked)
    const to = order.indexOf(key)
    if (from >= 0 && to >= 0) {
      const [a, b] = from < to ? [from, to] : [to, from]
      setPicked(order.slice(a, b + 1))
      return true
    }
  }
  lastPicked = key
  setPicked([key])
  return false
}

const onPoemClick = (rel, e) => {
  if (handlePick('poem', rel, e)) return
  selectPoem(rel)
}

// ── 하단 상태 줄: 줄 수 · 글자 수(공백 제외) · 커서 위치 % ──
const statusEl = $('status')

const updateStatus = () => {
  if (!activeRel) {
    statusEl.textContent = ''
    return
  }
  const text = window.PoemEditor.getText()
  const lineCount = text ? text.split('\n').length : 0
  const charCount = text.replace(/\s/g, '').length
  let position = ''
  const offset = window.PoemEditor.caretOffset()
  if (offset !== null && text.length) {
    position = ' · ' + Math.min(100, Math.round((offset / text.length) * 100)) + '%'
  }
  statusEl.textContent = `${lineCount}줄 · ${charCount}자${position}`
}

/* 커서가 움직일 때마다 갱신하되, 화면 그리기 한 번에 한 번만 */
let statusPending = false
document.addEventListener('selectionchange', () => {
  if (statusPending) return
  statusPending = true
  requestAnimationFrame(() => {
    statusPending = false
    updateStatus()
  })
})

// ── 편집기에 현재 시 표시 ──
const showEditor = () => {
  const poem = poems.find((p) => p.rel === activeRel)
  const hasPoem = Boolean(poem)
  $('editorWrap').classList.toggle('hidden', !hasPoem)
  $('bar').classList.toggle('hidden', !hasPoem)
  statusEl.classList.toggle('hidden', !hasPoem)
  $('blank').classList.toggle('hidden', hasPoem)
  updateFavBtn()
  if (!poem) return
  titleEl.textContent = poem.title
  const { author, body } = splitAuthor(poem.body)
  authorEl.value = author
  window.PoemEditor.setText(body)
  $('editorWrap').scrollTop = 0 /* 새로 연 글은 항상 맨 위부터 */
  updateStatus()
}

// ── 저장 (디스크 반영) ──
/* 저장은 한 번에 하나씩만 — 제목이 바뀌면 파일 이름도 바뀌는데,
   저장 두 개가 겹치면 옛 이름으로 파일이 다시 생기는 사고가 난다 */
let saveChain = Promise.resolve()

const doCommitSave = async () => {
  if (!pendingSave) return
  const { rel, title, body } = pendingSave
  pendingSave = null
  clearTimeout(saveTimer)
  try {
    const saved = await window.si.savePoem(rel, title, body)
    if (saved.rel !== rel) {
      poems = poems.map((p) => (p.rel === rel ? { ...p, rel: saved.rel, name: saved.name } : p))
      if (activeRel === rel) activeRel = saved.rel
      remapFavorite(rel, saved.rel)
      /* 저장하는 사이에 새로 쌓인 변경도 바뀐 파일 이름을 따라가게 한다 */
      if (pendingSave && pendingSave.rel === rel) {
        pendingSave = { ...pendingSave, rel: saved.rel }
      }
      renderTree()
    }
  } catch (error) {
    report(error)
  }
}

const commitSave = () => {
  saveChain = saveChain.then(doCommitSave)
  return saveChain
}

const readTitle = () => titleEl.textContent.replace(/\n/g, ' ')

const scheduleSave = () => {
  if (!activeRel) return
  const body = joinAuthor(authorEl.value, window.PoemEditor.getText())
  const title = readTitle()
  const prev = poems.find((p) => p.rel === activeRel)
  poems = poems.map((p) => (p.rel === activeRel ? { ...p, title, body } : p))
  pendingSave = { rel: activeRel, title, body }
  /* 목록에 보이는 제목·미리보기가 실제로 달라질 때만 다시 그린다 —
     키 입력마다 전체를 다시 그리면 글이 많을 때 타이핑이 버벅인다 */
  if (!prev || prev.title !== title || firstLine(prev.body) !== firstLine(body)) {
    renderTree()
  }
  clearTimeout(saveTimer)
  saveTimer = setTimeout(commitSave, SAVE_DELAY)
}

const selectPoem = async (rel) => {
  await commitSave()
  const poem = poems.find((p) => p.rel === rel)
  activeRel = rel
  selectedDir = poem ? poem.dir : ''
  showEditor()
  renderTree()
}

// ── 새 시 / 새 폴더 ──
const newPoem = async (dir = selectedDir) => {
  await commitSave()
  try {
    const created = await window.si.createPoem(dir)
    poems = [{ rel: created.rel, name: created.name, dir: created.dir, title: '', body: '' }, ...poems]
    activeRel = created.rel
    selectedDir = created.dir
    expandTo(created.dir)
    renderTree()
    showEditor()
    titleEl.focus()
  } catch (error) {
    report(error)
  }
}

const newFolder = async (parent = selectedDir) => {
  try {
    const created = await window.si.createFolder(parent)
    dirs = [...dirs, created].sort((a, b) => a.rel.localeCompare(b.rel, 'ko'))
    expandTo(created.rel)
    selectedDir = created.rel
    renamingDir = created.rel
    renderTree()
  } catch (error) {
    report(error)
  }
}

const finishRename = async (rel, value) => {
  if (renamingDir !== rel) return
  renamingDir = null
  try {
    const renamed = await window.si.renameFolder(rel, value)
    if (renamed.rel !== rel) applyRelRemap(rel, renamed.rel, renamed.name)
  } catch (error) {
    report(error)
  }
  renderTree()
}

// ── 삭제 ──
const deletePoemByRel = async (rel) => {
  const poem = poems.find((p) => p.rel === rel)
  const label = poem ? displayTitle(poem) : '이 글'
  if (!confirm('“' + label + '”를 삭제할까요?')) return
  if (pendingSave && pendingSave.rel === rel) {
    pendingSave = null
    clearTimeout(saveTimer)
  }
  try {
    await window.si.deletePoem(rel)
    poems = poems.filter((p) => p.rel !== rel)
    if (favorites.delete(rel)) persistFavorites()
    if (activeRel === rel) activeRel = poems.length ? poems[0].rel : null
    renderTree()
    showEditor()
  } catch (error) {
    report(error)
  }
}

const removeFolder = async (rel) => {
  const dir = dirs.find((d) => d.rel === rel)
  const label = dir ? dir.name : '이 폴더'
  if (!confirm('“' + label + '” 폴더와 그 안의 글이 모두 휴지통으로 이동해요. 삭제할까요?')) return
  if (pendingSave && (pendingSave.rel === rel || pendingSave.rel.startsWith(rel + '/'))) {
    pendingSave = null
    clearTimeout(saveTimer)
  }
  try {
    await window.si.deleteFolder(rel)
    dirs = dirs.filter((d) => d.rel !== rel && !d.rel.startsWith(rel + '/'))
    poems = poems.filter((p) => p.rel !== rel + '/' + p.name && !p.rel.startsWith(rel + '/'))
    const favBefore = favorites.size
    favorites = new Set([...favorites].filter((f) => f !== rel && !f.startsWith(rel + '/')))
    if (favorites.size !== favBefore) persistFavorites()
    if (activeRel && activeRel.startsWith(rel + '/')) {
      activeRel = poems.length ? poems[0].rel : null
    }
    selectedDir = parentOf(rel)
    renderTree()
    showEditor()
  } catch (error) {
    report(error)
  }
}

// ── 오른쪽 클릭 메뉴 ──
const onContext = async (type, rel) => {
  try {
    const action = await window.si.contextMenu({ type, faved: type === 'poem' && favorites.has(rel) })
    if (!action) return
    if (action === 'new-poem') newPoem(type === 'folder' ? rel : '')
    else if (action === 'new-folder') newFolder(type === 'folder' ? rel : '')
    else if (action === 'rename') { renamingDir = rel; renderTree() }
    else if (action === 'favorite') toggleFavorite(rel)
    else if (action === 'tidy') tidyByAuthor()
    else if (action === 'delete') (type === 'folder' ? removeFolder : deletePoemByRel)(rel)
  } catch (error) {
    report(error)
  }
}

// ── 저자별 정리 ──
/* 저자 칸에 적은 이름과 같은 폴더로 글을 모은다. 그 폴더가 없으면 만든다.
   파일이 한꺼번에 움직이는데 되돌리기가 없으므로, 무엇이 옮겨지는지 먼저 보여주고 묻는다. */

/* 목록을 디스크에서 다시 읽되 지금 열어둔 글은 그대로 둔다 */
const reloadKeepingPlace = async () => {
  const result = await window.si.listPoems()
  showFolderName(result.folder)
  dirs = result.dirs
  poems = result.poems.map((p) => ({ ...p, title: p.name }))
  favorites = new Set(result.favorites || [])
  if (!poems.some((p) => p.rel === activeRel)) {
    activeRel = poems.length ? poems[0].rel : null
  }
  selectedDir = activeRel ? parentOf(activeRel) : ''
  renderTree()
  showEditor()
}

const describeNewFolders = (names) => {
  if (!names.length) return ''
  if (names.length <= 5) return `\n새로 만들 폴더: ${names.join(', ')}`
  return `\n폴더 ${names.length}개를 새로 만들어요.`
}

const tidyByAuthor = async () => {
  await commitSave() /* 방금 친 저자 이름이 파일에 들어간 뒤에 정리한다 */
  try {
    const { moves, newFolders } = await window.si.tidyPlan()
    if (!moves.length) {
      alert('옮길 글이 없어요.\n저자 칸이 비어 있거나, 이미 저자 폴더에 들어 있습니다.')
      return
    }
    const ask = `글 ${moves.length}개를 저자 폴더로 옮길까요?${describeNewFolders(newFolders)}\n\n되돌릴 수 없어요.`
    if (!confirm(ask)) return

    const { moved, failed } = await window.si.tidyApply(moves)

    /* 옮겨진 글의 즐겨찾기 경로와 지금 열린 글의 경로를 따라 옮긴다 */
    const nextFavorites = new Set(favorites)
    let favoritesChanged = false
    moved.forEach(({ from, to }) => {
      if (activeRel === from) activeRel = to
      if (nextFavorites.delete(from)) {
        nextFavorites.add(to)
        favoritesChanged = true
      }
    })
    favorites = nextFavorites
    if (favoritesChanged) await window.si.saveFavorites([...favorites])
    moves.forEach((move) => expandTo(move.targetDir))

    await reloadKeepingPlace()
    alert(
      failed
        ? `${moved.length}개를 옮겼고 ${failed}개는 옮기지 못했어요.`
        : `${moved.length}개를 옮겼어요.`
    )
  } catch (error) {
    report(error)
  }
}

// ── 폴더 전환 메뉴 (옵시디언 보관함 방식) ──
const onFolderMenu = async () => {
  await commitSave()
  try {
    const choice = await window.si.folderMenu()
    if (!choice) return
    if (choice.choose) {
      const result = await window.si.chooseFolder()
      if (result) applyLoaded(result)
      return
    }
    applyLoaded(await window.si.switchFolder(choice.switch))
  } catch (error) {
    report(error)
  }
}

// ── 불러온 파일 목록을 화면 상태로 ──
const showFolderName = (folder) => {
  const name = folder.split('/').filter(Boolean).pop() || folder
  $('folderName').textContent = name
  folderEl.title = `글이 저장되는 곳: ${folder}\n클릭하면 다른 폴더로 바꿀 수 있어요.`
}

const applyLoaded = (result) => {
  showFolderName(result.folder)
  dirs = result.dirs
  poems = result.poems.map((p) => ({ ...p, title: p.name }))
  favorites = new Set(result.favorites || [])
  activeRel = poems.length ? poems[0].rel : null
  selectedDir = activeRel ? parentOf(activeRel) : ''
  const saved = localStorage.getItem(EXPANDED_KEY)
  expanded = saved ? new Set(JSON.parse(saved)) : new Set(dirs.map((d) => d.rel))
  if (activeRel) expandTo(parentOf(activeRel))
  renderTree()
  showEditor()
}

// ── 사이드바 접기/펼치기 (Ctrl/Cmd+B) ──
const applySidebar = (hidden) => {
  document.body.classList.toggle('no-sidebar', hidden)
}
applySidebar(localStorage.getItem(SIDEBAR_KEY) === 'hidden')

const toggleSidebar = () => {
  const hidden = !document.body.classList.contains('no-sidebar')
  applySidebar(hidden)
  localStorage.setItem(SIDEBAR_KEY, hidden ? 'hidden' : 'shown')
}

// ── 설정 창 (⌘,) ──
const settingsEl = $('settings')
const openSettings = () => settingsEl.classList.remove('hidden')
const closeSettings = () => settingsEl.classList.add('hidden')
$('settingsBtn').addEventListener('click', openSettings)
$('settingsClose').addEventListener('click', closeSettings)
settingsEl.addEventListener('click', (e) => {
  if (e.target === settingsEl) closeSettings()
})

document.addEventListener('keydown', (e) => {
  /* ⌘S로 사이드바를 접는다 — 이 앱은 수동 저장이 없어서 이 키가 비어 있다.
     preventDefault를 빠뜨리면 브라우저 기본 저장 대화상자가 뜬다. */
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
    e.preventDefault()
    toggleSidebar()
  }
  if ((e.ctrlKey || e.metaKey) && e.key === ',') {
    e.preventDefault()
    if (settingsEl.classList.contains('hidden')) openSettings()
    else closeSettings()
  }
  if (e.key === 'Escape') closeSettings()
})

// ── 테마 ──
const THEME_KEY = 'punctum.theme'
const themeEl = $('theme')

Object.entries(window.THEMES).forEach(([key, theme]) => {
  const option = document.createElement('option')
  option.value = key
  option.textContent = theme.name
  themeEl.appendChild(option)
})

const applyTheme = (key) => {
  const theme = window.THEMES[key] || window.THEMES.paper
  const root = document.documentElement
  Object.entries(theme.colors).forEach(([token, value]) => {
    root.style.setProperty(`--${token}`, value)
  })
  root.style.colorScheme = theme.scheme
}

const savedTheme = localStorage.getItem(THEME_KEY)
if (savedTheme && window.THEMES[savedTheme]) {
  themeEl.value = savedTheme
  applyTheme(savedTheme)
}
themeEl.addEventListener('change', () => {
  applyTheme(themeEl.value)
  localStorage.setItem(THEME_KEY, themeEl.value)
})

// ── 보기 도구: 글꼴 · 글자 크기 · 줄 간격 ──
const SIZE_KEY = 'siwrite.size'
const LINEH_KEY = 'siwrite.lineh'
const MIN_SIZE = 12
const MAX_SIZE = 32

/* 글꼴 설정은 글 내용(제목·저자·본문)에만 적용 — 인터페이스 글꼴은 고정 */
const applyFont = (stack) => {
  document.documentElement.style.setProperty('--content-font', stack)
}
const savedFont = localStorage.getItem(FONT_KEY)
if (savedFont) {
  fontEl.value = savedFont
  applyFont(savedFont)
}
fontEl.addEventListener('change', () => {
  applyFont(fontEl.value)
  localStorage.setItem(FONT_KEY, fontEl.value)
})

const applySize = (px) => {
  document.documentElement.style.setProperty('--body-size', px + 'px')
  $('sizeLabel').textContent = String(px)
}
let bodySize = parseInt(localStorage.getItem(SIZE_KEY), 10) || 18
applySize(bodySize)

const stepSize = (delta) => {
  bodySize = Math.min(MAX_SIZE, Math.max(MIN_SIZE, bodySize + delta))
  applySize(bodySize)
  localStorage.setItem(SIZE_KEY, String(bodySize))
}
$('sizeDown').addEventListener('click', () => stepSize(-1))
$('sizeUp').addEventListener('click', () => stepSize(1))

const linehEl = $('lineh')
const applyLineh = (value) => {
  document.documentElement.style.setProperty('--line-h', value)
}
const savedLineh = localStorage.getItem(LINEH_KEY)
if (savedLineh) {
  linehEl.value = savedLineh
  applyLineh(savedLineh)
}
linehEl.addEventListener('change', () => {
  applyLineh(linehEl.value)
  localStorage.setItem(LINEH_KEY, linehEl.value)
})

// ── 폴더의 파일이 밖에서 바뀐 경우 (Finder 등) 다시 읽기 ──
const refreshFromDisk = async () => {
  if (pendingSave || renamingDir) return
  try {
    const result = await window.si.listPoems()
    const editing = poems.find((p) => p.rel === activeRel)
    dirs = result.dirs
    poems = result.poems.map((p) => {
      const known = poems.find((k) => k.rel === p.rel)
      return { ...p, title: known ? known.title : p.name }
    })
    if (!poems.some((p) => p.rel === activeRel)) {
      activeRel = poems.length ? poems[0].rel : null
      showEditor()
    } else {
      const now = poems.find((p) => p.rel === activeRel)
      if (editing && now.body !== editing.body) showEditor()
    }
    renderTree()
  } catch {
    /* 포커스 새로고침 실패는 조용히 무시 */
  }
}

/* 맥의 자동 대치(스페이스 두 번 → 마침표 등)가 글에 끼어들지 않게 막는다 */
const blockAutoSubstitution = (el) => {
  el.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'insertReplacementText') e.preventDefault()
  })
}
blockAutoSubstitution(titleEl)
blockAutoSubstitution(authorEl)
blockAutoSubstitution(bodyEl)

// ── 이벤트 연결 ──
$('new').addEventListener('click', () => newPoem())
$('newFolder').addEventListener('click', () => newFolder())
$('tidy').addEventListener('click', () => tidyByAuthor())
$('more').addEventListener('click', async () => {
  if (!activeRel) return
  try {
    const action = await window.si.contextMenu({ type: 'editor', faved: favorites.has(activeRel) })
    if (action === 'favorite') toggleFavorite(activeRel)
    else if (action === 'delete') deletePoemByRel(activeRel)
  } catch (error) {
    report(error)
  }
})
$('favBtn').addEventListener('click', () => {
  if (activeRel) toggleFavorite(activeRel)
})
$('folder').addEventListener('click', onFolderMenu)
listEl.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  onContext('root', '')
})
/* 빈 곳을 클릭하면 폴더 선택이 풀려서, 새 글·새 폴더가 최상위에 만들어진다 */
listEl.addEventListener('click', (e) => {
  if (e.target !== listEl) return
  selectedDir = ''
  renderTree()
})
makeDropTarget(listEl, '') /* 빈 곳에 놓으면 맨 바깥(루트)으로 이동 */
/* 목록 밖으로 완전히 나갔을 때만 표시를 지운다 (안쪽을 지날 때는 그대로 둔다) */
listEl.addEventListener('dragleave', (e) => {
  if (!listEl.contains(e.relatedTarget)) clearDrop()
})
listEl.addEventListener('drop', clearDrop)
document.addEventListener('dragend', clearDrop)

/* 빈 곳을 누르면 여러 개 고르기를 푼다 */
listEl.addEventListener('click', (e) => {
  if (e.target === listEl) setPicked([])
})
/* 본문 마지막 줄 아래의 빈 공간을 클릭해도 이어서 쓸 수 있게 커서를 글 끝에 둔다 */
$('editorWrap').addEventListener('mousedown', (e) => {
  if (!activeRel) return
  if (e.target.closest('#title, #author, #body')) return
  if (e.clientY < bodyEl.getBoundingClientRect().bottom) return
  e.preventDefault()
  bodyEl.focus()
  const range = document.createRange()
  range.selectNodeContents(bodyEl)
  range.collapse(false)
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
})

/* 여러 줄짜리 글을 제목에 붙여넣으면 한 줄로 합친다 — 제목은 파일 이름이 된다 */
titleEl.addEventListener('paste', (e) => {
  e.preventDefault()
  const text = e.clipboardData
    .getData('text/plain')
    .replace(/\s*\n+\s*/g, ' ')
    .trim()
  document.execCommand('insertText', false, text)
})

titleEl.addEventListener('input', scheduleSave)
titleEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return
  e.preventDefault()
  if (e.isComposing) return /* 한글 조합을 끝내는 Enter — 이동하면 조합 글자가 새 칸에 떨어진다 */
  authorEl.focus() // 제목에서 Enter를 누르면 저자로 이동
})
authorEl.addEventListener('input', scheduleSave)
authorEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return
  e.preventDefault()
  if (e.isComposing) return /* 한글 조합을 끝내는 Enter — 이동하면 조합 글자가 새 칸에 떨어진다 */
  bodyEl.focus() // 저자에서 Enter를 눌러도 본문으로 이동
})
window.PoemEditor.init(bodyEl, scheduleSave)
window.addEventListener('focus', refreshFromDisk)
/* 다른 앱으로 넘어가는 순간, 기다리지 않고 바로 저장한다 */
window.addEventListener('blur', () => { commitSave() })
/* 창을 닫을 때 아직 저장 안 된 입력을 마저 저장한다 — 저장이 끝나야 창이 닫힌다 */
window.si.onFlush(async () => {
  try {
    await commitSave()
  } finally {
    window.si.flushed()
  }
})
window.si.onNewPoem(() => newPoem())
window.si.onTidy(() => tidyByAuthor())

// ── 시작 ──
window.si.listPoems()
  .then(applyLoaded)
  .catch(report)

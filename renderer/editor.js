'use strict'

/* 본문 편집기. 한 줄(행) = 한 <div>로 관리한다. */
window.PoemEditor = (() => {
  const INDENT = '    '
  const MARKER = '\uE000'

  let el = null
  let notify = () => {}
  let composing = false

  const lines = () => [...el.children]

  /* ── 기울임은 파일에 *별표*로 남는다 ──
     텍스트 파일에는 서식을 담을 자리가 없으므로, 기울인 구간만 별표로 감싼다.
     한 줄 안에서 짝이 맞고 안쪽이 비어 있지 않은 *…*만 기울임으로 읽는다. */
  const ITALIC = /\*([^*\n]+)\*/g
  const isItalicTag = (node) =>
    node.nodeType === Node.ELEMENT_NODE && (node.tagName === 'EM' || node.tagName === 'I')

  const fillLine = (div, line) => {
    ITALIC.lastIndex = 0
    let at = 0
    let m
    while ((m = ITALIC.exec(line))) {
      if (m.index > at) div.appendChild(document.createTextNode(line.slice(at, m.index)))
      const em = document.createElement('em')
      em.textContent = m[1]
      div.appendChild(em)
      at = m.index + m[0].length
    }
    if (at < line.length) div.appendChild(document.createTextNode(line.slice(at)))
  }

  const lineText = (div) =>
    [...div.childNodes]
      .map((n) => (isItalicTag(n) ? (n.textContent ? `*${n.textContent}*` : '') : n.textContent))
      .join('')

  const setText = (text) => {
    el.innerHTML = ''
    if (text) {
      const frag = document.createDocumentFragment()
      text.split('\n').forEach((line) => {
        const div = document.createElement('div')
        if (line) fillLine(div, line)
        else div.appendChild(document.createElement('br'))
        frag.appendChild(div)
      })
      el.appendChild(frag)
    }
  }

  const getText = () => {
    if (!el.children.length) return el.textContent
    return lines().map(lineText).join('\n')
  }

  /* ── 커서 위치를 글자 수 기준 절대 위치로 저장/복원 ── */
  const currentLine = () => {
    const sel = window.getSelection()
    if (!sel.rangeCount) return null
    const node = sel.getRangeAt(0).startContainer
    const host = node.nodeType === Node.TEXT_NODE ? node.parentElement : node
    if (!host || host === el || !el.contains(host)) return null
    return host.closest('#body > div')
  }

  const setCaret = (offset) => {
    const sel = window.getSelection()
    const range = document.createRange()
    let remaining = offset
    for (const div of lines()) {
      const len = div.textContent.length
      if (remaining <= len) {
        /* 한 줄 안에 기울임 태그가 섞여 있을 수 있으므로 글자 노드를 훑어 내려간다 */
        const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT)
        let left = remaining
        let node
        let placed = false
        while ((node = walker.nextNode())) {
          if (left <= node.length) {
            range.setStart(node, left)
            placed = true
            break
          }
          left -= node.length
        }
        if (!placed) range.setStart(div, 0)
        range.collapse(true)
        sel.removeAllRanges()
        sel.addRange(range)
        return
      }
      remaining -= len + 1
    }
    range.selectNodeContents(el)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  }

  /* ── 붙여넣기 등으로 줄 구조가 깨지면 커서를 지키며 다시 세운다 ── */
  const isBroken = () =>
    [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE) ||
    lines().some(
      (d) => d.tagName !== 'DIV' || d.querySelector('div') || (d.querySelector('br') && d.textContent.length)
    )

  const rebuild = () => {
    const sel = window.getSelection()
    if (sel.rangeCount && el.contains(sel.getRangeAt(0).startContainer)) {
      const range = sel.getRangeAt(0)
      range.collapse(true)
      range.insertNode(document.createTextNode(MARKER))
    }
    const raw = getText().replace(/\r/g, '')
    const offset = raw.indexOf(MARKER)
    setText(raw.replace(MARKER, ''))
    if (offset >= 0) setCaret(offset)
  }

  /* ── Tab: 들여쓰기 / Shift+Tab: 내어쓰기 ── */
  const dedent = () => {
    const line = currentLine()
    if (!line) return
    const lead = (line.textContent.match(/^ {1,4}/) || [null])[0]
    const textNode = line.firstChild
    if (!lead || !textNode || textNode.nodeType !== Node.TEXT_NODE) return
    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, lead.length)
    sel.removeAllRanges()
    sel.addRange(range)
    document.execCommand('delete')
  }

  /* ── ⌘I: 고른 구간을 기울인다 (다시 누르면 풀린다) ──
     굵게·밑줄은 여전히 막는다. 기울임만 예외로, 파일에는 *별표*로 남는다. */
  const toggleItalic = () => {
    const sel = window.getSelection()
    if (!sel.rangeCount || sel.isCollapsed) return /* 고른 글자가 없으면 아무 일도 안 한다 */
    if (!el.contains(sel.getRangeAt(0).commonAncestorContainer)) return
    document.execCommand('styleWithCSS', false, false) /* 태그로 남기고 style 속성은 쓰지 않는다 */
    document.execCommand('italic')
    notify()
  }

  const onKeydown = (e) => {
    /* 굵게·밑줄 서식 단축키 차단 — 본문은 글자와 기울임만 담는다 */
    if ((e.metaKey || e.ctrlKey) && ['KeyB', 'KeyU'].includes(e.code)) {
      e.preventDefault()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyI') {
      e.preventDefault()
      if (!e.isComposing) toggleItalic()
      return
    }
    if (e.key !== 'Tab') return
    e.preventDefault()
    if (e.isComposing) return /* 한글 조합 중의 Tab은 무시 */
    if (e.shiftKey) dedent()
    else document.execCommand('insertText', false, INDENT)
  }

  /* 아주 긴 글(책 필사 분량)을 브라우저 기본 방식으로 붙여넣으면 수 초씩 걸린다.
     긴 붙여넣기는 줄 구조를 직접 만들어 즉시 넣는다 (이 경우 되돌리기는 안 된다). */
  const BIG_PASTE = 2000

  const insertLargeText = (text) => {
    const sel = window.getSelection()
    if (sel.rangeCount && !sel.isCollapsed) document.execCommand('delete')
    if (!sel.rangeCount) return
    const range = sel.getRangeAt(0)
    range.collapse(true)
    range.insertNode(document.createTextNode(MARKER))
    const raw = getText().replace(/\r/g, '')
    const offset = raw.indexOf(MARKER)
    const clean = raw.replace(MARKER, '')
    const at = offset < 0 ? clean.length : offset
    setText(clean.slice(0, at) + text + clean.slice(at))
    setCaret(at + text.length)
    followCaret()
    notify()
  }

  const onPaste = (e) => {
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain').replace(/\r/g, '')
    if (text.length > BIG_PASTE) insertLargeText(text)
    else document.execCommand('insertText', false, text)
  }

  /* ── 쓰는 동안 커서가 화면 바닥에 붙지 않도록 아래 여백을 확보한다 ──
     브라우저 기본 동작은 커서가 "보이기만 하면" 스크롤을 멈추기 때문에
     글을 이어 쓰면 커서가 화면 맨 밑에 붙는다. 입력할 때마다
     커서 아래로 최소한의 숨 쉴 공간을 남기며 따라 내려간다. */
  const BOTTOM_GAP = 120

  const scrollParent = () => {
    let parent = el.parentElement
    while (parent && parent !== document.body) {
      if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
      parent = parent.parentElement
    }
    return null
  }

  const caretRect = () => {
    const sel = window.getSelection()
    if (!sel.rangeCount) return null
    const range = sel.getRangeAt(0)
    if (!el.contains(range.startContainer)) return null
    const rects = range.getClientRects()
    if (rects.length) return rects[rects.length - 1]
    /* 빈 줄에서는 커서 사각형이 안 나오므로 그 줄 div의 사각형을 쓴다 */
    const node = range.startContainer
    const host = node.nodeType === Node.TEXT_NODE ? node.parentElement : node
    return host && host !== el ? host.getBoundingClientRect() : null
  }

  const followCaret = () => {
    const wrap = scrollParent()
    const rect = caretRect()
    if (!wrap || !rect) return
    const view = wrap.getBoundingClientRect()
    const gap = Math.min(BOTTOM_GAP, Math.floor(wrap.clientHeight / 3))
    if (rect.bottom > view.bottom - gap) {
      wrap.scrollTop += rect.bottom - (view.bottom - gap)
    } else if (rect.top < view.top + 8) {
      wrap.scrollTop -= view.top + 8 - rect.top
    }
  }

  /* ── 전체 선택 후 삭제하면 빈 줄 찌꺼기가 남아 안내문이 다시 안 보인다 ──
     글자가 전부 지워지는 삭제였다면 편집기를 완전히 비워 안내문을 되살린다 */
  let wipedAll = false

  const onBeforeInput = (e) => {
    if (!e.inputType || !e.inputType.startsWith('delete')) return
    const sel = window.getSelection()
    if (!sel.rangeCount || sel.isCollapsed) return
    wipedAll = sel.toString().replace(/\n/g, '') === el.innerText.replace(/\n/g, '')
  }

  const cleanupEmpty = () => {
    if (el.textContent) {
      wipedAll = false
      return
    }
    /* 남은 게 빈 줄 하나뿐이거나, 방금 전체 삭제였다면 완전히 비운다 */
    if (wipedAll || el.childNodes.length <= 1) el.innerHTML = ''
    wipedAll = false
  }

  const onInput = () => {
    if (composing) {
      followCaret() /* 한글 조합 중에도 화면은 커서를 따라간다 */
      notify()
      return
    }
    if (isBroken()) rebuild()
    cleanupEmpty()
    followCaret()
    notify()
  }

  /* 화살표·페이지 이동으로 커서가 화면 가장자리에 닿을 때도 여백 유지 */
  const NAV_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']
  const onKeyup = (e) => {
    if (e.isComposing) return
    if (NAV_KEYS.includes(e.key)) followCaret()
  }

  const init = (target, onChange) => {
    el = target
    notify = onChange
    el.addEventListener('keydown', onKeydown)
    el.addEventListener('keyup', onKeyup)
    el.addEventListener('paste', onPaste)
    el.addEventListener('beforeinput', onBeforeInput)
    el.addEventListener('input', onInput)
    el.addEventListener('compositionstart', () => { composing = true })
    el.addEventListener('compositionend', () => {
      composing = false
      onInput()
    })
  }

  /* 커서가 글 전체에서 몇 번째 글자에 있는지 (하단 상태 줄의 % 계산용) */
  const caretOffset = () => {
    const sel = window.getSelection()
    if (!sel.rangeCount) return null
    const range = sel.getRangeAt(0)
    if (!el.contains(range.endContainer)) return null
    let offset = 0
    for (const div of lines()) {
      if (div.contains(range.endContainer)) {
        const inLine = range.cloneRange()
        inLine.selectNodeContents(div)
        inLine.setEnd(range.endContainer, range.endOffset)
        return offset + inLine.toString().length
      }
      offset += div.textContent.length + 1
    }
    return Math.max(0, offset - 1)
  }

  return { init, setText, getText, caretOffset }
})()

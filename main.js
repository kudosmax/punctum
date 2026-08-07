'use strict'

const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron')
const path = require('node:path')
const store = require('./lib/poem-store')

const createWindow = () => {
  const win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#faf8f3',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))

  /* 창을 닫을 때: 아직 저장 안 된 입력을 화면 쪽에서 마저 저장한 뒤 닫는다.
     응답이 1초 안에 없으면 그냥 닫는다 (화면이 굳었을 때 못 닫는 사고 방지). */
  let flushed = false
  win.on('close', (event) => {
    if (flushed) return
    event.preventDefault()
    const finish = () => {
      if (flushed) return
      flushed = true
      ipcMain.removeListener('app:flushed', finish)
      if (!win.isDestroyed()) win.destroy()
    }
    ipcMain.once('app:flushed', finish)
    setTimeout(finish, 1000)
    win.webContents.send('app:flush')
  })
  return win
}

/* 메뉴는 특정 창을 붙잡지 않는다 — 창을 닫았다 다시 열면 옛 창은 사라지고 없다 */
const anyWindow = () =>
  BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null

const buildMenu = () => {
  const template = [
    { role: 'appMenu' },
    {
      label: '파일',
      submenu: [
        {
          label: '새 글',
          accelerator: 'CmdOrCtrl+N',
          click: () => {
            const win = anyWindow()
            if (win) win.webContents.send('menu:new-poem')
          }
        },
        {
          label: '저자별로 정리',
          click: () => {
            const win = anyWindow()
            if (win) win.webContents.send('menu:tidy')
          }
        },
        { type: 'separator' },
        {
          label: '글 폴더 Finder에서 열기',
          click: async () => {
            const folder = await store.getFolder()
            shell.openPath(folder)
          }
        }
      ]
    },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

const handle = (channel, fn) => {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      const data = await fn(...args)
      return { ok: true, data }
    } catch (error) {
      console.error(`${channel} 실패:`, error)
      return { ok: false, error: '작업에 실패했습니다. 폴더 권한을 확인해주세요.' }
    }
  })
}

handle('poems:list', () => store.listPoems())
handle('poems:create', (dir) => store.createPoem(dir))
handle('poems:save', (rel, title, body) => store.savePoem(rel, title, body))
handle('poems:delete', (rel) => store.deletePoem(rel))
handle('poems:move', (rel, targetDir) => store.movePoem(rel, targetDir))
handle('favorites:save', (rels) => store.saveFavorites(rels))
handle('folders:move', (rel, targetDir) => store.moveFolder(rel, targetDir))
handle('folders:create', (parent) => store.createFolder(parent))
handle('folders:rename', (rel, newName) => store.renameFolder(rel, newName))
handle('folders:delete', (rel) => store.deleteFolder(rel))
handle('poems:tidy-plan', () => store.tidyPlan())
handle('poems:tidy-apply', (moves) => store.tidyApply(moves))

/* 사이드바 오른쪽 클릭 메뉴 — 고른 항목의 동작 이름을 돌려준다 */
handle('menu:context', (target) => new Promise((resolve) => {
  const pick = (action) => () => resolve(action)
  const templates = {
    folder: [
      { label: '이 폴더에 새 글', click: pick('new-poem') },
      { label: '이 폴더에 새 폴더', click: pick('new-folder') },
      { label: '이름 바꾸기', click: pick('rename') },
      { type: 'separator' },
      { label: '폴더 삭제', click: pick('delete') }
    ],
    poem: [
      { label: target.faved ? '즐겨찾기 해제' : '즐겨찾기에 추가', click: pick('favorite') },
      { type: 'separator' },
      { label: '삭제', click: pick('delete') }
    ],
    editor: [
      { label: target.faved ? '즐겨찾기 해제' : '즐겨찾기에 추가', click: pick('favorite') },
      { type: 'separator' },
      { label: '삭제', click: pick('delete') }
    ],
    root: [
      { label: '새 글', click: pick('new-poem') },
      { label: '새 폴더', click: pick('new-folder') },
      { type: 'separator' },
      { label: '저자별로 정리', click: pick('tidy') }
    ]
  }
  const menu = Menu.buildFromTemplate(templates[target.type] || templates.root)
  menu.popup({ callback: () => setImmediate(() => resolve(null)) })
}))

/* 사이드바 아래 폴더 이름을 누르면 뜨는 전환 메뉴 (옵시디언 보관함 방식) */
handle('folder:menu', async () => {
  const { current, list } = await store.knownFolders()
  return new Promise((resolve) => {
    const items = list.map((folder) => ({
      label: path.basename(folder) || folder,
      type: 'checkbox',
      checked: folder === current,
      click: () => resolve({ switch: folder })
    }))
    items.push(
      { type: 'separator' },
      { label: '다른 폴더 선택…', click: () => resolve({ choose: true }) }
    )
    Menu.buildFromTemplate(items).popup({
      callback: () => setImmediate(() => resolve(null))
    })
  })
})

handle('folder:switch', async (folder) => {
  await store.setFolder(folder)
  return store.listPoems()
})

handle('folder:choose', async () => {
  const result = await dialog.showOpenDialog({
    title: '글을 저장할 폴더 선택',
    properties: ['openDirectory', 'createDirectory']
  })
  if (result.canceled || !result.filePaths.length) return null
  await store.setFolder(result.filePaths[0])
  return store.listPoems()
})

app.whenReady().then(async () => {
  await store.migrateLegacySettings()
  createWindow()
  buildMenu()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

'use strict'

/* tools/icon.html을 1024px 이미지로 찍어 icon-1024.png로 저장한다.
   실행: npx electron tools/make-icon.js */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      show: false,
      width: 1024,
      height: 1024,
      frame: false,
      transparent: true,
      webPreferences: { offscreen: true }
    })
    await win.loadFile(path.join(__dirname, 'icon.html'))
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)')
    await new Promise((resolve) => setTimeout(resolve, 800))
    const image = await win.webContents.capturePage()
    await fs.writeFile(path.join(__dirname, 'icon-1024.png'), image.toPNG())
    process.stdout.write('icon-1024.png saved\n')
  } catch (error) {
    console.error('아이콘 생성 실패:', error)
    process.exitCode = 1
  } finally {
    app.quit()
  }
})

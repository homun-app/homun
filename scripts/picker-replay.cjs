// Run only in a disposable Electron profile, through the offline replay test.
const { app, BrowserWindow, protocol } = require('electron')
const { join } = require('node:path')
if (!process.send || !process.env.SANDBOT_TEST_TMP_BASE) throw Error('Missing isolated replay harness')
app.setPath('userData', join(process.env.SANDBOT_TEST_TMP_BASE, 'picker-replay-' + process.pid))
app.dock?.hide()
app.whenReady().then(async () => {
  let html = ''
  // Every address is answered here: nothing reaches the network
  protocol.handle('https', () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  process.on('message', async command => {
    if (command === 'quit') return app.quit()
    html = command.html
    await page.loadURL(command.url)
    process.send({ proven: await page.webContents.executeJavaScript('(' + command.probe + ")(document.querySelector('#it'))") })
  })
  process.send('ready')
})
process.on('disconnect', () => app.quit())

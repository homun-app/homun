// Run only in a disposable Electron profile, through the offline replay test.
const { app, BrowserWindow } = require('electron')
const { join } = require('node:path')
if (!process.send || !process.env.SANDBOT_TEST_TMP_BASE) throw Error('Missing isolated replay harness')
app.setPath('userData', join(process.env.SANDBOT_TEST_TMP_BASE, 'browser-replay-' + process.pid))
app.dock?.hide()
const html = `<button id="e1">Export CSV</button><script>
const receipts = []
document.addEventListener('click', e => {
  if (e.target.id === 'e2') receipts.push('sku,qty\\nA,2\\n')
  else receipts.push('unexpected click')
})
function step({ replace, click }) {
  if (replace) document.querySelector('button').outerHTML = '<button id="e2">Export CSV</button><button id="e3">Submit order</button>'
  if (click) document.getElementById(click).click()
  return { receipts, snapshot: Array.from(document.querySelectorAll('button'),
    b => '- button "' + b.innerText + '" [ref=' + b.id + ']').join('\\n') }
}
</script>`
app.whenReady().then(async () => {
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  await page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  process.on('message', async command => {
    if (command === 'quit') return app.quit()
    process.send(await page.webContents.executeJavaScript('step(' + JSON.stringify(command) + ')'))
  })
  process.send('ready')
})
process.on('disconnect', () => app.quit())

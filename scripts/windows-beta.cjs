// Disposable Windows packaging trial only. Keep the release app ID, updater,
// certificates and Mac-specific hooks out of the preview.
const { build } = require('../package.json')
module.exports = {
  appId: 'app.homun.desktop.preview',
  productName: 'Homun',
  artifactName: 'Homun-preview-${arch}.${ext}',
  directories: { output: 'dist-preview', buildResources: 'build' },
  publish: null,
  files: build.files,
  asar: true,
  asarUnpack: build.asarUnpack,
  electronFuses: {
    runAsNode: false,
    enableNodeCliInspectArguments: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableCookieEncryption: true,
    onlyLoadAppFromAsar: true,
    enableEmbeddedAsarIntegrityValidation: true
  },
  extraResources: [
    { from: require('node:path').join(process.env.RUNNER_TEMP, 'llama-x64'), to: 'vendor/llama' },
    { from: 'vendor', to: 'vendor', filter: ['*.wasm'] },
    { from: 'engine-src/crates/engramma-node', to: 'vendor/engramma', filter: ['index.js', 'engramma.win32-x64-msvc.node'] },
    { from: 'resources/box', to: 'box' }
  ],
  win: { target: ['nsis'], icon: 'build/icon.png' },
  nsis: {
    oneClick: false, perMachine: false, allowElevation: false,
    allowToChangeInstallationDirectory: true, runAfterFinish: false,
    createDesktopShortcut: false, createStartMenuShortcut: false
  }
}

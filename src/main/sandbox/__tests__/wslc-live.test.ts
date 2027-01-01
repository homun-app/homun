// The bots' computer on a real Windows, through the code of the app. It runs only where HOMUN_WSLC_LIVE is set: a
// disposable machine, because it builds the image, creates volumes and removes them. One journey, in order.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TEST_TMP_BASE } from '../../../test-tmp'

const live = process.env.HOMUN_WSLC_LIVE === '1'
const minutes = (n: number): number => n * 60_000

describe.runIf(live)('the bots\' computer on the Linux containers of Windows', () => {
  let box: typeof import('../index')
  let engines: typeof import('../engine')
  let argv: typeof import('../docker-argv')
  let store: typeof import('../../store/db')
  let dir = ''
  const bot = 'agent_live'
  const sh = async (command: string) => {
    const r = await box.execCommand(bot, command, { timeoutMs: minutes(2) })
    return { ...r, out: r.stdout.trim() }
  }
  const engine = async (words: string[]) => box.runDockerArgv(words, { timeoutMs: minutes(2) })

  beforeAll(async () => {
    if (!process.env.SANDBOT_TEST_BOX_PREFIX) throw new Error('SANDBOT_TEST_BOX_PREFIX is required: never the names of a real bot')
    dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-wslc-live-'))
    store = await import('../../store/db')
    store.setDataDir(dir)
    store.db()
    store.setSetting('sandbox.mode', 'box')
    box = await import('../index')
    engines = await import('../engine')
    argv = await import('../docker-argv')
    box.allowRealDockerForTests()
  })

  afterAll(async () => {
    await engine(argv.dockerBoxRmArgv(argv.BOX_CONTAINER)).catch(() => undefined)
    for (const volume of [argv.BOX_VOLUME, argv.PLUGINS_VOLUME, argv.BROWSER_VOLUME]) await engine(['volume', 'rm', volume]).catch(() => undefined)
    store.db().close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('is chosen without being asked', async () => {
    const { facts, chosen } = await engines.refreshAutoEngine()
    console.log(JSON.stringify(facts))
    expect(chosen).toBe('wslc')
  })

  it('builds the image', async () => {
    expect(await box.ensureBoxImage(engines.wslcEngine)).toBe(true)
  }, minutes(40))

  it('starts, and a command runs as the bot in its home', async () => {
    const r = await sh('id -u; pwd; uname -s; cat /proc/1/cmdline | tr "\\0" " "')
    expect(r.stderr).toBe('')
    expect(r.out).toMatch(/^1000\n\/box\/home\/agent_live\nLinux\n/)
  }, minutes(10))

  it('keeps its protections, in the box and in every command', async () => {
    const status = (await sh('cat /proc/self/status; echo ---; cat /proc/1/status')).out
    expect(status.match(/^NoNewPrivs:\s*1$/gm)).toHaveLength(2)
    expect(status.match(/^CapEff:\s*0+$/gm)).toHaveLength(2)
    expect(status.match(/^CapBnd:\s*0+$/gm)).toHaveLength(2)
    // who leaves the limit out of a command leaves it out of everything a bot starts
    expect((await sh('grep processes /proc/self/limits')).out).toMatch(new RegExp(`^Max processes\\s+${box.boxLimits().pids}\\s+${box.boxLimits().pids}\\s`))
    expect(Number((await sh('cat /sys/fs/cgroup/memory.max')).out)).toBeLessThanOrEqual(4 * 1024 ** 3)
    expect((await sh('touch /plugins/x 2>&1; ls /mnt /mnt/c 2>&1')).out).not.toMatch(/Windows|Users/)
    expect((await sh('touch /plugins/x')).exitCode).not.toBe(0)
  }, minutes(3))

  it('passes files and bytes without changing them', async () => {
    await box.writeFileInBox(bot, 'notes/città.md', 'uno\ndue\r\nè 🦆\n')
    expect(await box.readFileInBox(bot, 'notes/città.md')).toBe('uno\ndue\r\nè 🦆\n')
    const bytes = randomBytes(3_000_000)
    const from = join(dir, 'from.bin')
    const back = join(dir, 'back.bin')
    writeFileSync(from, bytes)
    await box.copyMacIntoBox(bot, from, '/box/workspace/x.bin')
    await box.copyBoxOntoMac(bot, '/box/workspace/x.bin', back)
    expect(readFileSync(back).equals(bytes)).toBe(true)
    await expect(box.readFileInBox(bot, 'a\\b')).rejects.toThrow('Linux')
  }, minutes(5))

  it('collects the processes left behind and stops a command that lasts too long', async () => {
    await sh('for i in 1 2 3; do (sleep 0.3 &) ; done; sleep 2')
    expect((await sh('cat /proc/[0-9]*/stat 2>/dev/null | grep -c ") Z "')).out).toBe('0')
    const started = Date.now()
    await box.execCommand(bot, 'sleep 60', { timeoutMs: 3_000 })
    expect(Date.now() - started).toBeLessThan(30_000)
  }, minutes(3))

  it('copies a plugin into its own volume, read only for the bot', async () => {
    const local = join(dir, 'one')
    mkdirSync(local)
    writeFileSync(join(local, 'run.js'), 'ok')
    const image = box.boxImage()
    const helper = `${process.env.SANDBOT_TEST_BOX_PREFIX}-helper`
    for (const words of [
      argv.dockerPluginCopyCreateArgv(helper, image), argv.dockerPluginsMkdirArgv(image, '/plugins/market'),
      argv.dockerPluginCpArgv(local, helper, '/plugins/market/one'), argv.dockerPluginsChownArgv(image, '/plugins/market/one'),
      argv.dockerPluginsRmHelperArgv(helper)
    ]) {
      const r = await engine(words)
      expect(r.exitCode, `${words.join(' ')}: ${r.stderr}`).toBe(0)
    }
    expect((await sh('cat /plugins/market/one/run.js')).out).toBe('ok')
    expect((await sh('echo no > /plugins/market/one/run.js')).exitCode).not.toBe(0)
  }, minutes(5))

  it('the browser, a terminal, a server and a command in the background are all protected, and the browser opens a page through the proxy of the app on this PC', async () => {
    const asked: string[] = []
    const proxy = createServer((req, res) => {
      asked.push(req.url ?? '')
      res.setHeader('content-type', 'text/html')
      res.end('<title>Homun sees this</title><h1>hello</h1>')
    })
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    const wslc = engines.wslcEngine
    const client = new Client({ name: 'homun-live', version: '1' })
    try {
      await client.connect(new StdioClientTransport({
        command: wslc.command(), args: wslc.argv.browserMcp(bot, (proxy.address() as AddressInfo).port), env: wslc.childEnv(process.env)
      }), { timeout: minutes(2) })
      const page = await client.callTool({ name: 'browser_navigate', arguments: { url: 'http://homun-probe.test/' } }, undefined, { timeout: minutes(2) })
      expect(JSON.stringify(page)).toContain('Homun sees this')
      expect(asked.some((url) => url.includes('homun-probe.test'))).toBe(true)

      const home = argv.boxHomePath(bot)
      const started = Date.now()
      const aside = await engine(wslc.argv.execBackground(argv.BOX_CONTAINER, 'exec sleep 301', { workdir: home }, { log: `${home}/b.log`, exit: `${home}/b.exit`, pid: `${home}/b.pid` }))
      expect(aside.exitCode).toBe(0)
      expect(Date.now() - started).toBeLessThan(20_000)
      const open = [wslc.argv.terminal(bot), wslc.argv.stdioMcp({ workdir: home, command: 'sleep', args: ['302'] })]
        .map((words) => spawn(wslc.command(), words, { env: wslc.childEnv(process.env), stdio: ['pipe', 'ignore', 'ignore'] }))
      try {
        await new Promise((resolve) => setTimeout(resolve, 5_000))
        // every process of the box, the children of the browser too: user, privileges, limit, command
        const list = (await sh('for p in /proc/[0-9]*; do [ -r $p/status ] && echo "$(awk \'/^Uid/{u=$2} /^NoNewPrivs/{n=$2} END{print u, n}\' $p/status) $(awk \'/^Max processes/{print $3}\' $p/limits) $(tr "\\0" " " < $p/cmdline | cut -c1-120)"; done 2>/dev/null')).out.split('\n')
          .filter((line) => /^\d+ \d/.test(line))
        console.log(list.join('\n'))
        for (const part of ['sleep 301', 'sleep 302', 'bash -l', 'chrom', 'playwright-mcp']) expect(list.some((line) => line.includes(part)), part).toBe(true)
        expect(list.filter((line) => !/^\d+ 1 /.test(line))).toEqual([])
        expect(list.filter((line) => line.split(' ')[2] !== String(box.boxLimits().pids))).toEqual([])
      } finally {
        for (const child of open) child.kill()
        await sh('pkill -f "sleep 30[12]"')
      }
    } finally {
      await client.close().catch(() => undefined)
      proxy.close()
    }
  }, minutes(6))

  it('a bot at the limit of processes stops there, and leaves the browser free', async () => {
    const limit = box.boxLimits().pids
    const fill = sh(`python3 -c "
import os, signal, time
pids = []
try:
    while len(pids) < ${limit * 2}:
        pid = os.fork()
        if pid == 0:
            time.sleep(60)
            os._exit(0)
        pids.append(pid)
except OSError:
    pass
open('full', 'w').write(str(len(pids)))
time.sleep(20)
for pid in pids: os.kill(pid, signal.SIGKILL)
for pid in pids: os.waitpid(pid, 0)
print(len(pids))
"`)
    await new Promise((resolve) => setTimeout(resolve, 15_000))
    // asked of the engine alone: the app first checks the box as the user of the bots, who has no process left
    const browser = await box.runDockerRaw(['exec', '-u', argv.BROWSER_USER, argv.BOX_CONTAINER, 'sh', '-c', 'id -u; sleep 0.1 & wait'], { timeoutMs: minutes(1) })
    console.log(JSON.stringify(browser))
    expect(browser).toMatchObject({ exitCode: 0, stdout: expect.stringContaining('1001') })
    // another bot has the same user, as with Docker: it is told to wait, and the box stays the same one
    const id = async () => (await box.runDockerRaw(['inspect', argv.BOX_CONTAINER])).stdout.match(/"Id":\s*"(\w+)"/)?.[1]
    const before = await id()
    await expect(box.execCommand('agent_other', 'echo ok', { timeoutMs: minutes(1) })).rejects.toThrow('too many are running')
    await fill
    expect((await box.execCommand('agent_other', 'echo ok', { timeoutMs: minutes(1) })).stdout.trim()).toBe('ok')
    expect(before !== undefined && await id() === before).toBe(true)
    const started = Number((await sh('cat full')).out)
    expect(started).toBeGreaterThan(limit / 2)
    expect(started).toBeLessThanOrEqual(limit)
  }, minutes(4))

  it('finds its files again after it was stopped', async () => {
    expect(await engine(argv.dockerStopArgv(argv.BOX_CONTAINER))).toMatchObject({ exitCode: 0 })
    expect((await sh('cat notes/città.md | head -1')).out).toBe('uno')
  }, minutes(5))

  it('without a network reaches nothing, and keeps the files', async () => {
    const id = async () => (await engine(['inspect', argv.BOX_CONTAINER])).stdout.match(/"Id":\s*"(\w+)"/)?.[1]
    const before = await id()
    store.setSetting('sandbox.network', 'none')
    expect((await sh('cat notes/città.md | head -1')).out).toBe('uno')
    const after = await id()
    expect(after && before && after !== before).toBe(true)
    expect((await sh('ls /sys/class/net')).out).toBe('lo')
    expect((await sh('getent hosts host.wslc.internal && curl -sm 5 http://host.wslc.internal')).exitCode).not.toBe(0)
    expect((await sh('python3 -c "import socket; socket.create_connection((\'1.1.1.1\', 53), 5)"')).exitCode).not.toBe(0)
  }, minutes(5))
})

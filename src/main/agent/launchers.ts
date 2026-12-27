// Programs whose arguments name another program to start: a permission on their name says nothing
// about what will run, and a block on a command looks past them. One list for both.
export const LAUNCHERS: ReadonlySet<string> = new Set([
  'env', 'sudo', 'doas', 'nohup', 'nice', 'ionice', 'timeout', 'time', 'watch', 'command', 'builtin', 'exec', 'xargs', 'parallel',
  'chroot', 'stdbuf', 'unbuffer', 'script', 'caffeinate', 'setsid', 'busybox', 'arch', 'xcrun', 'flock', 'taskset', 'strace',
  'coproc', 'noglob', 'nocorrect', 'runuser', 'setpriv', 'pkexec', 'unshare', 'nsenter', 'prlimit', 'chrt', 'numactl', 'ltrace', 'systemd-run',
  'fakeroot', 'faketime', 'entr', 'rlwrap', 'gosu', 'su-exec', 'tini', 'dumb-init', 'xvfb-run', 'dbus-run-session',
  'genv', 'gnice', 'gnohup', 'gstdbuf', 'gtime', 'gtimeout', 'gxargs'
])
/** These take one argument of their own before the program. */
export const LAUNCHERS_WITH_ARGUMENT: ReadonlySet<string> = new Set(['chroot', 'script', 'flock', 'taskset'])
/**
 * The one-letter options of each that take the next word as their value. Without an entry, and for the
 * long options, the word after an option may be its value or the program: both are looked at.
 */
export const VALUE_FLAGS: Readonly<Record<string, string>> = {
  env: 'uCP', sudo: 'ugpCrtTUDRh', doas: 'uC', nohup: '', nice: 'n', ionice: 'cnpPu', timeout: 'sk', time: 'fo', watch: 'nq', command: '', builtin: '', exec: 'a',
  xargs: 'IJLnPRSsEad', stdbuf: 'ioe', caffeinate: 'tw', setsid: '', busybox: '', git: 'Cc'
}

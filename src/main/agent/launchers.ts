// Programs whose arguments name another program to start: a permission on their name says nothing
// about what will run, and a block on a command looks past them. One list for both.
export const LAUNCHERS: ReadonlySet<string> = new Set([
  'env', 'sudo', 'doas', 'nohup', 'nice', 'ionice', 'timeout', 'time', 'watch', 'command', 'builtin', 'exec', 'xargs', 'parallel',
  'chroot', 'stdbuf', 'unbuffer', 'script', 'caffeinate', 'setsid', 'busybox', 'arch', 'xcrun', 'flock', 'taskset', 'strace',
  'genv', 'gnice', 'gnohup', 'gstdbuf', 'gtime', 'gtimeout', 'gxargs'
])
/** These take one argument of their own before the program. */
export const LAUNCHERS_WITH_ARGUMENT: ReadonlySet<string> = new Set(['chroot', 'script', 'flock', 'taskset'])

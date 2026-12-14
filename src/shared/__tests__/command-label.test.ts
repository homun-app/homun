// C2 (fase comandi leggibili): test della funzione pura commandLabel
// con i 5 comandi obbligatori della cattura di Fabio e i casi limite.
import { describe, expect, it } from 'vitest'
import { commandLabel, COMMAND_LABEL_MAX_CHARS } from '../command-label'

describe('C2: commandLabel — i 5 comandi obbligatori della cattura di Fabio', () => {
  it('1. ls ~/subagents 2>/dev/null; ls /box/workspace/ricettario', () => {
    expect(commandLabel('ls ~/subagents 2>/dev/null; ls /box/workspace/ricettario')).toBe('ls · subagents')
  })

  it('2. curl -sv -m 30 -o /tmp/img1.webp "https://cdn-images.subito.it/…"', () => {
    expect(commandLabel('curl -sv -m 30 -o /tmp/img1.webp "https://cdn-images.subito.it/…"')).toBe('curl · cdn-images.subito.it')
  })

  it('3. ls -R /workspace/v7special_gtmoto 2>/dev/null; ls …', () => {
    expect(commandLabel('ls -R /workspace/v7special_gtmoto 2>/dev/null; ls …')).toBe('ls · v7special_gtmoto')
  })

  it('4. grep -oE \'"[^"]*moto-guzzi[^"]*"\' /tmp/v7.html', () => {
    expect(commandLabel('grep -oE \'"[^"]*moto-guzzi[^"]*"\' /tmp/v7.html')).toBe('grep · v7.html')
  })

  it('5. cd /workspace && npm test', () => {
    expect(commandLabel('cd /workspace && npm test')).toBe('npm')
  })
})

describe('C2: commandLabel — wrapper, pipe, URL www., percorsi, limite 40 caratteri e casi limite', () => {
  it('salta VAR=…, sudo, timeout N, env e cd … && / ;', () => {
    expect(commandLabel('NODE_ENV=test sudo -u root timeout 30 env LANG=C grep foo /tmp/v7.html')).toBe('grep · v7.html')
    expect(commandLabel('cd /box/workspace; ls /box/workspace/ricettario')).toBe('ls · ricettario')
    expect(commandLabel('timeout -k 5 60 curl -s https://www.subito.it/annunci/moto')).toBe('curl · subito.it')
  })

  it('con le pipe prende il primo comando vero', () => {
    expect(commandLabel('cat /tmp/v7.html | grep moto | head -n 5')).toBe('cat · v7.html')
    expect(commandLabel('ls')).toBe('ls')
    expect(commandLabel('ls -la')).toBe('ls')
  })

  it('non supera mai i 40 caratteri', () => {
    const out = commandLabel('curl -s https://sottodominio-molto-lungo.esempio-dominio-lunghissimo.example.com/pagina')
    expect(Array.from(out).length).toBeLessThanOrEqual(COMMAND_LABEL_MAX_CHARS)
    expect(out.endsWith('…')).toBe(true)
  })

  it('gestisce stringa vuota, solo spazi e comandi senza programma riconoscibile', () => {
    expect(commandLabel('')).toBe('')
    expect(commandLabel('   \t\n  ')).toBe('')
    expect(commandLabel(';;; && |')).toBe('')
    expect(commandLabel('FOO=1 BAR=2')).toBe('')
    expect(commandLabel('sudo')).toBe('')
    expect(commandLabel('timeout 30')).toBe('')
    expect(commandLabel('env LANG=C')).toBe('')
    expect(commandLabel('cd /workspace')).toBe('')
  })
})

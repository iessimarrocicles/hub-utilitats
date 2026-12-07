import { readFile, writeFile } from 'node:fs/promises'
import { ENV_FILE } from '../config.ts'

/** Desa o canvia una variable a .env (fora de git) i l'aplica al servidor en marxa. */
export async function setEnvVar(name: string, value: string): Promise<void> {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error('Nom de variable no vàlid.')
  if (/[\r\n]/.test(value)) throw new Error('El valor no pot tindre salts de línia.')
  let text = ''
  try {
    text = await readFile(ENV_FILE, 'utf8')
  } catch {
    /* encara no hi ha .env */
  }
  const line = `${name}=${value}`
  const re = new RegExp(`^${name}=.*$`, 'm')
  text = re.test(text) ? text.replace(re, line) : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`
  await writeFile(ENV_FILE, text, 'utf8')
  process.env[name] = value
}

declare module 'node:os' { export function homedir(): string }
declare module 'node:process' { export const env: Record<string, string | undefined> }
declare module 'node:fs' {
  export function mkdirSync(path: string, options: {recursive: true; mode: number}): unknown
  export function statSync(path: string, options: {throwIfNoEntry: false}): {mtimeMs:number} | undefined
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function writeFileSync(path: string, text: string, options: {mode: number}): void
  export function renameSync(from: string, to: string): void
}
declare module 'node:child_process' {
  export function execFile(path: string, args: string[], options: {
    timeout: number; signal: AbortSignal; encoding: 'utf8'
  }, callback: (error: Error | null, output: string) => void): void
}

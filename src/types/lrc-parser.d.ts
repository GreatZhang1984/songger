declare module 'lrc-parser' {
  interface LrcScript {
    start: number
    end?: number
    text: string
  }

  interface LrcResult {
    [key: string]: string | LrcScript[] | undefined
    scripts?: LrcScript[]
  }

  function lrcParser(data: string): LrcResult
  export = lrcParser
}

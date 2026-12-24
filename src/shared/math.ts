export interface Piece {
  text: string
  /** Set when `text` is LaTeX to typeset; true means on its own line. */
  display?: boolean
}

// Inline code is matched first so the $ signs in it stay as they are.
// A closing single $ can't follow a space or precede a digit, so prices such as "$5 and $10" are left alone.
const MATH = /(`[^`\n]*`)|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?!\s)((?:\\.|[^$\\\n])*?(?:\\.|[^$\\\s]))\$(?!\d)/g

/** Splits prose into plain text and LaTeX. Call it on prose, not on code blocks. */
export function splitMath(text: string): Piece[] {
  const pieces: Piece[] = []
  let done = 0
  for (const m of text.matchAll(MATH)) {
    const [all, code, dollars, brackets, parens, single] = m
    if (code) continue
    if (m.index > done) pieces.push({ text: text.slice(done, m.index) })
    const block = dollars ?? brackets
    pieces.push({ text: block ?? parens ?? single, display: block !== undefined })
    done = m.index + all.length
  }
  if (done < text.length) pieces.push({ text: text.slice(done) })
  return pieces
}

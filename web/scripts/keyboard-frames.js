// Logs, frame by frame, where the parts of the editor's page stand as a phone's keyboard comes and goes
// (docs/design/editor-and-frontend.md, 8.6). Nothing of the app imports it and no build has it. On a real iPhone: a
// development build of the app or Safari, the computer's Web Inspector on the page, this file pasted into its console;
// or, on a page of the dev server, `import('/scripts/keyboard-frames.js')` there. Then:
//
//   keyboardFrames.start()   and tap into the text, put the keyboard away, as often as wanted
//   keyboardFrames.stop()    a table of the frames in which something moved, and the numbers of each movement
//   keyboardFrames.json()    all frames, to be kept or sent
//
// All places are in CSS px of what is on the screen (the browser's pan is taken out), `t` in ms since the start:
//   top         the top edge of the bar with the page's buttons: the same number in every frame
//   bar, barEnd the format bar above the keyboard, its upper and lower edge
//   text        the lower edge of the lowest text on the screen, behind the keyboard and the bar too
//   bare        how much of the window's lower end has neither text nor bar. The keyboard has to cover it already: what it
//               does not is a blank strip. (`keyboardFrames.keyboard = () => y` tells where its upper edge is, where
//               somebody knows: `blank` is then that strip.)
//   gap         where that edge is known: how far below the format bar it is. Ground of the bar's color fills this (160 px).
//   line        the lower edge of the line with the cursor, or of the field that is written in
//   hid         how much of it is below the upper edge of the bar, or of the keyboard where there is no bar. At rest: none,
//               or the person cannot see what they write.
//   moving      whether the page takes itself to be moving
//   vv, pan, scroll   what the browser says: the height in view, its pan, the scroll of the document
//   told        a message `keyboard` of the app's came since the frame before
;(() => {
  const vv = window.visualViewport
  const round = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10)
  let frames = []
  let frame = 0
  let began = 0
  let told = null
  let stopTold = null

  // Where one writes.
  function written() {
    const el = document.activeElement
    if (!el || el === document.body) return null
    if (el.matches('input, textarea')) return el.getBoundingClientRect()
    const source = el.closest('.cm-editor')
    if (source) return source.querySelector('.cm-cursor-primary')?.getBoundingClientRect() ?? null
    const at = document.getSelection()
    if (!at.rangeCount || !el.contains(at.focusNode)) return null
    const block = at.focusNode instanceof Element ? at.focusNode : at.focusNode.parentElement
    return at.getRangeAt(0).getClientRects()[0] ?? block.getBoundingClientRect()
  }

  function read() {
    const shell = document.querySelector('[data-editor-shell]')
    const pan = vv.offsetTop
    const height = Math.max(document.documentElement.clientHeight, window.innerHeight)
    const at = (el) => el?.getBoundingClientRect()
    const head = at(shell?.querySelector('header'))
    const bar = at(shell?.querySelector(':not([data-ahead]) > [data-editor-bar]'))
    const scroller = shell?.querySelector('[data-keyboard-scroller]')
    const laidOut = shell?.hasAttribute('data-keyboard-shell')
    const end = laidOut ? at(scroller).bottom : height + pan
    let text = null
    // The lowest block that begins above the end of what is laid out, as far as that shows it.
    const blocks = shell?.querySelectorAll('.ProseMirror > *') ?? []
    for (let i = blocks.length - 1; i >= 0; i--) {
      const r = at(blocks[i])
      if (r.height === 0 || r.top >= end) continue
      // (Between two blocks there is no more than their distance.)
      text = i < blocks.length - 1 ? end : Math.min(end, r.bottom)
      break
    }
    const barEnd = bar && bar.top - pan < height ? bar.bottom - pan : null
    const covered = Math.min(height, Math.max(text === null ? 0 : text - pan, barEnd ?? 0))
    const line = written()
    const under = bar && bar.height > 0 && bar.top - pan < vv.height ? bar.top - pan : vv.height
    const edge = window.keyboardFrames.keyboard?.()
    const row = {
      t: round(performance.now() - began),
      top: round(head && head.top - pan),
      bar: round(bar && bar.top - pan),
      barEnd: round(bar && bar.bottom - pan),
      text: round(text === null ? null : text - pan),
      bare: round(height - covered),
      line: round(line && line.bottom - pan),
      hid: round(line && Math.max(0, line.bottom - pan - under)),
      moving: shell?.hasAttribute('data-moving') ?? false,
      vv: round(vv.height),
      pan: round(pan),
      scroll: round(window.scrollY),
      inner: round(scroller?.scrollTop),
    }
    if (edge !== undefined && barEnd !== null) row.gap = round(Math.max(0, edge - barEnd))
    if (edge !== undefined) Object.assign(row, { edge: round(edge), blank: round(Math.max(0, edge - covered)) })
    if (told) row.told = told
    told = null
    frames.push(row)
    frame = requestAnimationFrame(read)
  }

  const KEYS = [
    'top',
    'bar',
    'barEnd',
    'text',
    'bare',
    'line',
    'moving',
    'vv',
    'pan',
    'scroll',
    'inner',
    'edge',
    'blank',
    'gap',
  ]
  const moved = () =>
    frames.filter(
      (f, i) => i === 0 || f.told || [frames[i - 1], frames[i + 1]].some((o) => o && KEYS.some((k) => o[k] !== f[k])),
    )

  window.keyboardFrames = {
    keyboard: undefined,
    start() {
      cancelAnimationFrame(frame)
      stopTold?.()
      frames = []
      began = performance.now()
      const app = window.petalbookShell
      stopTold = app?.events?.includes('keyboard') ? app.on('keyboard', (m) => (told = JSON.stringify(m))) : null
      frame = requestAnimationFrame(read)
    },
    stop() {
      cancelAnimationFrame(frame)
      stopTold?.()
      stopTold = null
      const tops = frames.map((f) => f.top).filter((n) => n !== null)
      const steps = frames
        .slice(1)
        .map((f, i) => (f.bar !== null && frames[i].bar !== null ? Math.abs(f.bar - frames[i].bar) : 0))
      // Of the text, from one frame to the next: while it moves, and as the movement ends and the page takes its last layout.
      const lines = frames
        .slice(1)
        .map((f, i) => [
          f,
          f.line !== null && frames[i].line !== null ? Math.abs(f.line - frames[i].line) : 0,
          frames[i],
        ])
      const sum = {
        frames: frames.length,
        'the top bar moved by at most': round(Math.max(...tops) - Math.min(...tops)),
        'the greatest step of the format bar': round(Math.max(0, ...steps)),
        'the greatest step of the line on the way': round(
          Math.max(0, ...lines.filter(([f, , was]) => was.moving && f.moving).map(([, by]) => by)),
        ),
        'its step as the movement ends': round(
          Math.max(0, ...lines.filter(([f, , was]) => was.moving && !f.moving).map(([, by]) => by)),
        ),
        'of the line hidden at the end': frames.at(-1)?.hid ?? 'nothing is written in',
        'the greatest bare end': round(Math.max(...frames.map((f) => f.bare))),
        'the greatest blank strip':
          frames[0]?.blank === undefined ? 'not known here' : Math.max(...frames.map((f) => f.blank)),
        'the greatest gap under the format bar':
          frames[0]?.blank === undefined ? 'not known here' : Math.max(0, ...frames.map((f) => f.gap ?? 0)),
      }
      console.table(moved())
      console.log(sum)
      return sum
    },
    json: () => JSON.stringify(frames),
  }
})()

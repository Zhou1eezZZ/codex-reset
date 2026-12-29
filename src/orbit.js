// The elapsed ring is derived from two instants. The fine lines behind it
// decorate the observation, and never present themselves as probability data.
const steps = (n) => Array.from({ length: n }, (_, i) => i)
const svg = (target, viewBox, content) => {
  target.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%" aria-hidden="true" focusable="false">${content}</svg>`
}

function field(element) {
  const paths = steps(33).map((i) => {
    const t = i / 32
    return `<path d="M -50 ${225 + t * 35} C 125 ${263 - t * 54} 161 ${92 + t * 148} 325 ${164 + t * 77} S 526 ${349 - t * 183} 826 ${52 + t * 143}"/>`
  })
  const stars = steps(55).map((i) => {
    const x = 108 + ((i * 653.9) % 681)
    const y = 22 + ((i * i * 71.81 + 41 * i) % 317)
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i % 9 === 0 ? 1.9 : i % 3 === 0 ? 1.15 : 0.72}" opacity="${((i % 7) + 3) / 13}"/>`
  })
  svg(
    element,
    '0 0 780 360',
    `
    <defs>
      <linearGradient id="filament" x1="0" x2="1" y1="0" y2="0">
        <stop stop-color="var(--thread)" stop-opacity="0"/>
        <stop offset=".19" stop-color="var(--thread)" stop-opacity=".48"/>
        <stop offset=".38" stop-color="var(--thread)" stop-opacity=".88"/>
        <stop offset=".57" stop-color="var(--thread)" stop-opacity=".19"/>
        <stop offset="1" stop-color="var(--thread)" stop-opacity=".88"/>
      </linearGradient>
      <linearGradient id="mist" x1="1" x2="0" y1="1" y2="0">
        <stop stop-color="var(--mist)" stop-opacity=".84"/>
        <stop offset=".56" stop-color="var(--mist)" stop-opacity=".02"/>
      </linearGradient>
    </defs>
    <path d="M0 285Q240 136 399 220T810 140V385H0Z" fill="url(#mist)"/>
    <g fill="none" stroke="url(#filament)" stroke-width=".7">${paths.join('')}</g>
    <g fill="var(--star)">${stars.join('')}</g>
    <g stroke="var(--star)" fill="none" stroke-width="1" opacity=".7">
      <path d="M276 77h10m-5-5v10M743 248h7m-3.5-3.5v7M232 273h7m-3.5-3.5v7"/>
      <path d="M718 61h11m-5.5-5.5v11"/>
    </g>`
  )
  element.firstElementChild.setAttribute('preserveAspectRatio', 'none')
}

export function createOrbit() {
  field(document.querySelector('#field'))
  const el = document.querySelector('#orbit')
  const ticks = steps(120).map(
    (i) =>
      `<path transform="rotate(${i * 3} 160 160)" d="M160 22v${i % 10 === 0 ? 11 : i % 5 === 0 ? 7 : 4}" stroke-width="${i % 10 === 0 ? 1.7 : 1.2}" opacity="${i % 10 === 0 ? 0.95 : 0.58}"/>`
  )
  svg(
    el,
    '0 0 320 320',
    `
    <defs>
      <linearGradient id="arc" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="var(--ring-a)"/><stop offset=".49" stop-color="var(--ring-b)"/><stop offset="1" stop-color="var(--ring-c)"/>
      </linearGradient>
      <linearGradient id="glass" x1=".2" y1="0" x2=".85" y2="1">
        <stop stop-color="var(--glass-a)"/><stop offset=".66" stop-color="var(--glass-b)"/><stop offset="1" stop-color="var(--glass-c)"/>
      </linearGradient>
      <linearGradient id="edge" x1=".1" y1="0" x2=".6" y2="1">
        <stop stop-color="var(--edge)"/><stop offset=".55" stop-color="var(--edge)" stop-opacity=".18"/><stop offset="1" stop-color="var(--edge)" stop-opacity=".8"/>
      </linearGradient>
    </defs>
    <g fill="none">
      <circle cx="160" cy="160" r="153" stroke="var(--hairline)"/>
      <circle cx="160" cy="160" r="146" stroke="var(--edge)" stroke-width=".9" opacity=".6"/>
      <g stroke="var(--tick)" stroke-linecap="round">${ticks.join('')}</g>
      <circle cx="160" cy="160" r="120" fill="url(#glass)" stroke="url(#edge)" stroke-width="2"/>
      <circle cx="160" cy="160" r="108" stroke="var(--hairline)"/>
      <circle cx="160" cy="160" r="119" stroke="var(--rail)" stroke-width="8"/>
      <g transform="rotate(-90 160 160)">
        <circle id="sweep" cx="160" cy="160" r="119" pathLength="1" stroke-linecap="round" stroke="url(#arc)" stroke-width="8" stroke-dasharray="1 1"/>
      </g>
      <circle cx="160" cy="41" r="2.3" fill="var(--edge)"/>
      <g id="bead">
        <circle cx="160" cy="41" r="15" fill="var(--ring-a)" opacity=".18"/>
        <circle cx="160" cy="41" r="8.5" fill="var(--bead)" stroke="var(--dot-edge)" stroke-width="3.5"/>
      </g>
    </g>`
  )
  // Rotate the gradient in the opposite direction to the circle's start.
  el.querySelector('#arc').setAttribute('gradientTransform', 'rotate(90 .5 .5)')
  return (fraction, known = true) => {
    el.toggleAttribute('data-neutral', !known)
    const n = Math.max(0, Math.min(1, fraction))
    el.style.setProperty('--angle', (360 * n).toFixed(5) + 'deg')
    el.style.setProperty('--remaining', (1 - n).toFixed(7))
  }
}

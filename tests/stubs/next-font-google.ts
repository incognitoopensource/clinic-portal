/**
 * `next/font/google` is a build-time transform: in Node it exports font
 * objects that are not callable, which breaks any test that imports the root
 * layout. Tests only read `metadata`/`viewport` from that module, so a stub
 * that returns the same shape is enough.
 */
type FontOptions = Record<string, unknown>;

function loadFont(options: FontOptions) {
  const family = String(options.variable ?? "--font-stub");
  return {
    className: family.replace(/^--/, ""),
    variable: family,
    style: { fontFamily: family },
  };
}

export function Archivo(options: FontOptions = {}) {
  return loadFont(options);
}

export function Instrument_Sans(options: FontOptions = {}) {
  return loadFont(options);
}

export function Instrument_Serif(options: FontOptions = {}) {
  return loadFont(options);
}

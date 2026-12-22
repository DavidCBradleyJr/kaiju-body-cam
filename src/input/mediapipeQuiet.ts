/**
 * MediaPipe posts anonymous usage metrics to Google once a minute (never images or landmarks).
 * This is a local game that should also run offline, so those requests are answered here instead.
 * Must be imported before @mediapipe/tasks-vision.
 */
const HOST = 'odml.pa.googleapis.com';
const real = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return new URL(url, location.href).hostname === HOST ? Promise.resolve(new Response(null, { status: 200 })) : real(input, init);
};

// The wasm runtime reports routine start-up notes on stderr; keep the error log for real errors.
const error = console.error.bind(console);
console.error = (...a: unknown[]) => (typeof a[0] === 'string' && a[0].startsWith('INFO:') ? console.debug(...a) : error(...a));
export {};

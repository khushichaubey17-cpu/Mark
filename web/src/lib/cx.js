/** Join class names. Falsy values drop out, arrays are flattened. */
export function cx(...parts) {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    const s = Array.isArray(p) ? cx(...p) : p;
    if (s) out += (out ? ' ' : '') + s;
  }
  return out;
}

export default cx;

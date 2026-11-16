// Maps a free-form answer ("Yes", "4", "Immediately") onto one of the exact
// option labels a <select> or radio group offers. Returns null when nothing
// fits — a wrong option is worse than asking the user.

const PLACEHOLDER = /^(select( an)? option|choose|please select|--+|-|none selected)$/i;

function clean(s) {
  return String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

function realOptions(options) {
  return (options || []).filter((o) => o && !PLACEHOLDER.test(String(o).trim()));
}

const YES = /^(y|yes|true|agree|i agree|accept|ok|correct|i do|i am|i have|sure)\b/;
const NO = /^(n|no|false|disagree|decline|i do not|i don't|i am not|i have not|not)\b/;

function parseRange(label) {
  const s = clean(label).replace(/,/g, "");
  let m = s.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/);
  if (m) return [Number(m[1]), Number(m[2])];
  m = s.match(/(\d+(?:\.\d+)?)\s*\+|(?:more than|over|above|at least)\s*(\d+(?:\.\d+)?)/);
  if (m) return [Number(m[1] ?? m[2]), Infinity];
  m = s.match(/(?:less than|under|below|up to)\s*(\d+(?:\.\d+)?)/);
  if (m) return [-Infinity, Number(m[1])];
  m = s.match(/^(\d+(?:\.\d+)?)\b/);
  if (m) return [Number(m[1]), Number(m[1])];
  return null;
}

function matchOption(answer, options) {
  const opts = realOptions(options);
  if (opts.length === 0 || answer === null || answer === undefined) return null;
  const a = clean(answer);
  if (!a) return null;

  // 1. exact
  const exact = opts.find((o) => clean(o) === a);
  if (exact) return exact;

  // 2. yes/no family
  const isYes = YES.test(a);
  const isNo = !isYes && NO.test(a);
  if (isYes || isNo) {
    const target = opts.find((o) => (isYes ? YES : NO).test(clean(o)));
    if (target) return target;
  }

  // 3. numeric answer against numeric/range options ("3-5 years", "10+")
  const num = a.match(/^-?\d+(?:\.\d+)?/);
  if (num) {
    const n = Number(num[0]);
    for (const o of opts) {
      const r = parseRange(o);
      if (r && n >= r[0] && n <= r[1]) return o;
    }
  }

  // 4. one contains the other (prefer the longest option that is contained)
  const contained = opts
    .filter((o) => {
      const c = clean(o);
      return c.length > 1 && (a.includes(c) || c.includes(a));
    })
    .sort((x, y) => clean(y).length - clean(x).length);
  if (contained.length === 1) return contained[0];
  if (contained.length > 1) {
    const startsWith = contained.find((o) => clean(o).startsWith(a) || a.startsWith(clean(o)));
    return startsWith || contained[0];
  }

  return null;
}

module.exports = { matchOption, realOptions, parseRange };

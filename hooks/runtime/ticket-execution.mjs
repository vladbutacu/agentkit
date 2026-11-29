import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);

// .typescript-build/src/engineering/ticket-execution.mjs
import { randomUUID as randomUUID3 } from "node:crypto";
import { mkdirSync as mkdirSync3, readFileSync as readFileSync5, rmSync as rmSync2, statSync as statSync4, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname3, join as join3 } from "node:path";

// .typescript-build/hooks/engineering/session-stats.mjs
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// .typescript-build/src/engineering/codex-implementer.mjs
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// node_modules/smol-toml/dist/error.js
function getLineColFromPtr(string, ptr) {
  let lines = string.slice(0, ptr).split(/\r?\n/);
  return [lines.length, lines.pop().length + 1];
}
function makeCodeBlock(string, line, column) {
  let lines = string.split(/\r?\n/);
  let codeblock = "";
  let numberLen = (Math.log10(line + 1) | 0) + 1;
  for (let i = line - 1; i <= line + 1; i++) {
    let l = lines[i - 1];
    if (!l)
      continue;
    codeblock += i.toString().padEnd(numberLen, " ");
    codeblock += ":  ";
    codeblock += l;
    codeblock += "\n";
    if (i === line) {
      codeblock += " ".repeat(numberLen + column + 2);
      codeblock += "^\n";
    }
  }
  return codeblock;
}
var TomlError = class _TomlError extends Error {
  line;
  column;
  codeblock;
  constructor(message, options) {
    const [line, column] = getLineColFromPtr(options.toml, options.ptr);
    const codeblock = makeCodeBlock(options.toml, line, column);
    super(`Invalid TOML document: ${message}

${codeblock}`, options);
    this.line = line;
    this.column = column;
    this.codeblock = codeblock;
  }
  /** @internal */
  static x(message, ctx, ptr) {
    throw new _TomlError(message, { toml: ctx.s, ptr: ptr ?? ctx.p });
  }
};

// node_modules/smol-toml/dist/primitive.js
function parseString(ctx) {
  let startPtr = ctx.p;
  let c = ctx.s.charCodeAt(ctx.p++);
  let first = c;
  let isLiteral = c === 39;
  let isMultiline = c === ctx.s.charCodeAt(ctx.p) && c === ctx.s.charCodeAt(ctx.p + 1);
  if (isMultiline) {
    if ((c = ctx.s.charCodeAt(ctx.p += 2)) === 10)
      ctx.p++;
    else if (c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)
      ctx.p += 2;
  }
  let parsed = "";
  let sliceStart = ctx.p;
  let state = 0;
  for (; ctx.p < ctx.s.length; ctx.p++) {
    c = ctx.s.charCodeAt(ctx.p);
    if (isMultiline && (c === 10 || c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)) {
      state = state && 3;
    } else if (c < 32 && c !== 9 || c === 127) {
      TomlError.x("control characters are not allowed in strings", ctx);
    } else if ((!state || state === 3) && c === first && (!isMultiline || ctx.s.charCodeAt(ctx.p + 1) === first && ctx.s.charCodeAt(ctx.p + 2) === first)) {
      if (isMultiline) {
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
      }
      if (!state) {
        let s = ctx.s.slice(sliceStart, ctx.p);
        parsed = parsed ? parsed + s : s;
      }
      ctx.p += isMultiline ? 3 : 1;
      return parsed;
    } else if (!state) {
      if (!isLiteral && c === 92) {
        parsed += ctx.s.slice(sliceStart, sliceStart = ctx.p);
        state = 1;
      }
    } else if (state === 1) {
      if (c === 120 || c === 117 || c === 85) {
        let errPtr = ctx.p++ - 1;
        let value = 0;
        let len = c === 120 ? 2 : c === 117 ? 4 : 8;
        for (let j = 0; j < len; j++, ctx.p++) {
          let hex = ctx.s.charCodeAt(ctx.p);
          let digit = (
            /* 0-9 */
            hex >= 48 && hex <= 57 ? hex - 48 : (
              /* A-F */
              hex >= 65 && hex <= 70 ? hex - 65 + 10 : (
                /* a-f */
                hex >= 97 && hex <= 102 ? hex - 97 + 10 : -1
              )
            )
          );
          if (digit < 0)
            TomlError.x("invalid non-hex character in unicode escape", ctx);
          value = value << 4 | digit;
        }
        if (value < 0 || value > 1114111 || value >= 55296 && value <= 57343) {
          TomlError.x("invalid unicode escape", ctx, errPtr);
        }
        parsed += String.fromCodePoint(value);
        sliceStart = ctx.p--;
        state = 0;
      } else if (isMultiline && (c === 32 || c === 9)) {
        state = 2;
      } else {
        if (c === 98)
          parsed += "\b";
        else if (c === 116)
          parsed += "	";
        else if (c === 110)
          parsed += "\n";
        else if (c === 102)
          parsed += "\f";
        else if (c === 114)
          parsed += "\r";
        else if (c === 101)
          parsed += "\x1B";
        else if (c === 34)
          parsed += '"';
        else if (c === 92)
          parsed += "\\";
        else
          TomlError.x("unrecognised escape sequence", ctx);
        sliceStart = ctx.p + 1;
        state = 0;
      }
    } else if (c !== 32 && c !== 9) {
      if (state === 2)
        TomlError.x("invalid escape: only line-ending whitespace may be escaped", ctx, sliceStart);
      state = !isLiteral && c === 92 ? 1 : 0;
      sliceStart = ctx.p;
    }
  }
  TomlError.x("unfinished string", ctx, startPtr);
}

// node_modules/smol-toml/dist/date.js
var DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2})?[Tt ]?(?:(\d{2}):\d{2}(?::\d{2}(?:\.\d+)?)?)?(Z|z|[-+]\d{2}:\d{2})?$/i;
var TomlDate = class _TomlDate extends Date {
  #hasDate = false;
  #hasTime = false;
  #offset = null;
  constructor(date, fasttype, unsafeDelim) {
    let hasDate = true;
    let hasTime = true;
    let offset = "Z";
    let c;
    if (typeof date === "string") {
      if (fasttype)
        prep: {
          if (fasttype < 3) {
            if (+date.slice(11, 13) > 23) {
              date = "";
              break prep;
            }
            if (fasttype === 2) {
              offset = null;
              date += "Z";
            } else if ((c = date.charCodeAt(date.length - 1)) !== 90 && c !== 122) {
              offset = date.slice(date.length - 6);
            }
            if (unsafeDelim)
              date = date.slice(0, 10) + "T" + date.slice(11);
          } else if (fasttype === 4) {
            date = +date.slice(0, 2) > 23 ? "" : `0000-01-01T${date}Z`;
          }
          hasDate = fasttype !== 4;
          hasTime = fasttype !== 3;
        }
      else {
        let match = date.match(DATE_TIME_RE);
        if (match) {
          if (!match[1]) {
            hasDate = false;
            date = `0000-01-01T${date}`;
          }
          hasTime = !!match[2];
          hasTime && date[10] === " " && (date = date.replace(" ", "T"));
          if (match[2] && +match[2] > 23) {
            date = "";
          } else {
            offset = match[3] || null;
            if (!offset && hasTime)
              date += "Z";
          }
        } else {
          date = "";
        }
      }
    }
    super(date);
    if (!isNaN(this.getTime())) {
      this.#hasDate = hasDate;
      this.#hasTime = hasTime;
      this.#offset = offset;
    }
  }
  isDateTime() {
    return this.#hasDate && this.#hasTime;
  }
  isLocal() {
    return !this.#hasDate || !this.#hasTime || !this.#offset;
  }
  isDate() {
    return this.#hasDate && !this.#hasTime;
  }
  isTime() {
    return this.#hasTime && !this.#hasDate;
  }
  isValid() {
    return this.#hasDate || this.#hasTime;
  }
  toISOString() {
    let iso = super.toISOString();
    if (this.isDate())
      return iso.slice(0, 10);
    if (this.isTime())
      return iso.slice(11, 23);
    if (this.#offset === null)
      return iso.slice(0, -1);
    if (this.#offset === "Z" || this.#offset === "z")
      return iso;
    let offset = +this.#offset.slice(1, 3) * 60 + +this.#offset.slice(4, 6);
    offset = this.#offset[0] === "-" ? offset : -offset;
    let offsetDate = new Date(this.getTime() - offset * 6e4);
    return offsetDate.toISOString().slice(0, -1) + this.#offset;
  }
  static wrapAsOffsetDateTime(jsDate, offset = "Z") {
    let date = new _TomlDate(jsDate);
    date.#offset = offset;
    return date;
  }
  static wrapAsLocalDateTime(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#offset = null;
    return date;
  }
  static wrapAsLocalDate(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#hasTime = false;
    date.#offset = null;
    return date;
  }
  static wrapAsLocalTime(jsDate) {
    let date = new _TomlDate(jsDate);
    date.#hasDate = false;
    date.#offset = null;
    return date;
  }
};

// node_modules/smol-toml/dist/extract.js
function isDigit(char, base = 10) {
  return base === 16 ? char > 47 && char < 58 || char > 64 && char < 71 || char > 96 && char < 103 : char > 47 && char < 48 + base;
}
function isEndOfValue(char, delim) {
  return char === 32 || char === 9 || char === 10 || char === 13 || // Structure end or next value delimiter
  delim && (char === delim || char === 44) || // Comment
  char === 35;
}
function extractValue(ctx, end) {
  let errPtr = ctx.p;
  let c = ctx.s.charCodeAt(ctx.p);
  if (c === 91 || c === 123) {
    ctx.d-- || TomlError.x("document contains excessively nested structures. aborting.", ctx);
    let value = c === 91 ? parseArray(ctx) : parseInlineTable(ctx);
    ctx.d++;
    return value;
  }
  if (c === 34 || c === 39) {
    return parseString(ctx);
  }
  if (c === 116) {
    if (ctx.s.charCodeAt(++ctx.p) !== 114 || ctx.s.charCodeAt(++ctx.p) !== 117 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, true;
  }
  if (c === 102) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 108 || ctx.s.charCodeAt(++ctx.p) !== 115 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, false;
  }
  if (c === 43 || c === 45) {
    return parseNumber(ctx, ctx.p, ctx.s.charCodeAt(++ctx.p), 44 - c, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 4) === 45 && ctx.s.charCodeAt(ctx.p + 7) === 45) {
    return parseDate(ctx, c, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 2) === 58) {
    return parseTime(ctx, c, end);
  }
  return parseNumber(ctx, ctx.p, c, 0, end);
}
function parseNumber(ctx, startPtr, startChr, sign, endChr) {
  let c = startChr;
  let state = 0;
  let hasUnderscores = false;
  if (c === 105) {
    if (ctx.s.charCodeAt(++ctx.p) !== 110 || ctx.s.charCodeAt(++ctx.p) !== 102)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, (sign || 1) / 0;
  }
  if (c === 110) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 110)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, NaN;
  }
  if (c === 48) {
    if (++ctx.p >= ctx.s.length || isEndOfValue(c = ctx.s.charCodeAt(ctx.p), endChr))
      return ctx.bi === true ? 0n : 0;
    if (!sign) {
      if (c === 120)
        return parseIntegerBaseN(ctx, startPtr, 16, endChr);
      else if (c === 98)
        return parseIntegerBaseN(ctx, startPtr, 2, endChr);
      else if (c === 111)
        return parseIntegerBaseN(ctx, startPtr, 8, endChr);
    }
    if (c === 46)
      state = 2;
    else if (c === 101 || c === 69)
      state = 4;
    else
      TomlError.x("illegal leading zero", ctx, startPtr);
  } else if (!isDigit(c))
    TomlError.x("invalid value", ctx, startPtr);
  while (++ctx.p < ctx.s.length && (c = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c, endChr))) {
    if (!state)
      state = 1;
    if (c === 95) {
      if (!(state & 1))
        TomlError.x("illegal underscore", ctx);
      state += 11;
      hasUnderscores = true;
    } else if (state === 1 && c === 46)
      state = 2;
    else if ((state === 1 || state === 3) && (c === 101 || c === 69))
      state = 4;
    else if (state === 4 && (c === 43 || c === 45)) {
      state = 6;
    } else if (!isDigit(c))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (state > 9)
      state -= 11;
    else if (!(state & 1))
      state++;
  }
  if (!state) {
    let val = (startChr - 48) * (sign || 1);
    return ctx.bi === true ? BigInt(val) : val;
  }
  if (!(state & 1))
    TomlError.x("unfinished numeric value", ctx, startPtr);
  let str = ctx.s.slice(startPtr, ctx.p);
  if (hasUnderscores)
    str = str.replaceAll("_", "");
  return state > 1 ? parseFloat(str) : parseInteger(ctx, str, 10, startPtr);
}
function parseIntegerBaseN(ctx, startPtr, base, endChr) {
  let c, underscore = 1;
  while (++ctx.p < ctx.s.length && (c = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c, endChr))) {
    if (c === 95) {
      if (underscore & 1)
        TomlError.x("illegal underscore", ctx);
      underscore = 3;
    } else if (!isDigit(c, base))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (underscore & 1)
      underscore--;
  }
  if (underscore & 1)
    TomlError.x("unfinished numeric value", ctx);
  let str = ctx.s.slice(startPtr + 2, ctx.p);
  if (underscore)
    str = str.replaceAll("_", "");
  return parseInteger(ctx, str, base, startPtr);
}
function parseInteger(ctx, str, base, startPtr) {
  if (ctx.bi !== true)
    int: {
      let val = parseInt(str, base);
      if (!Number.isSafeInteger(val)) {
        if (ctx.bi)
          break int;
        TomlError.x("integer value cannot be represented losslessly", ctx, startPtr);
      }
      return val;
    }
  return base === 10 ? BigInt(str) : BigInt((base === 2 ? "0b" : base === 8 ? "0o" : "0x") + str);
}
function parseDate(ctx, c, endChr) {
  let startPtr = ctx.p++, unsafeSeparator;
  if (!isDigit(c) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++))) {
    return parseNumber(ctx, ctx.p = startPtr, c, 0, endChr);
  }
  ctx.p += 5;
  if (!isDigit(ctx.s.charCodeAt(ctx.p++)))
    TomlError.x("invalid date-time: date part is malformed", ctx, startPtr);
  if (ctx.p >= ctx.s.length || ((c = ctx.s.charCodeAt(ctx.p)) !== 32 || (unsafeSeparator = true, !isDigit(ctx.s.charCodeAt(ctx.p + 1)))) && c !== 84 && c !== 116) {
    let t2 = ctx.s.slice(startPtr, ctx.p);
    return readDate(ctx, t2, 3, false, startPtr);
  }
  if (ctx.s.charCodeAt(ctx.p += 3) !== 58)
    TomlError.x("invalid date-time: time part is malformed", ctx, startPtr);
  if (ctx.s.charCodeAt(ctx.p += 3) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  if (c = ctx.s.charCodeAt(ctx.p)) {
    if (c === 90 || c === 122) {
      let t2 = ctx.s.slice(startPtr, ++ctx.p);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, "[+00:00]");
    }
    if (c === 43 || c === 45) {
      let t2 = ctx.s.slice(startPtr, ctx.p += 6);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, !ctx.ld && "[" + ctx.s.slice(ctx.p - 6, ctx.p) + "]");
    }
  }
  let t = ctx.s.slice(startPtr, ctx.p);
  return readDate(ctx, t, 2, unsafeSeparator, startPtr);
}
function parseTime(ctx, c, endChr) {
  let start = ctx.p;
  if (!isDigit(c) || !isDigit(ctx.s.charCodeAt(++ctx.p))) {
    return parseNumber(ctx, --ctx.p, c, 0, endChr);
  }
  if (ctx.s.charCodeAt(ctx.p += 4) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  let t = ctx.s.slice(start, ctx.p);
  return readDate(ctx, t, 4, false, start);
}
function readDate(ctx, str, type, unsafeDelim, errPtr, temporalSuffix) {
  if (ctx.ld) {
    let date = new TomlDate(str, type, unsafeDelim);
    if (!date.isValid())
      TomlError.x("invalid date", ctx, errPtr);
    return date;
  }
  try {
    if (temporalSuffix)
      str += temporalSuffix;
    switch (type) {
      case 1:
        return Temporal.ZonedDateTime.from(str);
      case 2:
        return Temporal.PlainDateTime.from(str);
      case 3:
        return Temporal.PlainDate.from(str);
      case 4:
        return Temporal.PlainTime.from(str);
    }
  } catch (e) {
    TomlError.x(e instanceof Error ? e.message : "" + e, ctx, errPtr);
  }
}

// node_modules/smol-toml/dist/util.js
function skipComment(ctx) {
  for (; ctx.p < ctx.s.length; ctx.p++) {
    let c = ctx.s.charCodeAt(ctx.p);
    if (c === 10)
      break;
    if (c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10) {
      ctx.p++;
      break;
    }
    if (c < 32 && c !== 9 || c === 127) {
      TomlError.x("control characters are not allowed in comments", ctx);
    }
  }
}
function skipVoid(ctx, banNewLines, banComments) {
  let c;
  while (ctx.p < ctx.s.length) {
    while (ctx.p < ctx.s.length && ((c = ctx.s.charCodeAt(ctx.p)) === 32 || c === 9 || !banNewLines && (c === 10 || c === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)))
      ctx.p++;
    if (banComments || c !== 35)
      break;
    skipComment(ctx);
  }
}

// node_modules/smol-toml/dist/struct.js
function parseKey(ctx, end = 61) {
  let startPtr;
  let state = 0;
  let parsed = [];
  let sliceStart;
  let c = ctx.s.charCodeAt(startPtr = ctx.p);
  do {
    if (c === end) {
      if (!state)
        TomlError.x("unexpected end of key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      return ctx.p++, parsed;
    } else if (c === 46) {
      if (!state)
        TomlError.x("illegal empty bare key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      state = 0;
    } else if (!state && (c === 34 || c === 39)) {
      if (c === ctx.s.charCodeAt(ctx.p + 1) && c === ctx.s.charCodeAt(ctx.p + 2))
        TomlError.x("illegal quoted key: multiline strings are not allowed", ctx);
      parsed.push(parseString(ctx));
      state = 2;
      ctx.p--;
    } else if (c === 32 || c === 9) {
      if (state === 1) {
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
        state = 2;
      }
    } else if (state === 2 || c < 48 && c !== 45 || c > 57 && c < 65 || c > 90 && c < 97 && c !== 95 || c > 122) {
      TomlError.x("illegal character in key", ctx);
    } else if (!state) {
      state = 1;
      sliceStart = ctx.p;
    }
  } while (c = ctx.s.charCodeAt(++ctx.p));
  TomlError.x("incomplete key-value: cannot find end of key", ctx, startPtr);
}
function parseInlineTable(ctx) {
  let startPtr = ctx.p++;
  let res = /* @__PURE__ */ Object.create(null);
  let seen = /* @__PURE__ */ new Set();
  let c;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p)) === 125) {
      ctx.p++;
      return res;
    }
    let k;
    let t = res;
    let hasOwn = false;
    let errPtr = ctx.p;
    let key = parseKey(ctx);
    for (let i = 0; i < key.length; i++) {
      if (i)
        t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      k = key[i];
      if ((hasOwn = Object.hasOwn(t, k)) && (typeof t[k] !== "object" || seen.has(t[k]))) {
        TomlError.x("trying to redefine an already defined value", ctx, errPtr);
      }
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor")) {
        t = ctx.uk !== 1 && TomlError.x("document contains an unsafe property", ctx, errPtr);
        break;
      }
      if (!hasOwn && unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
      }
    }
    if (hasOwn) {
      TomlError.x("trying to redefine an already defined value", ctx, errPtr);
    }
    skipVoid(ctx, true, true);
    let value = extractValue(
      ctx,
      125
      /* } */
    );
    if (t && typeof (t[k] = value) === "object")
      seen.add(value);
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p++)) === 125) {
      return res;
    }
    if (c !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished table", ctx, startPtr);
}
function parseArray(ctx) {
  let startPtr = ctx.p++;
  let res = [];
  let c;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p)) === 93) {
      ctx.p++;
      return res;
    }
    res.push(extractValue(
      ctx,
      93
      /* ] */
    ));
    skipVoid(ctx);
    if ((c = ctx.s.charCodeAt(ctx.p++)) === 93) {
      return res;
    }
    if (c !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished array", ctx, startPtr);
}

// node_modules/smol-toml/dist/parse.js
function peekTable(ctx, key, table, meta, type) {
  let t = table;
  let m = meta;
  let k;
  let hasOwn = false;
  let state;
  for (let i = 0; i < key.length; i++) {
    if (i) {
      t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      m = (state = m[k]).c;
      if (type === 0 && (state.t === 1 || state.t === 2)) {
        return null;
      }
      if (state.t === 2) {
        let l = t.length - 1;
        t = t[l];
        m = m[l].c;
      }
    }
    k = key[i];
    if ((hasOwn = Object.hasOwn(t, k)) && m[k]?.t === 0 && m[k]?.d) {
      return null;
    }
    if (!hasOwn) {
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor"))
        return false;
      if (unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
        Object.defineProperty(m, k, { enumerable: true, configurable: true, writable: true });
      }
      m[k] = {
        t: i < key.length - 1 && type === 2 ? 3 : type,
        d: false,
        i: 0,
        c: /* @__PURE__ */ Object.create(null)
      };
    }
  }
  state = m[k];
  if (state.t !== type && !(type === 1 && state.t === 3)) {
    return null;
  }
  if (type === 2) {
    if (!state.d) {
      state.d = true;
      t[k] = [];
    }
    t[k].push(t = /* @__PURE__ */ Object.create(null));
    state.c[state.i++] = state = { t: 1, d: false, i: 0, c: /* @__PURE__ */ Object.create(null) };
  }
  if (state.d) {
    return null;
  }
  state.d = true;
  if (type === 1) {
    t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
  } else if (type === 0 && hasOwn) {
    return null;
  }
  return [k, t, state.c];
}
function validateTablePeek(ctx, peek, ptr) {
  if (peek === null || ctx.uk === 2)
    TomlError.x(peek === null ? "trying to redefine an already defined table or value" : "document contains an unsafe property", ctx, ptr);
}
function parse(toml, options = {}) {
  let ctx = {
    s: toml,
    p: 0,
    d: options.maxDepth ?? 1e3,
    bi: options.integersAsBigInt ?? false,
    ld: options.useLegacyDate ?? true,
    uk: options.unsafeKeyBehaviour === "throw" ? 2 : options.unsafeKeyBehaviour === "drop" ? 1 : 0
  };
  let res = /* @__PURE__ */ Object.create(null);
  let meta = /* @__PURE__ */ Object.create(null);
  let tmp;
  let skipping = false;
  let tbl = res;
  let m = meta;
  if (toml.charCodeAt(0) === 65279)
    ctx.p++;
  skipVoid(ctx);
  while (ctx.p < toml.length) {
    if (toml.charCodeAt(ctx.p) === 91) {
      let isTableArray = toml.charCodeAt(++ctx.p) === 91;
      tmp = ctx.p += +isTableArray;
      skipping = false;
      let k = parseKey(
        ctx,
        93
        /* ] */
      );
      if (isTableArray) {
        if (toml.charCodeAt(ctx.p) !== 93) {
          TomlError.x("expected end of table array declaration", ctx);
        }
        ctx.p++;
      }
      let p = peekTable(
        ctx,
        k,
        res,
        meta,
        isTableArray ? 2 : 1
        /* Type.EXPLICIT */
      );
      if (!p) {
        validateTablePeek(ctx, p, tmp);
        skipping = true;
      } else {
        m = p[2];
        tbl = p[1];
      }
    } else {
      tmp = ctx.p;
      let k = parseKey(ctx);
      let p = peekTable(
        ctx,
        k,
        tbl,
        m,
        0
        /* Type.DOTTED */
      );
      if (!p && !skipping)
        validateTablePeek(ctx, p, tmp);
      skipVoid(ctx, true, true);
      let v = extractValue(ctx, void 0);
      if (p && !skipping)
        p[1][p[0]] = v;
    }
    skipVoid(ctx, true);
    if (ctx.p < toml.length && (tmp = toml.charCodeAt(ctx.p)) !== 10 && (tmp !== 13 || toml.charCodeAt(ctx.p + 1) !== 10)) {
      TomlError.x("each key-value declaration must be followed by an end-of-line", ctx);
    }
    skipVoid(ctx);
  }
  return res;
}

// node_modules/smol-toml/dist/stringify.js
var HAS_WELLFORMED = !!"".isWellFormed;

// .typescript-build/src/engineering/codex-implementer.mjs
var profileName = "agentkit-implementer";
var role = "implementer";
var efforts = /* @__PURE__ */ new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
var profileSource = fileURLToPath(new URL("../../hooks/runtime/profiles/codex", import.meta.url));
var ProfileUnavailable = class extends Error {
};
function read(directory, name) {
  if (!/^[a-z][a-z0-9-]*$/u.test(name))
    throw new Error(`Invalid Codex profile name: ${JSON.stringify(name)}`);
  const source = join(directory, `${name}.config.toml`);
  if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
    throw new ProfileUnavailable(`Codex profile ${JSON.stringify(name)} is unavailable at ${source}`);
  }
  let config;
  try {
    config = parse(readFileSync(source, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read Codex profile ${JSON.stringify(name)}: ${String(error)}`, { cause: error });
  }
  const unknown = Object.keys(config).filter((key) => key !== "model" && key !== "model_reasoning_effort").sort();
  if (unknown.length)
    throw new Error(`Unsupported Codex profile settings: ${unknown.join(", ")}`);
  const { model, model_reasoning_effort: reasoningEffort } = config;
  if (typeof model !== "string" || !model.trim())
    throw new Error("Codex profile requires a non-empty model");
  if (typeof reasoningEffort !== "string" || !efforts.has(reasoningEffort)) {
    throw new Error("Codex profile requires a supported model_reasoning_effort");
  }
  return { name, model, reasoningEffort, source };
}
function loadProfile(directory = profileSource, { name = profileName, fallback } = {}) {
  try {
    return { requestedName: name, role, ...read(directory, name) };
  } catch (error) {
    if (!(error instanceof ProfileUnavailable) || fallback === void 0)
      throw error;
    return { requestedName: name, role, ...read(directory, fallback) };
  }
}
function dispatchEvidence(profile, { observedModel, observedEffort } = {}) {
  return {
    requested_role: profile.role,
    profile_requested: profile.requestedName,
    profile_resolved: profile.name,
    model_requested: profile.model,
    effort_requested: profile.reasoningEffort,
    model_observed: observedModel || "unknown",
    effort_observed: observedEffort || "unknown"
  };
}

// .typescript-build/src/engineering/ticket-execution-record.mjs
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync as readFileSync2, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
var wait = new Int32Array(new SharedArrayBuffer(4));
var unavailable = (error, code) => isRecord(error) && error.code === code;
function readIfPresent(path) {
  try {
    return readFileSync2(path, "utf8");
  } catch (error) {
    if (!unavailable(error, "ENOENT"))
      throw error;
    return void 0;
  }
}
function reclaimDeadOwner(lock) {
  const content = readIfPresent(lock);
  const [, pid, token] = content?.match(/^([1-9][0-9]*) ([a-f0-9-]+)$/) ?? [];
  if (!pid || !token)
    return;
  try {
    process.kill(Number(pid), 0);
    return;
  } catch (error) {
    if (!unavailable(error, "ESRCH"))
      return;
  }
  const recovery = `${lock}.reap-${token}`;
  try {
    linkSync(lock, recovery);
  } catch (error) {
    if (!unavailable(error, "EEXIST") && !unavailable(error, "ENOENT"))
      throw error;
    return;
  }
  try {
    if (readIfPresent(recovery) === content && readIfPresent(lock) === content)
      unlinkSync(lock);
  } finally {
    rmSync(recovery, { force: true });
  }
}
var ExecutionRecord = class {
  path;
  decode;
  constructor(path, decode) {
    this.path = path;
    this.decode = decode;
  }
  load() {
    const text = readIfPresent(this.path);
    return text === void 0 ? void 0 : this.decode(JSON.parse(text));
  }
  locked(action, beforeLoad) {
    mkdirSync(dirname(this.path), { recursive: true });
    const lock = `${this.path}.node-lock`;
    const token = randomUUID();
    const owner = `${lock}.${token}`;
    writeFileSync(owner, `${process.pid} ${token}`, { flag: "wx", mode: 384 });
    try {
      const cutoff = Date.now() + 3e4;
      for (; ; ) {
        try {
          linkSync(owner, lock);
          break;
        } catch (error) {
          if (!unavailable(error, "EEXIST"))
            throw error;
          reclaimDeadOwner(lock);
          if (Date.now() >= cutoff)
            throw new Error(`Ticket execution record is locked: ${this.path}`);
          Atomics.wait(wait, 0, 0, 25);
        }
      }
      try {
        beforeLoad?.();
        return action(this.load());
      } finally {
        unlinkSync(lock);
      }
    } finally {
      rmSync(owner, { force: true });
    }
  }
  save(record) {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    try {
      const descriptor = openSync(temporary, "wx", 384);
      try {
        writeFileSync(descriptor, JSON.stringify(record, null, 2) + "\n");
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
      renameSync(temporary, this.path);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
};

// .typescript-build/src/engineering/ticket-execution-tickets.mjs
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
var { readFolder, validateTickets } = createRequire(import.meta.url)("../../skills/design/scripts/to-tickets/validate-tickets.mjs");
function fingerprint(value) {
  return createHash("sha256").update(value).digest("hex");
}
function readTickets(directory) {
  const texts = readFolder(directory);
  const { problems, tickets: validated } = validateTickets(texts);
  const tickets = {};
  const payload = [];
  for (const { name, blockers } of validated) {
    const text = texts[name];
    if (typeof text !== "string")
      throw new Error("Ticket validator returned unreadable input");
    tickets[name.slice(0, 2)] = { file: name, text, blockers, status: "pending" };
    payload.push(`${name}\0${text}`);
  }
  return { tickets, problems, digest: fingerprint(payload.join("\n")) };
}

// .typescript-build/src/engineering/ticket-execution-worktree.mjs
import { spawnSync } from "node:child_process";
import { createHash as createHash2, randomUUID as randomUUID2 } from "node:crypto";
import { closeSync as closeSync2, lstatSync, mkdirSync as mkdirSync2, openSync as openSync2, readFileSync as readFileSync3, readlinkSync, realpathSync, statSync as statSync2 } from "node:fs";
import { basename, dirname as dirname2, isAbsolute, join as join2, relative, resolve, sep } from "node:path";
var runCommand = ([binary, ...args], options) => {
  if (!binary)
    throw new Error("Command is required");
  const result = spawnSync(binary, args, {
    cwd: options.cwd,
    input: options.input,
    stdio: ["pipe", options.stdout ?? "pipe", options.stderr ?? "pipe"],
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024
  });
  if (result.error)
    throw result.error;
  if (result.status === null)
    throw new Error(`Command interrupted by ${result.signal ?? "an unknown signal"}`);
  return { exitCode: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};
function resolveExisting(path) {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch (error) {
    if (error.code !== "ENOENT")
      throw error;
    return join2(resolveExisting(dirname2(absolute)), basename(absolute));
  }
}
function sameDirectory(left, right) {
  const a = statSync2(left, { bigint: true });
  const b = statSync2(right, { bigint: true });
  return a.dev === b.dev && a.ino === b.ino;
}
var TicketWorktree = class {
  repository;
  run;
  parent;
  constructor(repository, run) {
    this.repository = repository;
    this.run = run;
    this.parent = join2(dirname2(repository), `.${basename(repository)}-ticket-worktrees`);
  }
  ensure(existing) {
    if (existing) {
      this.validate(existing);
      return existing;
    }
    const path = join2(this.parent, randomUUID2());
    mkdirSync2(this.parent, { recursive: true });
    const result = this.run(["git", "worktree", "add", "--detach", path, "HEAD"], { cwd: this.repository });
    if (result.exitCode)
      throw new Error(`Cannot create isolated ticket worktree: ${result.stderr}`);
    this.validate(path);
    return path;
  }
  validate(path) {
    if (!sameDirectory(dirname2(resolveExisting(path)), this.parent) || !statSync2(path, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error("Persisted ticket worktree is outside its owned worktree directory");
    }
    if (!sameDirectory(this.commonDirectory(path), this.commonDirectory(this.repository))) {
      throw new Error("Persisted ticket worktree belongs to a different checkout");
    }
  }
  snapshot(path) {
    const head = this.git(path, "rev-parse", "HEAD").trim();
    const tracked = this.git(path, "diff", "--binary", head);
    const paths = this.git(path, "ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
    const digest = createHash2("sha256");
    const hashPart = (part) => {
      digest.update(createHash2("sha256").update(part).digest());
    };
    hashPart(head);
    hashPart(tracked);
    for (const name of paths) {
      const entry = join2(path, name);
      const isOutside = (target2) => {
        const offset = relative(path, target2);
        return !offset || isAbsolute(offset) || offset === ".." || offset.startsWith(`..${sep}`);
      };
      const stat = lstatSync(entry);
      const target = stat.isSymbolicLink() ? readlinkSync(entry) : void 0;
      if (isOutside(resolveExisting(target === void 0 ? entry : resolve(dirname2(entry), target)))) {
        throw new Error("Untracked path escapes the ticket worktree");
      }
      hashPart(name);
      if (target !== void 0) {
        hashPart("symlink");
        hashPart(target);
      } else if (stat.isFile()) {
        hashPart(stat.mode & 64 ? "executable" : "file");
        hashPart(readFileSync3(entry));
      } else {
        hashPart("other");
      }
    }
    for (const name of this.git(path, "diff", "--name-only", head).split("\n").filter(Boolean)) {
      if (!paths.includes(name))
        paths.push(name);
    }
    return { fingerprint: digest.digest("hex"), paths, tracked_diff: tracked, head };
  }
  git(cwd, ...args) {
    const result = this.run(["git", ...args], { cwd });
    if (result.exitCode)
      throw new Error(`Cannot inspect ticket worktree: ${result.stderr}`);
    return result.stdout.replace(/\r\n?/g, "\n");
  }
  commonDirectory(cwd) {
    const result = this.run(["git", "rev-parse", "--git-common-dir"], { cwd });
    if (result.exitCode)
      throw new Error(`Cannot verify ticket worktree ownership: ${result.stderr}`);
    return resolveExisting(resolve(cwd, result.stdout.trim()));
  }
};
function withLogs(output, error, action) {
  mkdirSync2(dirname2(output), { recursive: true });
  const out = openSync2(output, "w", 384);
  try {
    if (!error)
      return action(out, out);
    const err = openSync2(error, "w", 384);
    try {
      return action(out, err);
    } finally {
      closeSync2(err);
    }
  } finally {
    closeSync2(out);
  }
}
function runGate(repository, command, { commandRunner = runCommand, outputPath } = {}) {
  if (!command.length)
    throw new Error("Verification command is required");
  const result = outputPath === void 0 ? commandRunner(command, { cwd: repository }) : withLogs(outputPath, void 0, (stdout, stderr) => commandRunner(command, { cwd: repository, stdout, stderr }));
  const output = outputPath === void 0 ? result.stdout + result.stderr : readFileSync3(outputPath, "utf8");
  return { passed: result.exitCode === 0, exit_code: result.exitCode, command, output, log: outputPath ?? "" };
}

// .typescript-build/src/engineering/ticket-preflight.mjs
import { lstatSync as lstatSync2, readFileSync as readFileSync4, realpathSync as realpathSync2, statSync as statSync3 } from "node:fs";
import { isAbsolute as isAbsolute2, relative as relative2, resolve as resolve2, sep as sep2 } from "node:path";
var RECEIPT = ".preflight.json";
var isReceipt = (value) => typeof value === "object" && value !== null && !Array.isArray(value) && value.version === 1 && ["feature", "repository", "repository_identity", "design_fingerprint", "plan_fingerprint", "ticket_directory", "ticket_fingerprint"].every((key) => typeof value[key] === "string");
function inside(root, path) {
  const relativePath = relative2(root, path);
  if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${sep2}`) || isAbsolute2(relativePath))
    return void 0;
  return relativePath.split(sep2).join("/");
}
function ticketScope(directory) {
  const { tickets, problems } = readTickets(directory);
  if (problems.length)
    throw new Error(`ticket graph is invalid: ${problems.join("; ")}`);
  for (const ticket of Object.values(tickets)) {
    if (!lstatSync2(resolve2(directory, ticket.file)).isFile()) {
      throw new Error(`${ticket.file}: ticket must be a regular file`);
    }
  }
  const scope = Object.entries(tickets).sort(([left], [right]) => left.localeCompare(right)).map(([, ticket]) => {
    const lines = ticket.text.split("\n");
    const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
    const approvedText = lines.slice(0, done < 0 ? lines.length : done).filter((line) => !/^\*\*Status:\*\*/.test(line)).map((line) => line.replace(/^([ \t]*[-*+][ \t]+)\[[ xX]\]/, "$1[ ]")).join("\n");
    return { file: ticket.file, text: approvedText };
  });
  return fingerprint(JSON.stringify(scope));
}
function regularText(path, label) {
  let metadata;
  try {
    metadata = lstatSync2(path);
  } catch (error) {
    throw new Error(`cannot read ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!metadata.isFile())
    throw new Error(`${label} must be a regular file`);
  try {
    return readFileSync4(path, "utf8").replace(/\r\n?/g, "\n");
  } catch (error) {
    throw new Error(`cannot read ${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function approval(status, name) {
  const pattern = new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*([^\\r\\n]*?)[ \\t]*$`, "gm");
  const matches = [...status.matchAll(pattern)];
  if (!matches.length)
    throw new Error(`status.md is missing **${name}:**`);
  if (matches.length !== 1)
    throw new Error(`status.md must contain exactly one **${name}:** marker`);
  return matches[0]?.[1]?.trim() ?? "";
}
function snapshot(repository, featureArgument) {
  const repositoryPath = realpathSync2(repository);
  const featurePath = realpathSync2(isAbsolute2(featureArgument) ? featureArgument : resolve2(repositoryPath, featureArgument));
  const feature = inside(repositoryPath, featurePath);
  if (!feature || !/^\.scratch\/[^/]+$/.test(feature) || !statSync3(featurePath).isDirectory()) {
    throw new Error("feature folder must be a canonical .scratch/<feature> directory inside the current checkout");
  }
  const status = regularText(resolve2(featurePath, "status.md"), "status.md");
  const approvals = { design: approval(status, "Design approval"), tickets: approval(status, "Ticket approval") };
  const design = regularText(resolve2(featurePath, "design.md"), "design.md");
  if (!design.trim())
    throw new Error("design.md is empty");
  const plan = regularText(resolve2(featurePath, "plan.md"), "plan.md");
  if (!/^Run mode: tickets\.$/m.test(plan))
    throw new Error("plan.md must declare `Run mode: tickets.`");
  const ticketDirectories = ["issues", "tasks"].filter((name) => {
    try {
      return statSync3(resolve2(featurePath, name)).isDirectory();
    } catch {
      return false;
    }
  });
  if (ticketDirectories.length !== 1) {
    throw new Error(ticketDirectories.length ? "feature folder has ambiguous ticket directories: issues and tasks" : "feature folder must contain an issues/ or tasks/ ticket directory");
  }
  const ticketPath = realpathSync2(resolve2(featurePath, ticketDirectories[0]));
  if (!inside(featurePath, ticketPath) || !statSync3(ticketPath).isDirectory()) {
    throw new Error("ticket directory must resolve inside the feature folder");
  }
  const ticketFingerprint = ticketScope(ticketPath);
  return {
    approval: approvals,
    snapshot: {
      feature,
      design_fingerprint: fingerprint(design),
      plan_fingerprint: fingerprint(plan),
      ticket_directory: ticketDirectories[0],
      ticket_fingerprint: ticketFingerprint
    }
  };
}
function readReceipt(path) {
  const metadata = receiptStat(path);
  if (!metadata)
    return void 0;
  const owner = typeof process.getuid === "function" ? metadata.uid === process.getuid() : true;
  if (!metadata.isFile() || metadata.nlink !== 1 || !owner) {
    throw new Error("preflight receipt must be a regular file owned by the current user");
  }
  let value;
  try {
    value = JSON.parse(readFileSync4(path, "utf8"));
  } catch (error) {
    throw new Error(`preflight receipt is unreadable: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isReceipt(value))
    throw new Error("preflight receipt has an unsupported format");
  return value;
}
function receiptStat(path) {
  try {
    return lstatSync2(path);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")
      return void 0;
    throw error;
  }
}
function compareReceipt(previous, current) {
  if (previous.feature !== current.feature)
    throw new Error("feature folder moved within the checkout; use its recorded location");
  if (previous.design_fingerprint !== current.design_fingerprint)
    throw new Error("approved design changed since preflight");
  if (previous.plan_fingerprint !== current.plan_fingerprint)
    throw new Error("approved plan changed since preflight");
  if (previous.ticket_directory !== current.ticket_directory)
    throw new Error("approved ticket directory changed since preflight");
  if (previous.ticket_fingerprint !== current.ticket_fingerprint)
    throw new Error("approved ticket scope changed since preflight");
}
function checkFeaturePreflight(featureArgument, snapshotMode = false, cwd = process.cwd()) {
  const rootResult = runCommand(["git", "rev-parse", "--show-toplevel"], { cwd });
  if (rootResult.exitCode !== 0)
    throw new Error(`cannot find the current Git checkout: ${rootResult.stderr.trim()}`);
  const repository = realpathSync2(rootResult.stdout.trim());
  const commonResult = runCommand(["git", "rev-parse", "--git-common-dir"], { cwd: repository });
  if (commonResult.exitCode !== 0)
    throw new Error(`cannot identify the current Git repository: ${commonResult.stderr.trim()}`);
  const repositoryIdentity = realpathSync2(resolve2(repository, commonResult.stdout.trim()));
  const { snapshot: current, approval: approvals } = snapshot(repository, featureArgument);
  const featurePath = resolve2(repository, current.feature);
  const receiptPath = resolve2(featurePath, RECEIPT);
  const receipt = { version: 1, ...current, repository, repository_identity: repositoryIdentity };
  const record = new ExecutionRecord(receiptPath, (value) => {
    if (!isReceipt(value))
      throw new Error("preflight receipt has an unsupported format");
    return value;
  });
  const created = record.locked((previous) => {
    if (snapshotMode) {
      if (approvals.design !== "approved")
        throw new Error("status.md must record design approval before snapshot capture");
      if (previous) {
        if (previous.repository_identity !== repositoryIdentity)
          throw new Error("preflight receipt belongs to a different Git repository");
        try {
          compareReceipt(previous, current);
        } catch (error) {
          throw new Error(`existing preflight snapshot does not match; after renewed approval, archive ${current.feature}/${RECEIPT} before capturing a revised scope (${error instanceof Error ? error.message : String(error)})`);
        }
        return false;
      }
      if (approvals.tickets !== "pending") {
        throw new Error("a new snapshot requires **Ticket approval:** pending before the tickets are presented for approval");
      }
      record.save(receipt);
      return true;
    }
    if (!previous)
      throw new Error(`preflight snapshot is missing; capture it before presenting tickets with: ticket-execution.mjs preflight ${current.feature} --snapshot`);
    if (previous.repository_identity !== repositoryIdentity)
      throw new Error("preflight receipt belongs to a different Git repository");
    compareReceipt(previous, current);
    if (approvals.design !== "approved")
      throw new Error("status.md must record **Design approval:** approved");
    if (approvals.tickets !== "approved")
      throw new Error("status.md must record **Ticket approval:** approved");
    return false;
  }, () => {
    readReceipt(receiptPath);
  });
  return { feature: current.feature, created };
}

// .typescript-build/src/engineering/ticket-execution.mjs
var InvalidTransition = class extends Error {
};
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var gateCommand = ["make", "test"];
var isIoError = (error) => isRecord(error) && typeof error.code === "string";
var textOf = (error) => error instanceof Error ? error.message : String(error);
var isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
function decodeState(input) {
  if (!isRecord(input) || input.version !== 1 || typeof input.repository !== "string" || typeof input.created_at !== "string" || !isRecord(input.tickets) || !isRecord(input.attempts)) {
    throw new Error("Invalid ticket execution record");
  }
  for (const [id, ticket] of Object.entries(input.tickets)) {
    if (!/^[0-9]{2}$/.test(id) || !isRecord(ticket) || typeof ticket.file !== "string" || typeof ticket.text !== "string" || typeof ticket.status !== "string" || !isTextList(ticket.blockers) || ticket.blockers.some((blocker) => !/^[0-9]{2}$/.test(blocker))) {
      throw new Error("Invalid ticket in execution record");
    }
  }
  for (const [id, attempt] of Object.entries(input.attempts)) {
    if (!/^[a-f0-9-]{36}$/.test(id) || !isRecord(attempt) || typeof attempt.ticket !== "string" || typeof attempt.status !== "string" || typeof attempt.worktree !== "string" || typeof attempt.dispatch_log !== "string" || !isTextList(attempt.command)) {
      throw new Error("Invalid attempt in execution record");
    }
  }
  return input;
}
function relatedLog(path, suffix) {
  return path.replace(/\.[^.]+$/, suffix);
}
var TicketRunner = class {
  options;
  repository;
  ticketDirectory;
  statePath;
  commandRunner;
  state;
  record;
  worktree;
  codexBinary;
  constructor(repository, ticketDirectory, statePath, options = {}) {
    this.options = options;
    this.repository = resolveExisting(repository);
    this.ticketDirectory = resolveExisting(ticketDirectory);
    this.statePath = resolveExisting(statePath);
    this.commandRunner = options.commandRunner ?? runCommand;
    this.codexBinary = options.codexBinary ?? "codex";
    this.worktree = new TicketWorktree(this.repository, (command, config) => this.commandRunner(command, config));
    this.record = new ExecutionRecord(this.statePath, decodeState);
    this.state = this.record.load() ?? this.emptyState();
  }
  emptyState() {
    return { version: 1, repository: this.repository, tickets: {}, attempts: {}, created_at: now() };
  }
  locked(action) {
    return this.record.locked((record) => {
      this.state = record ?? this.emptyState();
      return action();
    });
  }
  save() {
    this.record.save(this.state);
  }
  setStatus(status) {
    this.state.status = status;
    this.save();
    return status;
  }
  start(options = {}) {
    return this.locked(() => this.startLocked(options));
  }
  startLocked({ scopeApproved, ticketsApproved, planOnly, approvedScope }) {
    const state = this.state;
    if (state.repository !== this.repository)
      return this.setStatus("checkout-mismatch");
    if (state.worktree_path) {
      try {
        this.worktree.validate(state.worktree_path);
      } catch (error) {
        state.worktree_error = textOf(error);
        return this.setStatus("worktree-error");
      }
    }
    if (scopeApproved !== void 0)
      state.scope_approved = scopeApproved;
    if (ticketsApproved !== void 0)
      state.tickets_approved = ticketsApproved;
    if (approvedScope !== void 0) {
      const digest2 = fingerprint(approvedScope);
      if (state.approved_scope_fingerprint !== void 0 && state.approved_scope_fingerprint !== digest2) {
        return this.setStatus("scope-fingerprint-changed");
      }
      state.approved_scope_fingerprint = digest2;
      state.approved_scope = approvedScope;
    }
    if (state.scope_approved !== true)
      return this.setStatus("authorization-required");
    if (planOnly)
      return this.setStatus("plan-only");
    if (state.tickets_approved !== true)
      return this.setStatus("ticket-approval-required");
    if (!state.approved_scope_fingerprint)
      return this.setStatus("scope-fingerprint-required");
    const { tickets, problems, digest } = readTickets(this.ticketDirectory);
    if (problems.length) {
      state.validation_errors = problems;
      return this.setStatus("tickets-invalid");
    }
    if (state.ticket_fingerprint && state.ticket_fingerprint !== digest)
      return this.setStatus("ticket-fingerprint-changed");
    if (state.ticket_directory && state.ticket_directory !== this.ticketDirectory)
      return this.setStatus("ticket-directory-changed");
    const existing = Object.values(state.tickets);
    if (existing.length) {
      if (Object.values(state.attempts).some((item) => ["dispatching", "worker-interrupted"].includes(item.status))) {
        return this.setStatus("attempt-unknown");
      }
      if (existing.some((item) => item.status === "worker-error"))
        return this.setStatus("worker-error");
      if (existing.some((item) => item.status === "running"))
        return this.setStatus("resumed");
      if (existing.every((item) => item.status === "complete"))
        return this.setStatus("complete");
    } else {
      state.tickets = tickets;
      state.ticket_directory = this.ticketDirectory;
      state.ticket_fingerprint = digest;
      delete state.validation_errors;
    }
    return this.setStatus("ready");
  }
  readyTicket() {
    const { status, tickets } = this.state;
    if (status !== "ready" && status !== "resumed")
      return void 0;
    if (Object.values(tickets).some((item) => ["running", "verification-failed", "worker-error"].includes(item.status)))
      return void 0;
    return Object.keys(tickets).sort().find((number) => {
      const ticket = tickets[number];
      return ticket?.status === "pending" && ticket.blockers.every((blocker) => tickets[blocker]?.status === "complete");
    });
  }
  requireApprovedScope() {
    const state = this.state;
    if (state.repository !== this.repository)
      throw new InvalidTransition("Approved execution state belongs to a different checkout");
    if (state.scope_approved !== true || state.tickets_approved !== true || !state.approved_scope || fingerprint(state.approved_scope) !== state.approved_scope_fingerprint) {
      throw new InvalidTransition("Dispatch, review, and verification require the approved scope");
    }
    if (state.ticket_directory !== this.ticketDirectory)
      throw new InvalidTransition("Approved execution state belongs to a different ticket directory");
    const { tickets, problems, digest } = readTickets(this.ticketDirectory);
    if (problems.length) {
      state.validation_errors = problems;
      this.setStatus("tickets-invalid");
      throw new InvalidTransition("Approved tickets no longer pass validation");
    }
    if (digest !== state.ticket_fingerprint) {
      this.setStatus("ticket-fingerprint-changed");
      throw new InvalidTransition("Approved ticket contents changed");
    }
    if (Object.keys(state.tickets).length !== Object.keys(tickets).length || Object.entries(state.tickets).some(([id, item]) => tickets[id]?.blockers.join(",") !== item.blockers.join(","))) {
      throw new InvalidTransition("Persisted ticket dependencies do not match approved tickets");
    }
    return tickets;
  }
  activeAttempt(ticket) {
    const item = this.state.tickets[ticket];
    return item?.status === "running" ? item.attempt_id : void 0;
  }
  ensureWorktree() {
    const worktree = this.worktree.ensure(this.state.worktree_path);
    if (!this.state.worktree_path) {
      this.state.worktree_path = worktree;
      this.save();
    }
    return worktree;
  }
  dispatchNext(brief) {
    return this.locked(() => this.dispatchLocked(brief));
  }
  dispatchLocked(brief) {
    this.requireApprovedScope();
    const number = this.readyTicket();
    if (!number)
      return void 0;
    if (!new RegExp(`^Ticket\\s+${number}\\b`, "im").test(brief) || !/^Owned files:\s*\S/im.test(brief)) {
      throw new Error("Bounded brief must name the ticket and list its owned files");
    }
    let profile;
    try {
      profile = loadProfile(this.options.profileDirectory);
    } catch (error) {
      this.state.profile_error = textOf(error);
      this.setStatus("profile-unavailable");
      return void 0;
    }
    const approved = this.requireApprovedScope()[number];
    const ticket = this.state.tickets[number];
    if (!approved || !ticket)
      throw new InvalidTransition("Approved ticket disappeared before dispatch");
    let worktree, baseline;
    try {
      worktree = this.ensureWorktree();
      baseline = this.worktree.snapshot(worktree);
    } catch (error) {
      this.state.worktree_error = textOf(error);
      this.setStatus("worktree-error");
      return void 0;
    }
    const attemptId = randomUUID3();
    const log = join3(dirname3(this.statePath), "attempts", `${number}-${attemptId}.jsonl`);
    const stderr = relatedLog(log, ".stderr.log");
    const command = [
      this.codexBinary,
      "exec",
      "--cd",
      worktree,
      "--model",
      profile.model,
      "-c",
      `model_reasoning_effort="${profile.reasoningEffort}"`,
      "--json",
      "-"
    ];
    const started = now();
    ticket.baseline ??= baseline;
    Object.assign(ticket, { status: "running", attempt_id: attemptId, started_at: started, dispatch_log: log, text: approved.text });
    const attempt = {
      ticket: number,
      status: "dispatching",
      profile: dispatchEvidence(profile),
      dispatch_log: log,
      started_at: started,
      worktree,
      worktree_isolated: true,
      command
    };
    this.state.attempts[attemptId] = attempt;
    this.setStatus("resumed");
    const claim = { ticket: number, attempt_id: attemptId, dispatch_log: log };
    try {
      this.requireApprovedScope();
    } catch (error) {
      if (!(error instanceof InvalidTransition))
        throw error;
      Object.assign(attempt, { status: "authorization-error", error: textOf(error) });
      ticket.status = "authorization-error";
      this.setStatus("authorization-error");
      return claim;
    }
    const prompt = `Implement approved ticket ${number}.

Ticket acceptance criteria:
${ticket.text}

Bounded brief and owned files:
${brief}
`;
    try {
      const result = withLogs(log, stderr, (stdout, stderrFd) => this.commandRunner(command, { cwd: worktree, input: prompt, stdout, stderr: stderrFd }));
      const failed = result.exitCode !== 0;
      Object.assign(attempt, {
        status: failed ? "worker-error" : "worker-returned",
        worker_exit_code: result.exitCode,
        stderr_log: stderr,
        finished_at: now()
      });
      ticket.worker_result = { exit_code: result.exitCode, log };
      if (failed)
        ticket.status = this.state.status = "worker-error";
      this.save();
    } catch (error) {
      const io = isIoError(error);
      Object.assign(attempt, { status: io ? "dispatch-error" : "worker-interrupted", error: textOf(error), finished_at: now() });
      if (io)
        ticket.status = "worker-error";
      this.setStatus(io ? "worker-error" : "attempt-unknown");
      if (!io)
        throw error;
    }
    return claim;
  }
  attempt(ticket, id) {
    const attempt = this.state.attempts[id];
    const item = this.state.tickets[ticket];
    if (!attempt || !item || attempt.ticket !== ticket || item.attempt_id !== id) {
      throw new InvalidTransition("Unknown or stale ticket attempt");
    }
    return { attempt, item };
  }
  runReview(ticket, attemptId) {
    return this.locked(() => this.reviewLocked(ticket, attemptId));
  }
  reviewLocked(ticket, attemptId) {
    this.requireApprovedScope();
    const { attempt, item } = this.attempt(ticket, attemptId);
    if (attempt.worker_exit_code !== 0 || ![
      "worker-returned",
      "review-failed",
      "reviewer-error",
      "review-required",
      "reviewer-interrupted",
      "reviewing"
    ].includes(attempt.status)) {
      throw new InvalidTransition("Review requires a successful worker result");
    }
    const worktree = this.ensureWorktree();
    if (!sameDirectory(attempt.worktree, worktree)) {
      throw new InvalidTransition("Review attempt does not belong to the approved worktree");
    }
    const changes = this.worktree.snapshot(worktree);
    const { baseline } = item;
    const log = join3(dirname3(this.statePath), "attempts", `${ticket}-${attemptId}.review.jsonl`);
    const schema = relatedLog(log, ".schema.json");
    const resultPath = relatedLog(log, ".result.json");
    mkdirSync3(dirname3(schema), { recursive: true });
    writeFileSync2(schema, JSON.stringify({
      type: "object",
      required: ["approved", "findings"],
      additionalProperties: false,
      properties: { approved: { type: "boolean" }, findings: { type: "array", items: { type: "string" } } }
    }, null, 2) + "\n", { mode: 384 });
    if (!baseline || changes.fingerprint === baseline.fingerprint) {
      delete attempt.review;
      delete item.review;
      attempt.status = "reviewer-error";
      attempt.review_run = { error: "No changes are verifiable against the ticket baseline", at: now() };
      this.setStatus("reviewer-error");
      return attempt.review_run;
    }
    const prompt = `Review ticket ${ticket} changes against this approved scope:
${this.state.approved_scope}

Approved ticket and acceptance criteria:
${item.text}

Paths already changed before this ticket: ${JSON.stringify(baseline.paths)}
Git HEAD before this ticket: ${baseline.head}
Tracked diff before this ticket:
${baseline.tracked_diff}

Compare the current worktree with that baseline. Credit only changes for this ticket.
Approve only if the changes are correct and the repository gate is not being assumed. Return every actionable finding. No findings means an empty list.`;
    const command = [
      this.codexBinary,
      "exec",
      "--cd",
      worktree,
      "--sandbox",
      "read-only",
      "--json",
      "--output-schema",
      schema,
      "--output-last-message",
      resultPath,
      "-"
    ];
    const stderr = relatedLog(log, ".stderr.log");
    rmSync2(resultPath, { force: true });
    delete attempt.review;
    delete item.review;
    delete attempt.verification;
    delete item.verification;
    Object.assign(attempt, { status: "reviewing", review_change_fingerprint: changes.fingerprint, review_change_paths: changes.paths });
    this.save();
    let result;
    try {
      result = withLogs(log, stderr, (stdout, err) => this.commandRunner(command, { cwd: worktree, input: prompt, stdout, stderr: err }));
    } catch (error) {
      const io = isIoError(error);
      attempt.review_run = { command, reviewer: "codex-exec-review", log, stderr_log: stderr, error: textOf(error), at: now() };
      attempt.status = io ? "reviewer-error" : "reviewer-interrupted";
      this.setStatus(attempt.status);
      if (!io)
        throw error;
      return attempt.review_run;
    }
    const evidence = {
      command,
      exit_code: result.exitCode,
      log,
      result: resultPath,
      stderr_log: stderr,
      reviewer: "codex-exec-review",
      change_fingerprint: changes.fingerprint,
      changed_paths: changes.paths,
      at: now()
    };
    if (this.worktree.snapshot(worktree).fingerprint !== changes.fingerprint) {
      evidence.error = "Ticket changes changed during review";
    } else if (result.exitCode === 0 && statSync4(resultPath, { throwIfNoEntry: false })?.isFile()) {
      try {
        const verdict = JSON.parse(readFileSync5(resultPath, "utf8"));
        if (!isRecord(verdict) || typeof verdict.approved !== "boolean" || !isTextList(verdict.findings)) {
          throw new Error("Invalid review verdict");
        }
        evidence.passed = verdict.approved && verdict.findings.length === 0;
        evidence.findings = verdict.findings;
      } catch {
        evidence.error = "Reviewer did not return the required verdict";
      }
    } else {
      evidence.error = result.stderr || `Reviewer exited with status ${result.exitCode}`;
    }
    attempt.review_run = evidence;
    if (evidence.passed !== void 0) {
      attempt.review = item.review = evidence;
      attempt.status = evidence.passed ? "review-passed" : "review-failed";
    } else {
      attempt.status = this.state.status = "reviewer-error";
    }
    this.save();
    return evidence;
  }
  reconcileInterruptedWorker(ticket, attemptId, exitCode, evidence) {
    this.locked(() => {
      const { attempt, item } = this.attempt(ticket, attemptId);
      if (attempt.status !== "dispatching" && attempt.status !== "worker-interrupted") {
        throw new InvalidTransition("Only an interrupted or unknown worker attempt can be reconciled");
      }
      if (!statSync4(attempt.dispatch_log, { throwIfNoEntry: false })?.isFile() || !evidence.trim()) {
        throw new Error("Reconciliation requires the preserved worker log and evidence");
      }
      Object.assign(attempt, {
        status: exitCode === 0 ? "worker-returned" : "worker-error",
        worker_exit_code: exitCode,
        reconciliation_evidence: evidence,
        reconciled_at: now()
      });
      item.worker_result = { exit_code: exitCode, log: attempt.dispatch_log, reconciled: true };
      if (exitCode)
        item.status = "worker-error";
      this.setStatus(exitCode === 0 ? "resumed" : "worker-error");
    });
  }
  retryFailedWorker(ticket, attemptId) {
    this.locked(() => {
      this.requireApprovedScope();
      const { attempt, item } = this.attempt(ticket, attemptId);
      if (item.status !== "worker-error" || !["worker-error", "dispatch-error"].includes(attempt.status)) {
        throw new InvalidTransition("Retry requires a failed worker attempt");
      }
      item.status = "pending";
      delete item.worker_result;
      this.setStatus("ready");
    });
  }
  runVerification(ticket, attemptId) {
    return this.locked(() => this.verificationLocked(ticket, attemptId));
  }
  verificationLocked(ticket, attemptId) {
    this.requireApprovedScope();
    const { attempt, item } = this.attempt(ticket, attemptId);
    const command = [...gateCommand];
    if (!["review-passed", "verification-failed", "verification-error", "verification-interrupted"].includes(attempt.status) || attempt.review?.passed !== true || item.review?.passed !== true) {
      throw new InvalidTransition("Verification requires a passing independent review");
    }
    const worktree = this.ensureWorktree();
    if (!sameDirectory(attempt.worktree, worktree)) {
      throw new InvalidTransition("Verification attempt does not belong to the approved worktree");
    }
    const changes = this.worktree.snapshot(worktree);
    if (changes.fingerprint !== attempt.review_change_fingerprint) {
      delete attempt.review;
      delete item.review;
      attempt.status = "review-required";
      this.setStatus("review-required");
      return { passed: false, error: "Ticket changes changed after review", command };
    }
    const log = join3(dirname3(this.statePath), "attempts", `${ticket}-${attemptId}.verification.log`);
    let result;
    try {
      result = runGate(worktree, command, { commandRunner: this.commandRunner, outputPath: log });
    } catch (error) {
      const io = isIoError(error);
      attempt.verification = { passed: false, command, error: textOf(error), log, at: now() };
      attempt.status = io ? "verification-error" : "verification-interrupted";
      item.status = "verification-failed";
      this.setStatus(attempt.status);
      if (!io)
        throw error;
      return attempt.verification;
    }
    if (this.worktree.snapshot(worktree).fingerprint !== changes.fingerprint) {
      delete attempt.review;
      delete item.review;
      delete attempt.verification;
      delete item.verification;
      attempt.status = "review-required";
      item.status = "running";
      this.setStatus("review-required");
      return { passed: false, error: "Ticket changes changed during verification", command, log };
    }
    item.verification = attempt.verification = { passed: result.passed, command, output: result.output, log, at: now() };
    attempt.status = item.status = result.passed ? "complete" : "verification-failed";
    if (result.passed) {
      this.state.status = Object.values(this.state.tickets).every((candidate) => candidate.status === "complete") ? "complete" : "ready";
    }
    this.save();
    return result;
  }
  executeNext(brief) {
    const claim = this.dispatchNext(brief);
    if (!claim)
      return void 0;
    const attempt = this.state.attempts[claim.attempt_id];
    if (!attempt)
      throw new InvalidTransition("Unknown ticket attempt");
    if (attempt.worker_exit_code !== 0)
      return { status: attempt.status, ...claim };
    const review = this.runReview(claim.ticket, claim.attempt_id);
    if (!review.passed)
      return { status: review.passed === void 0 ? "reviewer-error" : "review-failed", ...claim };
    const verification = this.runVerification(claim.ticket, claim.attempt_id);
    return { status: verification.passed ? "complete" : "verification-failed", ...claim };
  }
};
function main(args) {
  if (!args.length)
    return 0;
  if (args[0] !== "preflight" || args.length !== 2 && args.length !== 3 || args.length === 3 && args[2] !== "--snapshot") {
    console.error("usage: ticket-execution.mjs preflight <feature-folder> [--snapshot]");
    return 2;
  }
  try {
    const snapshot2 = args[2] === "--snapshot";
    const result = checkFeaturePreflight(args[1], snapshot2);
    if (snapshot2)
      console.log(`Feature preflight snapshot ${result.created ? "captured" : "matches"}: ${result.feature}`);
    else
      console.log(`Feature preflight passed: ${result.feature}`);
    return 0;
  } catch (error) {
    console.error(`Feature preflight blocked: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
if (import.meta.main)
  process.exitCode = main(process.argv.slice(2));
export {
  InvalidTransition,
  ProfileUnavailable,
  TicketRunner,
  checkFeaturePreflight,
  dispatchEvidence,
  loadProfile,
  runCommand,
  runGate
};
/*! Bundled license information:

smol-toml/dist/error.js:
smol-toml/dist/primitive.js:
smol-toml/dist/date.js:
smol-toml/dist/extract.js:
smol-toml/dist/util.js:
smol-toml/dist/struct.js:
smol-toml/dist/parse.js:
smol-toml/dist/stringify.js:
smol-toml/dist/index.js:
  (*!
   * Copyright (c) Squirrel Chat et al., All rights reserved.
   * SPDX-License-Identifier: BSD-3-Clause
   *
   * Redistribution and use in source and binary forms, with or without
   * modification, are permitted provided that the following conditions are met:
   *
   * 1. Redistributions of source code must retain the above copyright notice, this
   *    list of conditions and the following disclaimer.
   * 2. Redistributions in binary form must reproduce the above copyright notice,
   *    this list of conditions and the following disclaimer in the
   *    documentation and/or other materials provided with the distribution.
   * 3. Neither the name of the copyright holder nor the names of its contributors
   *    may be used to endorse or promote products derived from this software without
   *    specific prior written permission.
   *
   * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
   * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
   * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
   * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
   * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
   * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
   * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
   * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
   * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
   * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
   *)
*/

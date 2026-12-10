//=======================================================================================
// Spotify Enhance — 信息流广告过滤
// 自动生成，请勿直接编辑。源文件在 src/，构建：node scripts/build.js
//=======================================================================================


const ENV_BODY_BINARY = true;

//=====================================================================================
// Egern 原生模式适配层
//
// Egern 的脚本入口是 export default async function (ctx)，参数从 ctx.env 读；
// 而 Loon / Shadowrocket 用的仍是 Surge 兼容全局（$request / $response / $done /
// $persistentStore / $argument）。为了三端共用同一份脚本主体，这里把 ctx 适配成
// 那几个全局变量，脚本主体一行都不用改。
//
// 参数：env_schema 生成的设置项会以字符串写进 ctx.env，直接作为 $argument 交给脚本；
// 各脚本的 flag() / asBool() 已经能处理 "true" / "false" 字符串。
//=====================================================================================

export default async function (ctx) {
  const plainHeaders = (headers) => {
    const out = {};
    if (!headers) return out;
    if ("function" == typeof headers.forEach) {
      headers.forEach((value, key) => {
        out[key] = value;
      });
      return out;
    }
    for (const key of Object.keys(headers)) out[key] = headers[key];
    return out;
  };

  // ctx 的 body 是只能读一次的流，先整体读出来交给兼容代码按字符串 / 字节处理。
  // 文本脚本按字符串给 body，protobuf / 二进制脚本给字节。
  // 构建时按目标注入 ENV_BODY_BINARY。
  const binaryBody = "undefined" != typeof ENV_BODY_BINARY && ENV_BODY_BINARY;
  const readBody = async (message) => {
    if (!message || !message.body) return undefined;
    try {
      const bytes = new Uint8Array(await message.arrayBuffer());
      return binaryBody ? bytes : new TextDecoder("utf-8").decode(bytes);
    } catch (e) {
      return undefined;
    }
  };

  // 响应阶段脚本不读请求体，跳过 ctx.request.arrayBuffer() 避免额外缓冲与内存占用。
  const requestBody = ctx.response ? undefined : await readBody(ctx.request);
  const responseBody = await readBody(ctx.response);

  const request = ctx.request
    ? { url: ctx.request.url, method: ctx.request.method, headers: plainHeaders(ctx.request.headers), body: requestBody }
    : undefined;
  const rawTrailers =
    ctx.response && (ctx.response.trailers !== undefined ? ctx.response.trailers : ctx.response.h2_trailers);
  const responseTrailers = rawTrailers !== undefined ? plainHeaders(rawTrailers) : undefined;
  const response = ctx.response
    ? Object.assign(
        {
          url: ctx.request && ctx.request.url,
          status: ctx.response.status,
          statusCode: ctx.response.status,
          headers: plainHeaders(ctx.response.headers),
          body: responseBody,
        },
        responseTrailers !== undefined ? { trailers: responseTrailers, h2_trailers: responseTrailers } : {},
      )
    : undefined;

  // $httpClient 的 callback 形式（error, response, data）。
  const httpOptions = (options) => ("string" == typeof options ? { url: options } : options || {});
  const httpCall = (method, options, callback) => {
    const opt = httpOptions(options);
    const isBinary = !!(opt["binary-mode"] || opt.binaryMode);
    Promise.resolve()
      .then(() =>
        ctx.http[method](opt.url, {
          headers: opt.headers,
          body: opt.body,
          timeout: opt.timeout,
        }),
      )
      .then(async (res) => {
        const headers = plainHeaders(res.headers);
        const body = isBinary ? new Uint8Array(await res.arrayBuffer()) : await res.text();
        callback(null, { status: res.status, statusCode: res.status, headers }, body);
      })
      .catch((error) => callback(error || new Error("request failed"), null, null));
  };

  // 数组是 Loon 旧版的位置参数，原样透传，脚本自己按位置还原。
  const $argument = Array.isArray(ctx.env) ? ctx.env : Object.assign({}, ctx.env || {});
  const $request = request;
  const $response = response;
  const $persistentStore = {
    read: (key) => (ctx.storage ? ctx.storage.get(key) : null),
    write: (value, key) => {
      if (ctx.storage) ctx.storage.set(key, value);
      return true;
    },
  };
  const $httpClient = {
    get: (options, callback) => httpCall("get", options, callback),
    post: (options, callback) => httpCall("post", options, callback),
  };

  return await new Promise((resolve) => {
    let settled = false;

    // 把 $done 的返回值翻译成 ctx 的返回值。
    const finish = (value) => {
      if (settled) return;
      settled = true;

      // 请求阶段直接返回本地响应。
      if (value && value.response) {
        resolve(ctx.respond ? ctx.respond(value.response) : value.response);
        return;
      }

      const body = ctx.response ? responseBody : requestBody;

      // 原样放行：body 已经被读走，必须显式还回去，否则请求 / 响应体会变成空。
      if (!value || !Object.keys(value).length) {
        resolve(body === undefined ? undefined : { body });
        return;
      }

      const next = Object.assign({}, value);
      if (next.body === undefined && body !== undefined) next.body = body;
      if (next.h2_trailers !== undefined && next.trailers === undefined) next.trailers = next.h2_trailers;
      resolve(next);
    };

    function $done(value) {
      finish(value);
    }

    try {

(() => {
  "use strict";

  //=====================================================================================
  // protobuf wire —— 三端脚本共用的底层编解码
  //
  // 只做「把一段字节拆成字段列表」「按字段号编码」「varint 读写」，
  // 不建模具体消息。未建模的字段按 raw 原样保留，改不动时最多不生效，
  // 不会把响应写坏。
  //=====================================================================================

  const WIRE_TEXT = new TextEncoder();
  const WIRE_UTF8 = new TextDecoder("utf-8", { fatal: true });

  // varint 用 BigInt 读，避免 64 位字段（时间戳、ID）超过 2^53 后丢低位。
  function wireReadVarint(bytes, state, end) {
    const limit = end === undefined ? bytes.length : end;
    let value = 0n;
    let shift = 0n;
    while (state.i < limit) {
      const byte = bytes[state.i++];
      value |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return value;
      shift += 7n;
      if (shift > 63n) throw new Error("Invalid protobuf varint");
    }
    throw new Error("Truncated protobuf varint");
  }

  // 字段号 / 长度这类小整数走 Number，避免每个字段都分配 BigInt；
  // 真的超过 4 字节时退回 BigInt 保证正确（实际只有超长字段才可能）。
  function wireReadCount(bytes, state, end) {
    const limit = end === undefined ? bytes.length : end;
    const start = state.i;
    let value = 0;
    let shift = 0;
    while (state.i < limit) {
      const byte = bytes[state.i++];
      if (shift < 28) {
        value |= (byte & 0x7f) << shift;
        if (!(byte & 0x80)) return value >>> 0;
        shift += 7;
        continue;
      }
      // 超过 4 字节：退回去用 BigInt 重读整个 varint。
      state.i = start;
      return Number(wireReadVarint(bytes, state, limit));
    }
    throw new Error("Truncated protobuf varint");
  }

  // 只跳过 wire 0 的 varint，不构造 BigInt。字段切分 / 扫描时不需要这个值，
  // 大响应里能省掉每个数值字段一次 BigInt 分配。
  function wireSkipVarint(bytes, state, end) {
    const limit = end === undefined ? bytes.length : end;
    while (state.i < limit) {
      if (!(bytes[state.i++] & 0x80)) return;
    }
    throw new Error("Truncated protobuf varint");
  }

  function wireVarintLength(value) {
    let length = 1;
    while (value >= 0x80n) {
      length++;
      value >>= 7n;
    }
    return length;
  }

  function wireEncodeVarint(value) {
    if ("number" == typeof value && value >= 0 && value <= 0x7fffffff) {
      let n = value | 0;
      const len = n < 0x80 ? 1 : n < 0x4000 ? 2 : n < 0x200000 ? 3 : n < 0x10000000 ? 4 : 5;
      const out = new Uint8Array(len);
      let at = 0;
      while (n >= 0x80) {
        out[at++] = (n & 0x7f) | 0x80;
        n >>>= 7;
      }
      out[at] = n;
      return out;
    }
    let rest = BigInt(value);
    const out = new Uint8Array(wireVarintLength(rest));
    let at = 0;
    while (rest >= 0x80n) {
      out[at++] = Number(rest & 0x7fn) | 0x80;
      rest >>= 7n;
    }
    out[at] = Number(rest);
    return out;
  }

  function wireConcat(parts) {
    let size = 0;
    for (const part of parts) size += part.length;
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  function wireEqual(left, right) {
    if (left === right) return true;
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
    return true;
  }

  // 旧式 group（wire type 3）：从 start 之后开始找匹配的 end group，返回结束位置。
  // Spotify 的元数据响应里偶尔会带 group，不认它的话整条响应只能原样放行。
  function wireSkipGroup(bytes, from, no) {
    const state = { i: from };
    while (state.i < bytes.length) {
      const tag = wireReadCount(bytes, state);
      const inner = tag >>> 3;
      const wire = tag & 7;
      if (!inner) throw new Error("Invalid protobuf field");
      if (wire === 4) {
        if (inner !== no) throw new Error("Mismatched protobuf end group");
        return state.i;
      }
      if (wire === 2) {
        const length = wireReadCount(bytes, state);
        if (length > bytes.length - state.i) throw new Error("Truncated protobuf field");
        state.i += length;
      } else if (wire === 1) {
        state.i += 8;
      } else if (wire === 5) {
        state.i += 4;
      } else if (wire === 0) {
        wireSkipVarint(bytes, state);
      } else if (wire === 3) {
        state.i = wireSkipGroup(bytes, state.i, inner);
      } else {
        throw new Error("Unsupported protobuf wire type " + wire);
      }
      if (state.i > bytes.length) throw new Error("Truncated protobuf field");
    }
    throw new Error("Truncated protobuf group");
  }

  // 返回 [{ no, wire, data, raw }]；data 是字段值，raw 是含 tag 的整段字节。
  function wireParseFields(bytes) {
    const fields = [];
    const state = { i: 0 };
    while (state.i < bytes.length) {
      const rawStart = state.i;
      const tag = wireReadCount(bytes, state);
      const no = tag >>> 3;
      const wire = tag & 7;
      if (!no) throw new Error("Invalid protobuf field");

      let dataStart = state.i;
      if (wire === 2) {
        const length = wireReadCount(bytes, state);
        if (length > bytes.length - state.i) throw new Error("Truncated protobuf field");
        dataStart = state.i;
        state.i += length;
      } else if (wire === 1) {
        state.i += 8;
      } else if (wire === 5) {
        state.i += 4;
      } else if (wire === 0) {
        wireSkipVarint(bytes, state);
      } else if (wire === 3) {
        // group：整段（含起止 tag）当 opaque 值保留，重新编码时原样写回。
        state.i = wireSkipGroup(bytes, state.i, no);
      } else {
        throw new Error("Unsupported protobuf wire type " + wire);
      }
      if (state.i > bytes.length) throw new Error("Truncated protobuf field");

      fields.push({
        no: no,
        wire: wire,
        data: bytes.subarray(dataStart, state.i),
        raw: bytes.subarray(rawStart, state.i),
      });
    }
    return fields;
  }

  // 只扫字段号、不建对象、不切子数组；onField(no) 返回 true 时提前结束。
  // 用于大响应里判断「有没有某个字段」，比完整 parse 快很多。
  function wireScanFields(bytes, onField) {
    const state = { i: 0 };
    while (state.i < bytes.length) {
      const tag = wireReadCount(bytes, state);
      const no = tag >>> 3;
      const wire = tag & 7;
      if (!no) throw new Error("Invalid protobuf field");
      if (wire === 2) {
        const length = wireReadCount(bytes, state);
        if (length > bytes.length - state.i) throw new Error("Truncated protobuf field");
        state.i += length;
      } else if (wire === 1) {
        state.i += 8;
      } else if (wire === 5) {
        state.i += 4;
      } else if (wire === 0) {
        wireSkipVarint(bytes, state);
      } else if (wire === 3) {
        state.i = wireSkipGroup(bytes, state.i, no);
      } else {
        throw new Error("Unsupported protobuf wire type " + wire);
      }
      if (state.i > bytes.length) throw new Error("Truncated protobuf field");
      if (onField(no)) return true;
    }
    return false;
  }

  // 流式遍历字段，不分配字段对象与子数组；回调返回 true 时提前停止。
  function wireForEachField(bytes, onField) {
    const state = { i: 0 };
    while (state.i < bytes.length) {
      const rawStart = state.i;
      const tag = wireReadCount(bytes, state);
      const no = tag >>> 3;
      const wire = tag & 7;
      if (!no) throw new Error("Invalid protobuf field");

      let dataStart = state.i;
      if (wire === 2) {
        const length = wireReadCount(bytes, state);
        if (length > bytes.length - state.i) throw new Error("Truncated protobuf field");
        dataStart = state.i;
        state.i += length;
      } else if (wire === 1) {
        state.i += 8;
      } else if (wire === 5) {
        state.i += 4;
      } else if (wire === 0) {
        wireSkipVarint(bytes, state);
      } else if (wire === 3) {
        state.i = wireSkipGroup(bytes, state.i, no);
      } else {
        throw new Error("Unsupported protobuf wire type " + wire);
      }
      if (state.i > bytes.length) throw new Error("Truncated protobuf field");
      if (onField(no, wire, dataStart, state.i, rawStart, state.i)) return true;
    }
    return false;
  }

  // 按 no / wire 编码一个字段；payload 对 wire 0 是 varint 字节，其余是字段值。
  function wireEncodeField(no, wire, payload) {
    const tag = wireEncodeVarint(BigInt(no) * 8n + BigInt(wire));
    return wire === 2 ? wireConcat([tag, wireEncodeVarint(payload.length), payload]) : wireConcat([tag, payload]);
  }

  function wireDecodeText(bytes) {
    try {
      return WIRE_UTF8.decode(bytes);
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------- options

  // Loon 传位置数组，Egern 传 JSON 字符串。
  let opt = {};
  try {
    const raw = typeof $argument !== "undefined" ? $argument : undefined;
    if (Array.isArray(raw)) {
      // Loon 位置参数：spoof, ads, unlock, enable_lyrics, desktop, lyrics_source,
      // prefetch_lyrics, sync_plain_lyrics, lyrics_isrc, meta_script。
      opt = {
        spoof_premium: raw[0], block_ads: raw[1], unlock_playback: raw[2],
        enable_lyrics: raw[3], desktop: raw[4], lyrics_source: raw[5],
        prefetch_lyrics: raw[6], sync_plain_lyrics: raw[7], lyrics_isrc: raw[8],
        meta_script: raw[9],
      };
    } else if (typeof raw === "string") {
      opt = JSON.parse(raw || "{}") || {};
    } else if (raw && "object" == typeof raw) {
      opt = raw;
    }
  } catch (e) {
    opt = {};
  }
  const flag = (v, d) => (v === undefined || v === null ? d : !(v === false || v === "false" || v === 0 || v === "0"));

  // 客户端模式：auto 按 User-Agent 识别；拿不到 UA 时再看 Loon 运行环境。
  // 识别结果只影响桌面端专属的改写路径，失败时按移动端处理。
  const requestUserAgent = () => {
    const req = typeof $request !== "undefined" && $request ? $request : null;
    const headers = req && req.headers;
    if (!headers || "object" != typeof headers) return "";
    for (const key in headers) {
      if (String(key).toLowerCase() !== "user-agent") continue;
      const value = headers[key];
      return String(Array.isArray(value) ? value[0] || "" : value == null ? "" : value);
    }
    return "";
  };
  const detectDesktop = () => {
    const ua = requestUserAgent();
    if (/iPhone|iPad|iPod|Android/i.test(ua)) return false;
    if (/Macintosh|Mac OS X|Darwin|Windows NT/i.test(ua)) return true;
    const loon = typeof $loon !== "undefined" ? String($loon) : "";
    return /^Mac\b/i.test(loon);
  };
  const desktopMode = (v) => {
    if (v === undefined || v === null || v === "") return detectDesktop();
    const mode = String(v).trim().toLowerCase();
    if (mode === "auto") return detectDesktop();
    if (mode === "macos" || mode === "mac" || mode === "desktop") return true;
    if (mode === "ios" || mode === "iphone" || mode === "ipad" || mode === "mobile") return false;
    return flag(v, false);
  };
  const autoPlay = (v) => v === undefined || v === null || /^auto$/i.test(String(v));

  const spoof = flag(opt.spoof_premium, true);
  const adsOn = flag(opt.block_ads, true);
  // macOS 桌面版：bootstrap 外层结构可能和 iOS 不同，且播放授权由服务端判定。
  const desktop = desktopMode(opt.desktop);
  // unlock_playback=auto 时移动端开启、桌面端关闭；桌面端强行写播放授权容易跳歌。
  const playOn = autoPlay(opt.unlock_playback) ? !desktop : flag(opt.unlock_playback, !desktop);
  const lyricsOn = flag(opt.enable_lyrics, true);
  // 界面字形：默认保持 Spotify 原文；meta_script=hans 时把曲名 / 歌手 / 专辑名
  // 里的繁体字转成简体。和 lyrics_script 分开，避免只想转歌词的人被改掉曲库名。
  const metaHans = (() => {
    const value = opt.meta_script;
    if (value === undefined || value === null || value === "") return false;
    const mode = String(value).trim().toLowerCase();
    return mode === "hans" || mode === "simplified" || mode === "zh-hans" || mode === "true" || mode === "1";
  })();
  // 响应体上限：超过上限直接放行，避免异常响应占满内存。
  const MAX_META_BYTES = 12 * 1024 * 1024; // extended-metadata / metadata：大块无关扩展数据会被跳过，不整树解析
  // context-resolve / connect-state 是大量小字段，整树解析时每 1MB 响应约占 7MB JS 堆；
  // Loon 的网络扩展只有约 50MB，超过 3MB 直接放行，避免把隧道进程撑爆。
  const MAX_CONTEXT_BYTES = 3 * 1024 * 1024;
  const MAX_FEED_BYTES = 12 * 1024 * 1024; // home / browse / scroll / remote-config / nebula
  const MAX_BOOTSTRAP_BYTES = 40 * 1024 * 1024; // bootstrap / user-customization

  // ---------------------------------------------------------------- protobuf
  //
  // 底层 varint / 字段切分 / 字段编码在 src/proto/wire.js，三端共用。
  // 这里只保留 Spotify 需要的消息级封装：parse 失败返回 null，
  // edit 在重编码前后做一次字节比对，防止把不认识的响应写坏。

  const TE = WIRE_TEXT;
  const TD = WIRE_UTF8;
  const readVarint = wireReadVarint;

  // 小整数 varint（字段号 / 长度）：失败（截断 / 超长 / 越界）返回 -1，不抛异常。
  // 元数据响应里大量字符串会被拿来试探「是不是子消息」，绝大多数会在这里失败；
  // 用异常处理失败既慢又会反复捕获调用栈。
  function readCount(bytes, state) {
    const start = state.i;
    const limit = bytes.length;
    let at = start;
    let value = 0;
    let shift = 0;
    while (at < limit) {
      const byte = bytes[at++];
      if (shift < 28) {
        value |= (byte & 0x7f) << shift;
        if (!(byte & 0x80)) {
          state.i = at;
          return value >>> 0;
        }
        shift += 7;
        continue;
      }
      // 超过 4 字节：退回 BigInt 路径，拒绝超出 32 位范围的非法 tag / 长度。
      try {
        const big = wireReadVarint(bytes, state, limit);
        return big <= 0xffffffffn ? Number(big) : -1;
      } catch (e) {
        return -1;
      }
    }
    return -1;
  }

  // 字节不是合法消息时返回 null。一趟扫描直接产出字段对象，不经过中间数组。
  function parse(b) {
    const fields = [];
    const state = { i: 0 };
    const total = b.length;
    while (state.i < total) {
      const rawStart = state.i;
      const tag = readCount(b, state);
      if (tag < 0) return null;
      const no = tag >>> 3;
      const wire = tag & 7;
      if (!no) return null;

      let dataStart = state.i;
      let end;
      let varintValue;
      if (wire === 2) {
        const length = readCount(b, state);
        if (length < 0 || length > total - state.i) return null;
        dataStart = state.i;
        end = dataStart + length;
      } else if (wire === 0) {
        // 单趟解码 varint：1-4 字节小整数直接位运算，避免 subarray 与逐字节 BigInt 分配。
        let at = dataStart;
        let small = 0;
        let shift = 0;
        let resolved = false;
        while (at < total && shift < 28) {
          const byte = b[at++];
          small |= (byte & 0x7f) << shift;
          if (!(byte & 0x80)) {
            const u = small >>> 0;
            varintValue = u === 0 ? 0n : u === 1 ? 1n : BigInt(u);
            end = at;
            resolved = true;
            break;
          }
          shift += 7;
        }
        if (!resolved) {
          state.i = dataStart;
          try {
            varintValue = wireReadVarint(b, state, total);
          } catch (e) {
            return null;
          }
          end = state.i;
        }
      } else if (wire === 1) {
        end = dataStart + 8;
      } else if (wire === 5) {
        end = dataStart + 4;
      } else if (wire === 3) {
        // group：整段（含起止 tag）当 opaque 值保留，重新编码时原样写回。
        try {
          end = wireSkipGroup(b, dataStart, no);
        } catch (e) {
          return null;
        }
      } else {
        return null;
      }
      if (end > total) return null;
      state.i = end;

      const raw = b.subarray(rawStart, end);
      if (wire === 0) {
        fields.push({ no: no, w: 0, v: varintValue, raw: raw });
      } else if (wire === 3) {
        // group 原样保留：p 存的是含起止 tag 的整段，serialize 直接写回。
        fields.push({ no: no, w: 3, p: raw, raw: raw });
      } else {
        fields.push({ no: no, w: wire, p: b.subarray(dataStart, end), raw: raw });
      }
    }
    return fields;
  }

  // varint 的 Number 版：字段号 / 长度 / 常见数值都远小于 2^31，用常数分支和位运算
  // 避开浮点除法；超过 2^53 的 64 位值仍走 BigInt 保证不丢位。
  const MAX_SAFE_BIG = 9007199254740991n;
  function varintSize(n) {
    if (n < 128) return 1;
    if (n < 16384) return 2;
    if (n < 2097152) return 3;
    if (n < 268435456) return 4;
    if (n <= 0xffffffff) return 5;
    let size = 1;
    while (n >= 128) {
      n = Math.floor(n / 128);
      size += 1;
    }
    return size;
  }

  function writeVarint(out, at, n) {
    if (n <= 0x7fffffff) {
      while (n >= 128) {
        out[at++] = (n & 0x7f) | 0x80;
        n >>>= 7;
      }
      out[at++] = n;
      return at;
    }
    while (n >= 128) {
      out[at++] = (n % 128) | 128;
      n = Math.floor(n / 128);
    }
    out[at++] = n;
    return at;
  }

  function writeVarintBig(out, at, value) {
    let rest = value;
    while (rest >= 0x80n) {
      out[at++] = Number(rest & 0x7fn) | 0x80;
      rest >>= 7n;
    }
    out[at++] = Number(rest);
    return at;
  }

  const isBigValue = (v) => typeof v === "bigint" && v > MAX_SAFE_BIG;

  // 一次算好总长度、一次分配、直接写入；输出字节与逐字段 wireEncodeField + wireConcat 完全一致。
  function serialize(fields) {
    let size = 0;
    for (const f of fields) {
      if (f.w === 3) {
        size += f.p.length;
        continue;
      }
      size += varintSize(f.no * 8 + f.w);
      if (f.w === 0) size += isBigValue(f.v) ? wireVarintLength(f.v) : varintSize(Number(f.v));
      else if (f.w === 2) size += varintSize(f.p.length) + f.p.length;
      else size += f.p.length;
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const f of fields) {
      if (f.w === 3) {
        out.set(f.p, at);
        at += f.p.length;
        continue;
      }
      at = writeVarint(out, at, f.no * 8 + f.w);
      if (f.w === 0) {
        at = isBigValue(f.v) ? writeVarintBig(out, at, f.v) : writeVarint(out, at, Number(f.v));
      } else {
        if (f.w === 2) at = writeVarint(out, at, f.p.length);
        out.set(f.p, at);
        at += f.p.length;
      }
    }
    return out;
  }

  // 判断整条消息是否本来就是规范编码。等价于 same(serialize(parse(buffer)), buffer)，
  // 但只比较每个字段的 tag / 长度，不复制大 payload，避免 12MB 响应白拷贝一遍。
  function samePrefix(bytes, prefix) {
    if (bytes.length !== prefix.length) return false;
    for (let i = 0; i < prefix.length; i += 1) if (bytes[i] !== prefix[i]) return false;
    return true;
  }

  // raw[at..at+len) 是否恰好是 n 的最短 varint 编码（不分配）。
  function matchesVarint(raw, at, n, len) {
    if (len === 1) return raw[at] === n;
    if (n <= 0x7fffffff) {
      for (let i = 0; i < len - 1; i += 1) {
        if (raw[at + i] !== ((n & 0x7f) | 0x80)) return false;
        n >>>= 7;
      }
      return raw[at + len - 1] === n;
    }
    for (let i = 0; i < len; i += 1) {
      const byte = i < len - 1 ? (n % 128) | 128 : n;
      if (raw[at + i] !== byte) return false;
      n = Math.floor(n / 128);
    }
    return true;
  }

  function allCanonical(fields) {
    for (const f of fields) {
      const raw = f.raw;
      if (!raw) return false;
      const tag = f.no * 8 + f.w;
      const tagLen = varintSize(tag);
      if (raw.length < tagLen || !matchesVarint(raw, 0, tag, tagLen)) return false;
      if (f.w === 0) {
        if (isBigValue(f.v)) {
          if (!samePrefix(raw.subarray(tagLen), wireEncodeVarint(f.v))) return false;
        } else {
          const value = Number(f.v);
          const valueLen = varintSize(value);
          if (raw.length !== tagLen + valueLen || !matchesVarint(raw, tagLen, value, valueLen)) return false;
        }
      } else if (f.w === 2) {
        const lengthLen = varintSize(f.p.length);
        if (raw.length !== tagLen + lengthLen + f.p.length) return false;
        if (!matchesVarint(raw, tagLen, f.p.length, lengthLen)) return false;
      } else if (f.w === 3) {
        // group 按 raw 原样写回，只要保留着就认为是规范编码。
        if (!f.raw || f.raw.length !== f.p.length) return false;
      } else if (raw.length !== tagLen + (f.w === 1 ? 8 : 4)) {
        return false;
      }
    }
    return true;
  }

  const first = (fields, no) => {
    for (const f of fields) if (f.no === no) return f;
    return null;
  };
  const fieldString = (no, text) => ({ no: no, w: 2, p: TE.encode(text) });
  const fieldBytes = (no, payload) => ({ no: no, w: 2, p: payload });
  const fieldVarint = (no, value) => ({ no: no, w: 0, v: BigInt(value) });

  function text(f) {
    if (!f || f.w !== 2) return null;
    return wireDecodeText(f.p);
  }

  // 用 fn 的返回值替换 path 指向的消息；路径缺失或解析失败时返回 null。
  function edit(message, path, fn, fields = parse(message)) {
    if (!path.length) return fn(message, fields);
    if (!fields || !allCanonical(fields)) return null;
    const f = first(fields, path[0]);
    if (!f || f.w !== 2) return null;
    const inner = edit(f.p, path.slice(1), fn);
    if (!inner) return null;
    f.p = inner;
    return serialize(fields);
  }

  const same = wireEqual;

  // -------------------------------------------------------- content ad slots
  // 过滤首页 / 搜索 / 滚动页响应里的赞助内容。所有函数在结构异常时返回 null，
  // 调用方随即原样放行。

  const HOME_AD_NAME = /\|(?:brand-ad|hpto|marquee|showcase|sponsored(?:-recommendation)?|[a-z0-9-]*-ad)$/i;
  const HOME_AD_FIELDS = new Set([20, 21]);
  const AET_HOST_BYTES = WIRE_TEXT.encode("aet.spotify.com");
  const ADEVENT_HOST_BYTES = WIRE_TEXT.encode("adeventtracker.spotify.com");

  function findByteSeq(buffer, needle) {
    if (!buffer || !needle || buffer.length < needle.length) return false;
    const firstByte = needle[0];
    const last = buffer.length - needle.length;
    for (let i = buffer.indexOf(firstByte); i >= 0 && i <= last; i = buffer.indexOf(firstByte, i + 1)) {
      let j = 1;
      while (j < needle.length && buffer[i + j] === needle[j]) j += 1;
      if (j === needle.length) return true;
    }
    return false;
  }

  // 新版首页 / 搜索页的「Sponsored recommendation」赞助推荐模块走常规内容字段（如 field 7），
  // section 名称也不带 -ad 后缀，唯一特征是内嵌 aet.spotify.com / adeventtracker.spotify.com 曝光追踪 URL。
  function hasAdTrackerBytes(buffer) {
    return findByteSeq(buffer, AET_HOST_BYTES) || findByteSeq(buffer, ADEVENT_HOST_BYTES);
  }

  // 只读前两个字段（字段 1 名称或嵌套标识包装消息、第 2 个字段号），不解析整块几百 KB 的 section。
  function describeHomeSection(section) {
    const state = { i: 0 };
    const total = section.length;
    if (!total) return null;
    const tag1 = readCount(section, state);
    if (tag1 < 0 || (tag1 >>> 3) !== 1 || (tag1 & 7) !== 2) return null;
    const len1 = readCount(section, state);
    if (len1 < 0 || len1 > total - state.i) return null;
    const firstSlice = section.subarray(state.i, state.i + len1);
    let name = null;
    // 2026-12 起部分 casita/v1/home 响应将 section.field[1] 改为嵌套消息 { 1: "spotify:section:<id>|brand-ad", 2: ... }
    if (firstSlice.length > 2 && firstSlice[0] === 0x0a) {
      try {
        const innerState = { i: 1 };
        const innerLen = readCount(firstSlice, innerState);
        if (innerLen > 0 && innerLen <= firstSlice.length - innerState.i) {
          const innerName = wireDecodeText(firstSlice.subarray(innerState.i, innerState.i + innerLen));
          if (innerName !== null && innerName.indexOf("spotify:section:") === 0) {
            name = innerName;
          }
        }
      } catch (e) {
        name = null;
      }
    }
    if (name === null) {
      name = wireDecodeText(firstSlice);
    }
    if (name === null) return null;
    state.i += len1;
    let contentField = -1;
    if (state.i < total) {
      const tag2 = readCount(section, state);
      if (tag2 < 0 || !(tag2 >>> 3)) return null;
      contentField = tag2 >>> 3;
    }
    return { name: name, contentField: contentField };
  }

  function isHomeAd(info) {
    if (!info) return false;
    return HOME_AD_NAME.test(info.name) || HOME_AD_FIELDS.has(info.contentField);
  }

  // 首页（casita/v1/home）与搜索 / 浏览页（browsita/v1/browse）的 section 列表
  // 结构相同：顶层字段 1 = repeated { 1: section }，section 里 1 = 名称、2 = 内容。
  // 只丢掉名字以 -ad 结尾（或无名字但内容字段是 20/21）的 section，其余原样保留。
  function filterSectionList(list) {
    let sections;
    try {
      sections = wireParseFields(list);
    } catch (e) {
      return null;
    }
    const kept = [];
    let removed = 0;
    for (const section of sections) {
      if (section.wire === 2) {
        let info = null;
        try {
          info = describeHomeSection(section.data);
        } catch (e) {
          info = null;
        }
        if (isHomeAd(info) || (section.no === 1 && hasAdTrackerBytes(section.data))) {
          removed++;
          continue;
        }
      }
      kept.push(section.raw);
    }
    return removed ? wireConcat(kept) : null;
  }

  function stripSectionAds(buffer) {
    if (!buffer || !buffer.length) return null;
    let fields;
    try {
      fields = wireParseFields(buffer);
    } catch (e) {
      return null;
    }
    let changed = false;
    const parts = [];
    for (const field of fields) {
      if (field.no === 1 && field.wire === 2) {
        const list = filterSectionList(field.data);
        if (list) {
          parts.push(wireEncodeField(1, 2, list));
          changed = true;
          continue;
        }
      }
      parts.push(field.raw);
    }
    return changed ? wireConcat(parts) : null;
  }

  // 首页与浏览页共用同一套 section 过滤。
  function stripHomeAds(buffer) {
    return stripSectionAds(buffer);
  }

  const BROWSE_AD_FIELD = 6;
  const BROWSE_AD_MIN_SIZE = 12000;
  const BROWSE_AD_MAX_DEPTH = 4;

  // 搜索页的赞助内容是较大的字段 6；改号为未知字段 1000，让客户端跳过。
  // 直接在原始字节上重写，未命中的字段连同原始 tag / 长度原样保留：
  // 既不会因为非规范 varint 被整包放弃，也不会漏掉第二个及以后的广告字段。
  function renameDeepField(buffer, depth) {
    let fields;
    try {
      fields = wireParseFields(buffer);
    } catch (e) {
      return null;
    }
    let changed = false;
    const parts = [];
    for (const field of fields) {
      if (field.wire === 2) {
        if (field.no === BROWSE_AD_FIELD && field.data.length > BROWSE_AD_MIN_SIZE) {
          parts.push(wireEncodeField(1000, 2, field.data));
          changed = true;
          continue;
        }
        // 目标字段本身大于 BROWSE_AD_MIN_SIZE，长度不足的子消息不可能包含它，直接剪枝。
        if (depth < BROWSE_AD_MAX_DEPTH && field.data.length > BROWSE_AD_MIN_SIZE) {
          const inner = renameDeepField(field.data, depth + 1);
          if (inner) {
            parts.push(wireEncodeField(field.no, 2, inner));
            changed = true;
            continue;
          }
        }
      }
      parts.push(field.raw);
    }
    return changed ? wireConcat(parts) : null;
  }

  function hideBrowseAds(buffer) {
    if (!buffer || !buffer.length) return null;
    // 先按 section 名字删（和首页同一套规则），再处理深层的超大赞助字段。
    let out = stripSectionAds(buffer);
    if (buffer.length <= BROWSE_AD_MIN_SIZE) return out;
    const renamed = renameDeepField(out || buffer, 0);
    if (renamed) out = renamed;
    return out;
  }

  // 滚动页的赞助卡是整整一个 section：section 里通常只有 section id（字段 23）和
  // 广告内容（字段 30）。这里直接丢掉整个 section，让列表和客户端的卡片数一起少
  // 一项，避免留下「有 id、没有内容」的空卡片。实际拼接在 feed/lyrics.js 的
  // patchScroll 里和补歌词 section 一起做，只遍历一次。
  // 服务端在歌词查询完成后传入 trackId / wantCard；客户端则由 feed/entry.js 在
  // 预热歌词缓存后传入。默认只删广告。
  const SCROLL_AD_FIELD = 30;
  const SCROLL_AD_MAX_DEPTH = 3;

  function renameScrollAdField(buffer, depth) {
    let fields;
    try {
      fields = wireParseFields(buffer);
    } catch (e) {
      return null;
    }
    let changed = false;
    const parts = [];
    for (const field of fields) {
      if (field.wire === 2) {
        if (field.no === SCROLL_AD_FIELD) {
          parts.push(wireEncodeField(1000, 2, field.data));
          changed = true;
          continue;
        }
        if (depth < SCROLL_AD_MAX_DEPTH && field.data.length > 4) {
          const inner = renameScrollAdField(field.data, depth + 1);
          if (inner) {
            parts.push(wireEncodeField(field.no, 2, inner));
            changed = true;
            continue;
          }
        }
      }
      parts.push(field.raw);
    }
    return changed ? wireConcat(parts) : null;
  }

  function hideScrollAds(buffer, trackId, wantCard) {
    const patched = patchScroll(buffer, trackId || "", true, !!wantCard);
    if (patched) return patched;
    return renameScrollAdField(buffer, 0);
  }

  // feed 脚本在 lyrics.js 之前执行：开启辅助模式（只暴露缓存查询、补卡判断与
  // 下一首预取），并把 feed 的参数位置翻译成歌词脚本认识的选项。
  const SPOTIFY_LYRICS_HELPER = true;
  const SPOTIFY_HELPER_OPTIONS = (() => {
    const raw = typeof $argument !== "undefined" ? $argument : undefined;
    const pick = (value) => ({
      enable_lyrics: value.enable_lyrics,
      lyrics_source: value.lyrics_source,
      prefetch_lyrics: value.prefetch_lyrics,
      sync_plain_lyrics: value.sync_plain_lyrics,
      lyrics_isrc: value.lyrics_isrc,
      lyrics_script: value.lyrics_script,
      ignore_han_variants: value.ignore_han_variants,
      meta_script: value.meta_script,
    });
    if (Array.isArray(raw)) {
      // Loon 位置参数：spoof, ads, unlock, enable_lyrics, desktop, lyrics_source,
      // prefetch_lyrics, sync_plain_lyrics, lyrics_isrc, meta_script,
      // lyrics_script, ignore_han_variants。
      return {
        enable_lyrics: raw[3],
        lyrics_source: raw[5],
        prefetch_lyrics: raw[6],
        sync_plain_lyrics: raw[7],
        lyrics_isrc: raw[8],
        meta_script: raw[9],
        lyrics_script: raw[10],
        ignore_han_variants: raw[11],
      };
    }
    if (typeof raw === "string") {
      try {
        return pick(JSON.parse(raw || "{}") || {});
      } catch (e) {
        return {};
      }
    }
    if (raw && "object" == typeof raw) return pick(raw);
    return {};
  })();

// 繁 → 简折叠表（OpenCC t2s，Apache-2.0）。
//
// 只包含 BMP 内、繁简写法不同的字，以及 TSPhrases 里真正偏离字级映射的短语。
// 生成方式：
//   curl -O https://raw.githubusercontent.com/BYVoid/OpenCC/master/data/dictionary/TSCharacters.txt
//   curl -O https://raw.githubusercontent.com/BYVoid/OpenCC/master/data/dictionary/TSPhrases.txt
//   再按 TSCharacters / TSPhrases 的首选项生成。
//
// 用法：
//   SPOTIFY_HAN_VARIANTS.fold(text)          无条件繁→简，用于曲名 / 歌手匹配
//   SPOTIFY_HAN_VARIANTS.isTraditional(text) 判断是否是繁体文本（含日文假名时视为否）
//
// 性能：字符表和短语表在第一次 fold 时才构建（约 3.4k 项，< 1ms）；
// 不含汉字的文本直接返回，不建表、不逐字扫描。
const SPOTIFY_HAN_VARIANTS = (() => {
  "use strict";

  // 两条字符串一一对应：TRAD[i] → SIMP[i]。
  const TRAD = [
    "㑯㑳㑶㓨㘚㜄㜏㠏㥮㩜㩳㩵䁻䃮䊷䋙䋚䋹䋻䍦䎱䙡䜀䝼䥇䥑䥱䦛䦟䯀䰾䱷䱽䲁䲘䴉丟並乾亂亙亞佇佈佔併來侖侶侷俁係俔俠俥俬倀倆倈倉個們倖倫倲偉偑側偵偽傌傑傖傘備傢傭傯傳傴",
    "債傷傾僂僅僉僑僕僞僥僨僱價儀儁儂億儈儉儎儐儔儕儘償優儲儷儸儺儻儼兇兌兒兗內兩冊冑冪凈凍凜凱別刪剄則剋剎剗剛剝剮剴創剷劃劄劇劉劊劌劍劏劑劚勁動務勛勝勞勢勩勱勳勵勸",
    "勻匭匯匱區協卹卻卽厙厠厤厭厲厴參叄叢吒吳吶呂咼員唄唸問啓啞啟啢喎喚喪喫喬單喲嗆嗇嗊嗎嗚嗩嗶嘆嘍嘓嘔嘖嘗嘜嘩嘮嘯嘰嘵嘸嘽噁噓噚噝噠噥噦噯噲噴噸噹嚀嚇嚌嚐嚕嚙嚥嚦嚨",
    "嚮嚲嚳嚴嚶囀囁囂囅囈囉囌囑囪圇國圍園圓圖團垻埡埰執堅堊堖堝堯報場塊塋塏塒塗塚塢塤塵塹墊墜墮墰墳墶墻墾壇壋壎壓壘壙壚壜壞壟壠壢壩壪壯壺壼壽夠夢夥夾奐奧奩奪奬奮奼妝",
    "姍姦娛婁婦婭媧媯媰媼媽嫋嫗嫵嫺嫻嫿嬀嬃嬈嬋嬌嬙嬡嬤嬪嬰嬸孃孋孌孫學孿宮寀寢實寧審寫寬寵寶將專尋對導尷屆屍屓屜屢層屨屬岡峯峴島峽崍崑崗崙崢崬嵐嵗嵾嶁嶄嶇嶔嶗嶠嶢嶧",
    "嶨嶮嶸嶺嶼嶽巋巒巔巖巰巹帥師帳帶幀幃幓幗幘幟幣幫幬幷幹幾庫廁廂廄廈廎廕廚廝廟廠廡廢廣廩廬廳弒弔弳張強彆彈彌彎彔彙彠彥彫彲彿後徑從徠復徵徹恆恥悅悞悵悶悽惡惱惲惻愛",
    "愜愨愴愷愾慄態慍慘慚慟慣慤慪慫慮慳慶慺慼慾憂憊憐憑憒憖憚憤憫憮憲憶懇應懌懍懞懟懣懤懨懲懶懷懸懺懼懾戀戇戔戧戩戰戱戲戶扞拋拚挩挱挾捨捫捱捲掃掄掆掗掙掛採揀揚換揮揯",
    "損搖搗搧搵搶摑摜摟摯摳摶摺摻撈撏撐撓撝撟撣撥撫撲撳撻撾撿擁擄擇擊擋擓擔據擠擡擣擬擯擰擱擲擴擷擺擻擼擽擾攄攆攏攔攖攙攛攜攝攢攣攤攪攬敎敓敗敘敵數斂斃斆斕斬斷於旂旣",
    "昇時晉晝暈暉暘暢暫曄曆曇曉曏曖曠曨曬書會朧朮東枴柵柺査桿梔梘條梟梲棄棊棖棗棟棡棧棲棶椏椲楊楓楨業極榘榦榪榮榲榿構槍槓槤槧槨槮槳槶槼樁樂樅樑樓標樞樢樣樧樫樳樸樹樺",
    "樿橈橋機橢橫檁檉檔檜檟檢檣檮檯檳檸檻櫃櫓櫚櫛櫝櫞櫟櫥櫧櫨櫪櫫櫬櫱櫳櫸櫻欄欅權欏欒欖欞欽歎歐歟歡歲歷歸歿殘殞殤殨殫殭殮殯殰殲殺殻殼毀毆毿氂氈氌氣氫氬氳氾汎汙決沒沖",
    "況泝洩洶浹涇涗涼淒淚淥淨淩淪淵淶淺渙減渢渦測渾湊湞湧湯溈準溝溫溮溳溼滄滅滌滎滙滬滯滲滷滸滻滾滿漁漊漚漢漣漬漲漵漸漿潁潑潔潙潚潛潤潯潰潷潿澀澆澇澐澗澠澤澦澩澮澱澾",
    "濁濃濄濕濘濚濛濜濟濤濧濫濰濱濺濼濾瀂瀅瀆瀇瀉瀋瀏瀕瀘瀝瀟瀠瀦瀧瀨瀰瀲瀾灃灄灑灕灘灝灡灣灤灧灩災為烏烴無煉煒煙煢煥煩煬煱熅熒熗熱熲熾燁燈燉燒燙燜營燦燬燭燴燶燻燼燾",
    "爍爐爛爭爲爺爾牀牆牘牴牽犖犛犢犧狀狹狽猙猶猻獁獃獄獅獎獨獪獫獮獰獱獲獵獷獸獺獻獼玀現琱琺琿瑋瑒瑣瑤瑩瑪瑲璉璡璣璦璫璯環璵璸璽璿瓊瓏瓔瓚甌甕產産畝畢畫異畵當疇疊痙",
    "痠痾瘂瘋瘍瘓瘞瘡瘧瘮瘲瘺瘻療癆癇癉癒癘癟癡癢癤癥癧癩癬癭癮癰癱癲發皁皚皰皸皺盃盜盞盡監盤盧盪眞眥眾睏睜睞瞘瞜瞞瞶瞼矇矓矚矯硃硜硤硨硯碕碩碭碸確碼碽磑磚磠磣磧磯磽",
    "磾礄礎礙礦礪礫礬礱祕祿禍禎禕禡禦禪禮禰禱禿秈稅稈稏稜稟種稱穀穇穌積穎穠穡穢穩穫穭窩窪窮窯窵窶窺竄竅竇竈竊竪競筆筍筧筴箇箋箏箚節範築篋篔篠篤篩篳簀簍簑簞簡簣簫簹簽",
    "簾籃籌籔籙籛籜籟籠籤籩籪籬籮籲粵糉糝糞糧糰糲糴糶糹糾紀紂約紅紆紇紈紉紋納紐紓純紕紖紗紘紙級紛紜紝紡紬紮細紱紲紳紵紹紺紼紿絀終絃組絅絆絎結絕絛絝絞絡絢給絨絰統絲絳",
    "絶絹綁綃綆綈綉綌綏綐綑經綜綞綠綢綣綫綬維綯綰綱網綳綴綵綸綹綺綻綽綾綿緄緇緊緋緑緒緓緔緗緘緙線緝緞締緡緣緦編緩緬緯緱緲練緶緹緻緼縈縉縊縋縐縑縕縗縛縝縞縟縣縧縫縭縮",
    "縱縲縳縴縵縶縷縹總績繃繅繆繒織繕繚繞繡繢繩繪繫繭繮繯繰繳繸繹繼繽繾繿纇纈纊續纍纏纓纔纖纘纜缽罃罈罌罎罰罵罷羅羆羈羋羣羥羨義羶習翫翬翹翽耬耮聖聞聯聰聲聳聵聶職聹聽",
    "聾肅脅脈脛脣脩脫脹腎腖腡腦腫腳腸膃膕膚膞膠膩膽膾膿臉臍臏臘臚臟臠臢臥臨臺與興舉舊舖舘艙艤艦艫艱艷芻苧茲荊莊莖莢莧華菴菸萇萊萬萴萵葉葒葤葦葯葷蒐蒓蒔蒕蒞蒼蓀蓆蓋蓮",
    "蓯蓴蓽蔔蔘蔞蔣蔥蔦蔭蕁蕆蕎蕒蕓蕕蕘蕢蕩蕪蕭蕷薀薈薊薌薑薔薘薟薦薩薴薵薹薺藍藎藝藥藪藭藴藶藹藺蘀蘄蘆蘇蘊蘋蘚蘞蘢蘭蘺蘿虆處虛虜號虧虯蛺蛻蜆蝕蝟蝦蝨蝸螄螞螢螮螻螿蟄",
    "蟈蟎蟣蟬蟯蟲蟶蟻蠁蠅蠆蠍蠐蠑蠔蠟蠣蠨蠱蠶蠻衆衊術衕衚衛衝袞袷裊裏補裝裡製複褌褘褲褳褸褻襇襉襏襖襝襠襤襪襬襯襲襴覈見覎規覓視覘覡覥覦親覬覯覲覷覺覽覿觀觴觶觸訁訂訃",
    "計訊訌討訐訒訓訕訖託記訛訝訟訢訣訥訩訪設許訴訶診註証詁詆詎詐詒詔評詖詗詘詛詞詠詡詢詣試詩詫詬詭詮詰話該詳詵詼詿誄誅誆誇誌認誑誒誕誘誚語誠誡誣誤誥誦誨說説誰課誶誹",
    "誼誾調諂諄談諉請諍諏諑諒論諗諛諜諝諞諡諢諤諦諧諫諭諮諱諳諶諷諸諺諼諾謀謁謂謄謅謊謎謐謔謖謗謙謚講謝謠謡謨謫謬謭謳謹謾譁證譎譏譖識譙譚譜譟譫譭譯議譴護譸譽譾讀讅變",
    "讋讌讎讒讓讕讖讚讜讞谿豈豎豐豔豬豶貍貓貙貝貞貟負財貢貧貨販貪貫責貯貰貲貳貴貶買貸貺費貼貽貿賀賁賂賃賄賅資賈賊賑賒賓賕賙賚賜賞賠賡賢賣賤賦賧質賫賬賭賰賴賵賺賻購賽",
    "賾贄贅贇贈贊贋贍贏贐贓贔贖贗贛贜赬趕趙趨趲跡踐踰踴蹌蹕蹟蹠蹣蹤蹺躂躉躊躋躍躎躑躒躓躕躚躡躥躦躪軀車軋軌軍軑軒軔軛軟軤軫軲軸軹軺軻軼軾較輅輇輈載輊輒輓輔輕輛輜輝輞",
    "輟輥輦輩輪輬輯輳輸輻輼輾輿轀轂轄轅轆轉轍轎轔轟轡轢轤辦辭辮辯農迴逕這連週進遊運過達違遙遜遞遠遡適遲遶遷選遺遼邁還邇邊邏邐郟郵鄆鄉鄒鄔鄖鄧鄭鄰鄲鄴鄶鄺酇酈醃醖醜醞",
    "醟醣醫醬醱釀釁釃釅釋釐釒釓釔釕釗釘釙針釣釤釦釧釩釵釷釹釺釾鈀鈁鈃鈄鈅鈈鈉鈍鈎鈐鈑鈒鈔鈕鈞鈡鈣鈥鈦鈧鈮鈰鈳鈴鈷鈸鈹鈺鈽鈾鈿鉀鉅鉆鉈鉉鉋鉍鉑鉕鉗鉚鉛鉞鉢鉤鉦鉬鉭鉳鉶",
    "鉸鉺鉻鉿銀銃銅銍銑銓銖銘銚銛銜銠銣銥銦銨銩銪銫銬銱銳銷銹銻銼鋁鋃鋅鋇鋌鋏鋒鋙鋝鋟鋣鋤鋥鋦鋨鋩鋪鋭鋮鋯鋰鋱鋶鋸鋼錁錄錆錇錈錏錐錒錕錘錙錚錛錟錠錡錢錦錨錩錫錮錯録錳",
    "錶錸錼鍀鍁鍃鍅鍆鍇鍈鍊鍋鍍鍔鍘鍚鍛鍠鍤鍥鍩鍬鍰鍵鍶鍺鍼鍾鎂鎄鎇鎊鎌鎔鎖鎘鎚鎛鎡鎢鎣鎦鎧鎩鎪鎬鎭鎮鎰鎲鎳鎵鎶鎸鎿鏃鏇鏈鏌鏍鏐鏑鏗鏘鏜鏝鏞鏟鏡鏢鏤鏨鏰鏵鏷鏹鏺鏽鐃鐋",
    "鐐鐒鐓鐔鐘鐙鐝鐠鐥鐦鐧鐨鐫鐮鐯鐲鐳鐵鐶鐸鐺鐿鑄鑊鑌鑑鑒鑔鑕鑞鑠鑣鑥鑭鑰鑱鑲鑷鑹鑼鑽鑾鑿钁钂長門閂閃閆閈閉開閌閎閏閑閒間閔閘閡閣閤閥閨閩閫閬閭閱閲閶閹閻閼閽閾閿闃",
    "闆闇闈闊闋闌闍闐闒闓闔闕闖關闞闠闡闢闤闥陘陝陞陣陰陳陸陽隉隊階隕際隨險隯隱隴隸隻雋雖雙雛雜雞離難雲電霑霢霧霽靂靄靆靈靉靚靜靝靦靨鞏鞝鞦鞽韁韃韆韉韋韌韍韓韙韜韝韞",
    "韻響頁頂頃項順頇須頊頌頎頏預頑頒頓頗領頜頡頤頦頭頮頰頲頴頷頸頹頻頽顆題額顎顏顒顓顔願顙顛類顢顥顧顫顬顯顰顱顳顴風颭颮颯颱颳颶颸颺颻颼飀飄飆飈飛飠飢飣飥飩飪飫飭飯",
    "飱飲飴飼飽飾飿餃餄餅餈餉養餌餎餏餑餒餓餕餖餘餚餛餜餞餡館餬餱餳餵餶餷餺餼餾餿饁饃饅饈饉饊饋饌饑饒饗饜饞饢馬馭馮馱馳馴馹駁駐駑駒駔駕駘駙駛駝駟駡駢駭駰駱駸駿騁騂騅",
    "騌騍騎騏騖騙騤騧騫騭騮騰騶騷騸騾驀驁驂驃驄驅驊驌驍驏驕驗驚驛驟驢驤驥驦驪驫骯髏髒體髕髖髮鬆鬍鬚鬢鬥鬧鬨鬩鬮鬱鬹魎魘魚魛魢魨魯魴魷魺鮁鮃鮊鮋鮍鮎鮐鮑鮒鮓鮚鮜鮝鮞鮣",
    "鮦鮪鮫鮭鮮鮳鮶鮺鯀鯁鯇鯉鯊鯒鯔鯕鯖鯗鯛鯝鯡鯢鯤鯧鯨鯪鯫鯰鯴鯷鯽鯿鰁鰂鰃鰆鰈鰉鰌鰍鰏鰐鰒鰓鰛鰜鰟鰠鰣鰥鰧鰨鰩鰭鰮鰱鰲鰳鰵鰷鰹鰺鰻鰼鰾鱂鱅鱈鱉鱒鱔鱖鱗鱘鱝鱟鱠鱣鱤鱧",
    "鱨鱭鱯鱷鱸鱺鳥鳧鳩鳬鳲鳳鳴鳶鳾鴆鴇鴉鴒鴕鴛鴝鴞鴟鴣鴦鴨鴯鴰鴴鴷鴻鴿鵁鵂鵃鵐鵑鵒鵓鵜鵝鵠鵡鵪鵬鵮鵯鵰鵲鵷鵾鶄鶇鶉鶊鶓鶖鶘鶚鶡鶥鶩鶪鶬鶯鶲鶴鶹鶺鶻鶼鶿鷀鷁鷂鷄鷉鷊鷓",
    "鷖鷗鷙鷚鷥鷦鷫鷯鷲鷳鷴鷸鷹鷺鷽鸂鸇鸊鸌鸏鸕鸘鸚鸛鸝鸞鹵鹹鹺鹼鹽麗麥麩麪麫麯麴麵麼麽黃黌點黨黲黴黶黷黽黿鼂鼉鼕鼴齊齋齎齏齒齔齕齗齙齜齟齠齡齣齦齧齪齬齲齶齷龍龎龐龑",
    "龔龕龜鿁鿓妳衞",
  ].join("");
  const SIMP = [
    "㑔㑇㐹刾㘎㚯㛣㟆㤘㨫㧐擜䀥鿎䌶䌺䌻䌿䌾䍠䎬䙌䜧䞍䦂鿏䥾䦶䦷䯅鲃䲣䲝鳚鳤鹮丢并干乱亘亚伫布占并来仑侣局俣系伣侠伡私伥俩俫仓个们幸伦㑈伟㐽侧侦伪㐷杰伧伞备家佣偬传伛",
    "债伤倾偻仅佥侨仆伪侥偾雇价仪俊侬亿侩俭傤傧俦侪尽偿优储俪㑩傩傥俨凶兑儿兖内两册胄幂净冻凛凯别删刭则克刹刬刚剥剐剀创铲划札剧刘刽刿剑㓥剂㔉劲动务勋胜劳势勚劢勋励劝",
    "匀匦汇匮区协恤却即厍厕历厌厉厣参叁丛咤吴呐吕呙员呗念问启哑启唡㖞唤丧吃乔单哟呛啬唝吗呜唢哔叹喽啯呕啧尝唛哗唠啸叽哓呒啴恶嘘㖊咝哒哝哕嗳哙喷吨当咛吓哜尝噜啮咽呖咙",
    "向亸喾严嘤啭嗫嚣冁呓啰苏嘱囱囵国围园圆图团坝垭采执坚垩垴埚尧报场块茔垲埘涂冢坞埙尘堑垫坠堕坛坟垯墙垦坛垱埙压垒圹垆坛坏垄垅坜坝塆壮壶壸寿够梦伙夹奂奥奁夺奖奋姹妆",
    "姗奸娱娄妇娅娲妫㛀媪妈袅妪妩娴娴婳妫媭娆婵娇嫱嫒嬷嫔婴婶娘㛤娈孙学孪宫采寝实宁审写宽宠宝将专寻对导尴届尸屃屉屡层屦属冈峰岘岛峡崃昆岗仑峥岽岚岁㟥嵝崭岖嵚崂峤峣峄",
    "峃崄嵘岭屿岳岿峦巅岩巯卺帅师帐带帧帏㡎帼帻帜币帮帱并干几库厕厢厩厦庼荫厨厮庙厂庑废广廪庐厅弑吊弪张强别弹弥弯录汇彟彦雕彨佛后径从徕复征彻恒耻悦悮怅闷凄恶恼恽恻爱",
    "惬悫怆恺忾栗态愠惨惭恸惯悫怄怂虑悭庆㥪戚欲忧惫怜凭愦慭惮愤悯怃宪忆恳应怿懔蒙怼懑㤽恹惩懒怀悬忏惧慑恋戆戋戗戬战戯戏户捍抛拼捝挲挟舍扪挨卷扫抡㧏挜挣挂采拣扬换挥搄",
    "损摇捣扇揾抢掴掼搂挚抠抟折掺捞挦撑挠㧑挢掸拨抚扑揿挞挝捡拥掳择击挡㧟担据挤抬捣拟摈拧搁掷扩撷摆擞撸㧰扰摅撵拢拦撄搀撺携摄攒挛摊搅揽教敚败叙敌数敛毙敩斓斩断于旗既",
    "升时晋昼晕晖旸畅暂晔历昙晓向暧旷昽晒书会胧术东拐栅拐查杆栀枧条枭棁弃棋枨枣栋㭎栈栖梾桠㭏杨枫桢业极矩干杩荣榅桤构枪杠梿椠椁椮桨椢椝桩乐枞梁楼标枢㭤样榝㭴桪朴树桦",
    "椫桡桥机椭横檩柽档桧槚检樯梼台槟柠槛柜橹榈栉椟橼栎橱槠栌枥橥榇蘖栊榉樱栏榉权椤栾榄棂钦叹欧欤欢岁历归殁残殒殇㱮殚僵殓殡㱩歼杀壳壳毁殴毵牦毡氇气氢氩氲泛泛污决没冲",
    "况溯泄汹浃泾涚凉凄泪渌净凌沦渊涞浅涣减沨涡测浑凑浈涌汤沩准沟温浉涢湿沧灭涤荥汇沪滞渗卤浒浐滚满渔溇沤汉涟渍涨溆渐浆颍泼洁沩㴋潜润浔溃滗涠涩浇涝沄涧渑泽滪泶浍淀㳠",
    "浊浓㳡湿泞溁蒙浕济涛㳔滥潍滨溅泺滤澛滢渎㲿泻沈浏濒泸沥潇潆潴泷濑弥潋澜沣滠洒漓滩灏㳕湾滦滟滟灾为乌烃无炼炜烟茕焕烦炀㶽煴荧炝热颎炽烨灯炖烧烫焖营灿毁烛烩㶶熏烬焘",
    "烁炉烂争为爷尔床墙牍抵牵荦牦犊牺状狭狈狰犹狲犸呆狱狮奖独狯猃狝狞㺍获猎犷兽獭献猕猡现雕珐珲玮玚琐瑶莹玛玱琏琎玑瑷珰㻅环玙瑸玺璇琼珑璎瓒瓯瓮产产亩毕画异画当畴叠痉",
    "酸疴痖疯疡痪瘗疮疟瘆疭瘘瘘疗痨痫瘅愈疠瘪痴痒疖症疬癞癣瘿瘾痈瘫癫发皂皑疱皲皱杯盗盏尽监盘卢荡真眦众困睁睐眍䁖瞒瞆睑蒙眬瞩矫朱硁硖砗砚埼硕砀砜确码䂵硙砖硵碜碛矶硗",
    "䃅硚础碍矿砺砾矾砻秘禄祸祯祎祃御禅礼祢祷秃籼税秆䅉棱禀种称谷䅟稣积颖秾穑秽稳获穞窝洼穷窑窎窭窥窜窍窦灶窃竖竞笔笋笕䇲个笺筝札节范筑箧筼筿笃筛筚箦篓蓑箪简篑箫筜签",
    "帘篮筹䉤箓篯箨籁笼签笾簖篱箩吁粤粽糁粪粮团粝籴粜纟纠纪纣约红纡纥纨纫纹纳纽纾纯纰纼纱纮纸级纷纭纴纺䌷扎细绂绁绅纻绍绀绋绐绌终弦组䌹绊绗结绝绦绔绞络绚给绒绖统丝绛",
    "绝绢绑绡绠绨绣绤绥䌼捆经综缍绿绸绻线绶维绹绾纲网绷缀彩纶绺绮绽绰绫绵绲缁紧绯绿绪绬绱缃缄缂线缉缎缔缗缘缌编缓缅纬缑缈练缏缇致缊萦缙缢缒绉缣缊缞缚缜缟缛县绦缝缡缩",
    "纵缧䌸纤缦絷缕缥总绩绷缫缪缯织缮缭绕绣缋绳绘系茧缰缳缲缴䍁绎继缤缱䍀颣缬纩续累缠缨才纤缵缆钵䓨坛罂坛罚骂罢罗罴羁芈群羟羡义膻习玩翚翘翙耧耢圣闻联聪声耸聩聂职聍听",
    "聋肃胁脉胫唇修脱胀肾胨脶脑肿脚肠腽腘肤䏝胶腻胆脍脓脸脐膑腊胪脏脔臜卧临台与兴举旧铺馆舱舣舰舻艰艳刍苎兹荆庄茎荚苋华庵烟苌莱万荝莴叶荭荮苇药荤搜莼莳蒀莅苍荪席盖莲",
    "苁莼荜卜参蒌蒋葱茑荫荨蒇荞荬芸莸荛蒉荡芜萧蓣蕰荟蓟芗姜蔷荙莶荐萨苧䓓苔荠蓝荩艺药薮䓖蕴苈蔼蔺萚蕲芦苏蕴苹藓蔹茏兰蓠萝蔂处虚虏号亏虬蛱蜕蚬蚀猬虾虱蜗蛳蚂萤䗖蝼螀蛰",
    "蝈螨虮蝉蛲虫蛏蚁蚃蝇虿蝎蛴蝾蚝蜡蛎蟏蛊蚕蛮众蔑术同胡卫冲衮夹袅里补装里制复裈袆裤裢褛亵裥裥袯袄裣裆褴袜摆衬袭襕核见觃规觅视觇觋觍觎亲觊觏觐觑觉览觌观觞觯触讠订讣",
    "计讯讧讨讦讱训讪讫托记讹讶讼䜣诀讷讻访设许诉诃诊注证诂诋讵诈诒诏评诐诇诎诅词咏诩询诣试诗诧诟诡诠诘话该详诜诙诖诔诛诓夸志认诳诶诞诱诮语诚诫诬误诰诵诲说说谁课谇诽",
    "谊訚调谄谆谈诿请诤诹诼谅论谂谀谍谞谝谥诨谔谛谐谏谕咨讳谙谌讽诸谚谖诺谋谒谓誊诌谎谜谧谑谡谤谦谥讲谢谣谣谟谪谬谫讴谨谩哗证谲讥谮识谯谭谱噪谵毁译议谴护诪誉谫读谉变",
    "詟䜩雠谗让谰谶赞谠谳溪岂竖丰艳猪豮狸猫䝙贝贞贠负财贡贫货贩贪贯责贮贳赀贰贵贬买贷贶费贴贻贸贺贲赂赁贿赅资贾贼赈赊宾赇赒赉赐赏赔赓贤卖贱赋赕质赍账赌䞐赖赗赚赙购赛",
    "赜贽赘赟赠赞赝赡赢赆赃赑赎赝赣赃赪赶赵趋趱迹践逾踊跄跸迹跖蹒踪跷跶趸踌跻跃䟢踯跞踬蹰跹蹑蹿躜躏躯车轧轨军轪轩轫轭软轷轸轱轴轵轺轲轶轼较辂辁辀载轾辄挽辅轻辆辎辉辋",
    "辍辊辇辈轮辌辑辏输辐辒辗舆辒毂辖辕辘转辙轿辚轰辔轹轳办辞辫辩农回径这连周进游运过达违遥逊递远溯适迟绕迁选遗辽迈还迩边逻逦郏邮郓乡邹邬郧邓郑邻郸邺郐邝酂郦腌酝丑酝",
    "蒏糖医酱酦酿衅酾酽释厘钅钆钇钌钊钉钋针钓钐扣钏钒钗钍钕钎䥺钯钫钘钭钥钚钠钝钩钤钣钑钞钮钧钟钙钬钛钪铌铈钶铃钴钹铍钰钸铀钿钾巨钻铊铉铇铋铂钷钳铆铅钺钵钩钲钼钽锫铏",
    "铰铒铬铪银铳铜铚铣铨铢铭铫铦衔铑铷铱铟铵铥铕铯铐铞锐销锈锑锉铝锒锌钡铤铗锋铻锊锓铘锄锃锔锇铓铺锐铖锆锂铽锍锯钢锞录锖锫锩铔锥锕锟锤锱铮锛锬锭锜钱锦锚锠锡锢错录锰",
    "表铼镎锝锨锪钫钔锴锳炼锅镀锷铡钖锻锽锸锲锘锹锾键锶锗针钟镁锿镅镑镰镕锁镉锤镈镃钨蓥镏铠铩锼镐镇镇镒镋镍镓鿔镌镎镞旋链镆镙镠镝铿锵镗镘镛铲镜镖镂錾镚铧镤镪䥽锈铙铴",
    "镣铹镦镡钟镫镢镨䦅锎锏镄镌镰䦃镯镭铁镮铎铛镱铸镬镔鉴鉴镲锧镴铄镳镥镧钥镵镶镊镩锣钻銮凿镢镋长门闩闪闫闬闭开闶闳闰闲闲间闵闸阂阁合阀闺闽阃阆闾阅阅阊阉阎阏阍阈阌阒",
    "板暗闱阔阕阑阇阗阘闿阖阙闯关阚阓阐辟阛闼陉陕升阵阴陈陆阳陧队阶陨际随险陦隐陇隶只隽虽双雏杂鸡离难云电沾霡雾霁雳霭叇灵叆靓静靔腼靥巩绱秋鞒缰鞑千鞯韦韧韨韩韪韬鞲韫",
    "韵响页顶顷项顺顸须顼颂颀颃预顽颁顿颇领颌颉颐颏头颒颊颋颕颔颈颓频颓颗题额颚颜颙颛颜愿颡颠类颟颢顾颤颥显颦颅颞颧风飐飑飒台刮飓飔飏飖飕飗飘飙飚飞饣饥饤饦饨饪饫饬饭",
    "飧饮饴饲饱饰饳饺饸饼糍饷养饵饹饻饽馁饿馂饾余肴馄馃饯馅馆糊糇饧喂馉馇馎饩馏馊馌馍馒馐馑馓馈馔饥饶飨餍馋馕马驭冯驮驰驯驲驳驻驽驹驵驾骀驸驶驼驷骂骈骇骃骆骎骏骋骍骓",
    "骔骒骑骐骛骗骙䯄骞骘骝腾驺骚骟骡蓦骜骖骠骢驱骅骕骁骣骄验惊驿骤驴骧骥骦骊骉肮髅脏体髌髋发松胡须鬓斗闹哄阋阄郁鬶魉魇鱼鱽鱾鲀鲁鲂鱿鲄鲅鲆鲌鲉鲏鲇鲐鲍鲋鲊鲒鲘鲞鲕䲟",
    "鲖鲔鲛鲑鲜鲓鲪鲝鲧鲠鲩鲤鲨鲬鲻鲯鲭鲞鲷鲴鲱鲵鲲鲳鲸鲮鲰鲶鲺鳀鲫鳊鳈鲗鳂䲠鲽鳇䲡鳅鲾鳄鳆鳃鳁鳒鳑鳋鲥鳏䲢鳎鳐鳍鳁鲢鳌鳓鳘鲦鲣鲹鳗鳛鳔鳉鳙鳕鳖鳟鳝鳜鳞鲟鲼鲎鲙鳣鳡鳢",
    "鲿鲚鳠鳄鲈鲡鸟凫鸠凫鸤凤鸣鸢䴓鸩鸨鸦鸰鸵鸳鸲鸮鸱鸪鸯鸭鸸鸹鸻䴕鸿鸽䴔鸺鸼鹀鹃鹆鹁鹈鹅鹄鹉鹌鹏鹐鹎雕鹊鹓鹍䴖鸫鹑鹒鹋鹙鹕鹗鹖鹛鹜䴗鸧莺鹟鹤鹠鹡鹘鹣鹚鹚鹢鹞鸡䴘鹝鹧",
    "鹥鸥鸷鹨鸶鹪鹔鹩鹫鹇鹇鹬鹰鹭鸴㶉鹯䴙鹱鹲鸬鹴鹦鹳鹂鸾卤咸鹾碱盐丽麦麸面面曲曲面么么黄黉点党黪霉黡黩黾鼋鼌鼍冬鼹齐斋赍齑齿龀龁龂龅龇龃龆龄出龈啮龊龉龋腭龌龙厐庞䶮",
    "龚龛龟䜤鿒你卫",
  ].join("");

  // 字级映射有歧义的短语（乾隆 / 乾坤 / 著名 / 藉口 / 慰藉…），优先于单字。
  const PHRASES = [
    "一坏 一坯",
    "一目瞭然 一目了然",
    "七逕 七迳",
    "上逕 上迳",
    "上鍊 上链",
    "不瞭解 不了解",
    "么麼 幺麽",
    "么麽 幺麽",
    "九逕山 九迳山",
    "乾亨 乾亨",
    "乾佑縣 乾佑县",
    "乾元 乾元",
    "乾化三年 乾化三年",
    "乾化二年 乾化二年",
    "乾化五年 乾化五年",
    "乾化元年 乾化元年",
    "乾化四年 乾化四年",
    "乾化年間 乾化年间",
    "乾卦 乾卦",
    "乾嘉 乾嘉",
    "乾圖 乾图",
    "乾坤 乾坤",
    "乾坤一擲 乾坤一掷",
    "乾坤再造 乾坤再造",
    "乾坤大挪移 乾坤大挪移",
    "乾宅 乾宅",
    "乾安縣 乾安县",
    "乾安鎮 乾安镇",
    "乾定 乾定",
    "乾寧 乾宁",
    "乾封 乾封",
    "乾州 乾州",
    "乾德 乾德",
    "乾斷 乾断",
    "乾旦 乾旦",
    "乾明 乾明",
    "乾曜 乾曜",
    "乾清宮 乾清宫",
    "乾盛世 乾盛世",
    "乾祐 乾祐",
    "乾符 乾符",
    "乾統 乾统",
    "乾綱 乾纲",
    "乾縣 乾县",
    "乾興 乾兴",
    "乾象 乾象",
    "乾造 乾造",
    "乾道 乾道",
    "乾闥婆 乾闼婆",
    "乾陵 乾陵",
    "乾隆 乾隆",
    "乾隆年間 乾隆年间",
    "乾隆皇帝 乾隆皇帝",
    "以免藉口 以免借口",
    "傢俱 家具",
    "允祕 允祕",
    "八濛山 八濛山",
    "其陰多蒐 其阴多蒐",
    "凌藉 凌借",
    "函覆 函复",
    "剋架 剋架",
    "剋毒 剋毒",
    "千鍾粟 千锺粟",
    "南氾 南氾",
    "南逕 南迳",
    "反反覆覆 反反复复",
    "反覆 反复",
    "反覆思維 反复思维",
    "反覆思量 反复思量",
    "反覆性 反复性",
    "名覆金甌 名复金瓯",
    "吳祕 吴祕",
    "吳育昇 吴育昇",
    "哪吒 哪吒",
    "回覆 回复",
    "土坏 土坯",
    "坏土 坯土",
    "坏子 坯子",
    "坏布 坯布",
    "坏戶 坯户",
    "墨沈沈 墨沉沉",
    "壺裏乾坤 壶里乾坤",
    "夥多 夥多",
    "夥頤 夥颐",
    "大目乾連冥間救母變文 大目乾连冥间救母变文",
    "宫商角徵羽 宫商角徵羽",
    "尼乾子 尼乾子",
    "尼乾陀 尼乾陀",
    "年釐 年釐",
    "幺麼 幺麽",
    "幺麼小丑 幺麽小丑",
    "幺麼小醜 幺麽小丑",
    "康乾 康乾",
    "張昇 张昇",
    "張法乾 张法乾",
    "彷彿 仿佛",
    "後梁乾化 后梁乾化",
    "徐胤昇 徐胤昇",
    "復甦 复苏",
    "徵弦 徵弦",
    "徵絃 徵弦",
    "徵羽摩柯 徵羽摩柯",
    "徵聲 徵声",
    "徵調 徵调",
    "徵音 徵音",
    "意志消沈 意志消沉",
    "憑藉 凭借",
    "憑藉着 凭借着",
    "懷釐 怀釐",
    "手鍊 手链",
    "打坏 打坯",
    "扞格 扞格",
    "扭轉乾坤 扭转乾坤",
    "批覆 批复",
    "找藉口 找借口",
    "折戟沈沙 折戟沉沙",
    "折戟沈河 折戟沉河",
    "拉坏 拉坯",
    "拉鍊 拉链",
    "拉鍊工程 拉链工程",
    "拜覆 拜复",
    "挨剋 挨剋",
    "捏坏 捏坯",
    "擊沈 击沉",
    "據瞭解 据了解",
    "於世成 於世成",
    "於乎 於乎",
    "於仲完 於仲完",
    "於倫 於伦",
    "於其一 於其一",
    "於則 於则",
    "於勇明 於勇明",
    "於呼哀哉 於呼哀哉",
    "於單 於单",
    "於坦 於坦",
    "於崇文 於崇文",
    "於忠祥 於忠祥",
    "於惟一 於惟一",
    "於戲 於戏",
    "於敖 於敖",
    "於梨華 於梨华",
    "於清言 於清言",
    "於潛 於潜",
    "於琳 於琳",
    "於穆 於穆",
    "於竹屋 於竹屋",
    "於菟 於菟",
    "於邑 於邑",
    "於陵子 於陵子",
    "旋乾轉坤 旋乾转坤",
    "旋轉乾坤 旋转乾坤",
    "旋轉乾坤之力 旋转乾坤之力",
    "明瞭 明了",
    "明覆 明复",
    "昏沈 昏沉",
    "春蒐 春蒐",
    "春釐 春釐",
    "暗沈沈 暗沉沉",
    "書中自有千鍾粟 书中自有千锺粟",
    "朝乾夕惕 朝乾夕惕",
    "木吒 木吒",
    "李乾德 李乾德",
    "李昇 李昇",
    "李昇勳 李昇勋",
    "李澤鉅 李泽钜",
    "李祕 李祕",
    "李鍊福 李链福",
    "李鍾郁 李锺郁",
    "束脩 束脩",
    "東氾 东氾",
    "梁乾化 梁乾化",
    "梁昇卿 梁昇卿",
    "梁章鉅 梁章钜",
    "楊聯陞 杨联陞",
    "樊於期 樊於期",
    "死氣沈沈 死气沉沉",
    "段脩 段脩",
    "毛坏 毛坯",
    "水逕 水迳",
    "氾勝之 氾胜之",
    "氾南 氾南",
    "氾國 氾国",
    "氾水 氾水",
    "沈下 沉下",
    "沈不住氣 沉不住气",
    "沈住氣 沉住气",
    "沈冤 沉冤",
    "沈厚 沉厚",
    "沈吟 沉吟",
    "沈寂 沉寂",
    "沈得住氣 沉得住气",
    "沈思 沉思",
    "沈思往事 沉思往事",
    "沈悶 沉闷",
    "沈沒 沉没",
    "沈沒成本 沉没成本",
    "沈浮 沉浮",
    "沈浸 沉浸",
    "沈浸於 沉浸于",
    "沈淪 沉沦",
    "沈湎 沉湎",
    "沈湎酒色 沉湎酒色",
    "沈溺 沉溺",
    "沈滯 沉滞",
    "沈滯性 沉滞性",
    "沈澱 沉淀",
    "沈澱出來 沉淀出来",
    "沈澱劑 沉淀剂",
    "沈澱法 沉淀法",
    "沈澱物 沉淀物",
    "沈濁 沉浊",
    "沈甸甸 沉甸甸",
    "沈痛 沉痛",
    "沈痼 沉痼",
    "沈痾 沉疴",
    "沈睡 沉睡",
    "沈睡不醒 沉睡不醒",
    "沈砂池 沉砂池",
    "沈積 沉积",
    "沈積岩 沉积岩",
    "沈積石 沉积石",
    "沈筒 沉筒",
    "沈船 沉船",
    "沈落 沉落",
    "沈迷 沉迷",
    "沈迷不醒 沉迷不醒",
    "沈醉 沉醉",
    "沈重 沉重",
    "沈降 沉降",
    "沈陷 沉陷",
    "沈靜 沉静",
    "沈靜下來 沉静下来",
    "沈香 沉香",
    "沈鬱 沉郁",
    "沈魚落雁 沉鱼落雁",
    "沈默 沉默",
    "沈默不語 沉默不语",
    "沈默寡言 沉默寡言",
    "沙逕 沙迳",
    "河逕 河迳",
    "流徵 流徵",
    "浪蕩乾坤 浪荡乾坤",
    "浮沈 浮沉",
    "海哩 海里",
    "深沈 深沉",
    "深沈不露 深沉不露",
    "溫昇豪 温昇豪",
    "滑藉 滑借",
    "烏昇 乌昇",
    "烏沈沈 乌沉沉",
    "烏逕 乌迳",
    "狐藉虎威 狐借虎威",
    "王彥昇 王彦昇",
    "珍珠項鍊 珍珠项链",
    "甚夥 甚夥",
    "甚鉅 甚钜",
    "甦生 苏生",
    "甦醒 苏醒",
    "申昇勳 申昇勋",
    "申覆 申复",
    "畢昇 毕昇",
    "盧象昇 卢象昇",
    "目劄 目劄",
    "瞭如 了如",
    "瞭如指掌 了如指掌",
    "瞭然 了然",
    "瞭然於心 了然于心",
    "瞭若指掌 了若指掌",
    "瞭解 了解",
    "瞭解到 了解到",
    "破釜沈舟 破釜沉舟",
    "磚坏 砖坯",
    "示覆 示复",
    "社逕 社迳",
    "祕丕笈 祕丕笈",
    "祕彭祖 祕彭祖",
    "祕瓊 祕琼",
    "祝釐 祝釐",
    "稟覆 禀复",
    "竺乾 竺乾",
    "答覆 答复",
    "篤麼 笃麽",
    "簡單明瞭 简单明了",
    "籌畫 筹划",
    "素藉 素借",
    "耳沈 耳沉",
    "肉脩 肉脩",
    "肘手鍊足 肘手链足",
    "胤祕 胤祕",
    "脩敬 脩敬",
    "脩炳 脩炳",
    "脩脡 脩脡",
    "脩脯 脩脯",
    "脩金 脩金",
    "脫坏 脱坯",
    "腶脩 腶脩",
    "英哩 英里",
    "茅蒐 茅蒐",
    "茵藉 茵借",
    "萬鍾 万锺",
    "落雁沈魚 落雁沉鱼",
    "蒐于紅 蒐于红",
    "蒐於紅 蒐于红",
    "蒐狩 蒐狩",
    "蒐獮 蒐狝",
    "蒐獵 蒐猎",
    "蒐田 蒐田",
    "蒐畋 蒐畋",
    "蒐苗 蒐苗",
    "蒜薹 蒜薹",
    "蔣昇 蒋昇",
    "蕓薹 芸薹",
    "蕭乾 萧乾",
    "藉代 借代",
    "藉以 借以",
    "藉助 借助",
    "藉助於 借助于",
    "藉卉 借卉",
    "藉口 借口",
    "藉喻 借喻",
    "藉寇兵 借寇兵",
    "藉寇兵齎盜糧 借寇兵赍盗粮",
    "藉手 借手",
    "藉據 借据",
    "藉故 借故",
    "藉故推辭 借故推辞",
    "藉方 借方",
    "藉條 借条",
    "藉槁 借槁",
    "藉機 借机",
    "藉此 借此",
    "藉此機會 借此机会",
    "藉甚 借甚",
    "藉由 借由",
    "藉着 借着",
    "藉端 借端",
    "藉端生事 借端生事",
    "藉箸代籌 借箸代筹",
    "藉草枕塊 借草枕块",
    "藉詞 借词",
    "藉讀 借读",
    "藉資 借资",
    "衹得 只得",
    "衹見樹木 只见树木",
    "衹見樹木不見森林 只见树木不见森林",
    "袁祕 袁祕",
    "袖裏乾坤 袖里乾坤",
    "袷袢 袷袢",
    "製坏 制坯",
    "覆信 复信",
    "覆呈 复呈",
    "覆命 复命",
    "覆墓 复墓",
    "覆帳 复帐",
    "覆按 复按",
    "覆文 复文",
    "覆校 复校",
    "覆電 复电",
    "見覆 见复",
    "角徵 角徵",
    "角徵羽 角徵羽",
    "計畫 计划",
    "變徵 变徵",
    "變徵之聲 变徵之声",
    "變徵之音 变徵之音",
    "谿工 谿工",
    "赤石逕 赤石迳",
    "踅門瞭戶 踅门了户",
    "躪藉 躏借",
    "載沈載浮 载沉载浮",
    "載浮載沈 载浮载沉",
    "辛祕 辛祕",
    "逆釐 逆釐",
    "逕口 迳口",
    "逕聯 迳联",
    "逕頭 迳头",
    "郭子乾 郭子乾",
    "酒逢知己千鍾少 酒逢知己千锺少",
    "醞藉 酝借",
    "重覆 重复",
    "金吒 金吒",
    "金昇玟 金昇玟",
    "金鍊 金链",
    "鈞覆 钧复",
    "鉅子 钜子",
    "鉅萬 钜万",
    "鉅防 钜防",
    "鉸鍊 铰链",
    "銀鍊 银链",
    "鋼坏 钢坯",
    "錢鍾書 钱锺书",
    "鍊墜 链坠",
    "鍊子 链子",
    "鍊形 链形",
    "鍊條 链条",
    "鍊錘 链锤",
    "鍊鎖 链锁",
    "鍛鍾 锻锺",
    "鍾繇 锺繇",
    "鍾萬梅 锺万梅",
    "鍾重發 锺重发",
    "鍾鍛 锺锻",
    "鍾馗 锺馗",
    "鎖鍊 锁链",
    "鐵鍊 铁链",
    "鑽石項鍊 钻石项链",
    "鑿坏 凿坯",
    "閻鶴昇 阎鹤昇",
    "陰沈 阴沉",
    "陰沈沈 阴沉沉",
    "陰陰沈沈 阴阴沉沉",
    "陳志昇 陈志昇",
    "陳昇 陈昇",
    "陶坏 陶坯",
    "雁杳魚沈 雁杳鱼沉",
    "電覆 电复",
    "韓昇延 韩昇延",
    "項鍊 项链",
    "頸鍊 颈链",
    "顛乾倒坤 颠乾倒坤",
    "顛倒乾坤 颠倒乾坤",
    "顧藉 顾借",
    "魏徵 魏徵",
    "魚沈雁杳 鱼沉雁杳",
    "麪坏兒 面坯儿",
    "麼些族 麽些族",
    "黃鍾公 黄锺公",
    "黑沈沈 黑沉沉",
    "龔昇 龚昇",
  ];

  const HAN = /[\u3400-\u9fff]/;
  const KANA = /[\u3040-\u30ff]/;
  // 常用繁体特征字（含港台歌词高频异体 妳 / 裏 / 爲 / 衞）。
  // 刻意不含 乾 / 著 / 藉 / 徵 / 祇 / 瞭 / 於 这类简体文本里也会出现的字，
  // 避免把简体歌词误判成繁体后改坏。
  const TRAD_HINT = /[這說們時為爲對來後裡裏國學愛聽聲讓誰覺邊過還開關點電話語詞寫讀書車馬鳥魚龍門問間陽陰雲風飛飯飲湯鹽醬麵髮鬆鬍鬥鐘錶週遊準製衝麼係個樣兒兩從會見現樂動嗎妳衞]/;

  let dict = null;

  function build() {
    if (dict) return dict;
    const characters = Object.create(null);
    for (let i = 0; i < TRAD.length; i += 1) characters[TRAD.charAt(i)] = SIMP.charAt(i);
    const byFirst = Object.create(null);
    for (let i = 0; i < PHRASES.length; i += 1) {
      const line = PHRASES[i];
      const at = line.indexOf(" ");
      const key = line.slice(0, at);
      const first = key.charAt(0);
      if (!byFirst[first]) byFirst[first] = [];
      byFirst[first].push([key, line.slice(at + 1)]);
    }
    // 长短语优先，否则「乾坤」会先于「乾坤大挪移」命中。
    for (const first in byFirst) {
      if (byFirst[first].length > 1) byFirst[first].sort((a, b) => b[0].length - a[0].length);
    }
    dict = { characters: characters, phrases: byFirst };
    return dict;
  }

  function isTraditional(value) {
    const text = Array.isArray(value) ? value.slice(0, 40).join("") : String(value || "");
    return !!text && TRAD_HINT.test(text) && !KANA.test(text);
  }

  function fold(value) {
    const text = String(value || "");
    if (!HAN.test(text)) return text;
    const table = build();
    let out = "";
    let i = 0;
    while (i < text.length) {
      const ch = text.charAt(i);
      const bucket = table.phrases[ch];
      let matched = null;
      if (bucket) {
        for (let j = 0; j < bucket.length; j += 1) {
          if (text.startsWith(bucket[j][0], i)) {
            matched = bucket[j][1];
            i += bucket[j][0].length;
            break;
          }
        }
      }
      if (matched !== null) {
        out += matched;
        continue;
      }
      out += table.characters[ch] || ch;
      i += 1;
    }
    return out;
  }

  // 只在判定为繁体时转换，简体 / 日文歌词原样返回。
  function toHans(value) {
    return isTraditional(value) ? fold(value) : String(value || "");
  }

  return { fold: fold, toHans: toHans, isTraditional: isTraditional };
})();

  // ------ 界面字形
  //
  // feed / browse / scroll 里的名称有两种存法：
  //   1. metadata map（{1:key, 2:value}，key 如 track_title / artist_name）
  //   2. 普通 protobuf 文本字段（section 标题、卡片标题、副标题等）
  // 只认第 1 种会漏掉大量列表标题，所以这里直接扫描整包字节里的
  // 「连续非 ASCII UTF-8 文本段」，对每段做繁→简折叠。
  //
  // - 不解析整棵树：12MB 的 scroll 响应也只多一次线性扫描
  // - UTF-8 序列严格校验，二进制长度前缀 / 哈希 / 图片 ID 不会被当成文本
  // - 文本段里出现日文假名时整段跳过
  // - fold() 保持 UTF-8 字节长度，命中后就地替换，不需要重编码长度字段

  const FEED_KANA = /[\u3040-\u30ff]/;

  function feedUtf8Size(byte) {
    if (byte < 0x80) return 1;
    if (byte >= 0xc2 && byte <= 0xdf) return 2;
    if (byte >= 0xe0 && byte <= 0xef) return 3;
    if (byte >= 0xf0 && byte <= 0xf4) return 4;
    return 0;
  }

  // 校验一个完整的 UTF-8 序列，顺便拒绝过长编码 / 代理区。
  function feedValidUtf8(bytes, at, size) {
    if (at + size > bytes.length) return false;
    for (let i = 1; i < size; i += 1) {
      if ((bytes[at + i] & 0xc0) !== 0x80) return false;
    }
    if (size === 3) {
      const b0 = bytes[at];
      const b1 = bytes[at + 1];
      if (b0 === 0xe0 && b1 < 0xa0) return false;
      if (b0 === 0xed && b1 >= 0xa0) return false;
    } else if (size === 4) {
      const b0 = bytes[at];
      const b1 = bytes[at + 1];
      if (b0 === 0xf0 && b1 < 0x90) return false;
      if (b0 === 0xf4 && b1 >= 0x90) return false;
    }
    return true;
  }

  function patchFeedNames(buffer) {
    if (!metaHans || typeof SPOTIFY_HAN_VARIANTS === "undefined") return null;
    if (!buffer || !buffer.length) return null;

    let out = null;
    const total = buffer.length;
    let i = 0;
    while (i < total) {
      const b0 = buffer[i];
      // ASCII（tag、长度、URI、ID、图片地址等）直接跳过。
      if (b0 < 0x80) {
        i += 1;
        continue;
      }
      const size = feedUtf8Size(b0);
      if (!size || !feedValidUtf8(buffer, i, size)) {
        i += 1;
        continue;
      }

      // 收集连续的非 ASCII UTF-8 文本段。
      const start = i;
      let end = i;
      while (end < total) {
        const byte = buffer[end];
        if (byte < 0x80) break;
        const step = feedUtf8Size(byte);
        if (!step || !feedValidUtf8(buffer, end, step)) break;
        end += step;
      }
      if (end <= start) {
        i = start + 1;
        continue;
      }

      let text = null;
      try {
        text = TD.decode(buffer.subarray(start, end));
      } catch (e) {
        text = null;
      }
      if (text && !FEED_KANA.test(text)) {
        const folded = SPOTIFY_HAN_VARIANTS.fold(text);
        if (folded !== text) {
          const encoded = TE.encode(folded);
          // 繁→简保持字节长度；万一不等就跳过，避免写坏长度字段。
          if (encoded.length === end - start) {
            if (!out) out = buffer.slice();
            out.set(encoded, start);
          }
        }
      }
      i = end;
    }
    return out;
  }

// Spotify Lyrics — 官方歌词转简体；官方没有歌词时，用第三方歌词补上。
//
// 只处理 color-lyrics/v{N}/track/{id} 的响应：
//   200 且歌词非空  -> 按 lyrics_script 转简体（默认），清掉额度限制后放行
//   404 / 空歌词    -> 取曲目元数据，按配置的歌词源查找，合成同结构响应
//
// spotify.js 补曲目 has_lyrics；feed 脚本在 scrollsita 缺少歌词 section 时补一格。
//
// 元数据：优先读 spotify.js 存下的客户端元数据（connect-state / context-resolve /
// metadata/4/track），命中时零外部请求；没命中才退回 open.spotify.com 的 oEmbed
// 与 embed 页面（公开接口，不需要 token）。
// 歌词源：LRCLIB / Musixmatch / 网易云 / QQ 音乐
//
// 客户端模式：Loon 传第 3 个参数 desktop=auto / ios / macos；auto 按 User-Agent
// 识别。没有 body 的 404 会优先按客户端请求的格式（JSON / protobuf）合成，
// 桌面端默认 JSON，iOS 无格式提示时默认 protobuf。
//
// 任何一步失败都原样放行，App 仍然显示它自己的「暂无歌词」，不会卡住播放。

(() => {
  "use strict";

  // feed 脚本以辅助模式加载：只暴露缓存查询与补卡判断，不处理响应。
  const HELPER = typeof SPOTIFY_LYRICS_HELPER !== "undefined" && SPOTIFY_LYRICS_HELPER;

  const req = typeof $request !== "undefined" && $request ? $request : null;
  const res = typeof $response !== "undefined" && $response ? $response : null;
  const url = (res && res.url) || (req && req.url) || "";

  // Loon 传位置数组，Egern 传 JSON 字符串。
  let opt = {};
  if (HELPER) {
    // feed 的位置参数和歌词脚本不同，由 feed/lyrics-card.js 解析后传入。
    opt = typeof SPOTIFY_HELPER_OPTIONS !== "undefined" && SPOTIFY_HELPER_OPTIONS ? SPOTIFY_HELPER_OPTIONS : {};
  } else {
    try {
      const raw = typeof $argument !== "undefined" ? $argument : undefined;
      if (Array.isArray(raw)) {
        // Loon 位置参数：歌词源, 补全歌词, 设备类型, 歌词字形, 忽略简繁,
        // 纯文本伪同步, ISRC 反查。
        opt = {
          lyrics_source: raw[0],
          enable_lyrics: raw[1],
          desktop: raw[2],
          lyrics_script: raw[3],
          ignore_han_variants: raw[4],
          sync_plain_lyrics: raw[5],
          lyrics_isrc: raw[6],
        };
      }
      else if (typeof raw === "string") {
        try {
          opt = JSON.parse(raw || "{}") || {};
        } catch (e) {
          // Loon 单参数时可能直接传字符串
          opt = { lyrics_source: raw };
        }
      } else if (raw && "object" == typeof raw) opt = raw;
    } catch (e) {
      opt = {};
    }
  }
  const flag = (v, d) => (v === undefined || v === null ? d : !(v === false || v === "false" || v === 0 || v === "0"));
  // 客户端模式：auto 按 User-Agent 识别，拿不到 UA 时再看 Loon 运行环境。
  const requestUserAgent = () => {
    if (!req || !req.headers || "object" != typeof req.headers) return "";
    for (const key in req.headers) {
      if (String(key).toLowerCase() !== "user-agent") continue;
      const value = req.headers[key];
      return String(Array.isArray(value) ? value[0] || "" : value == null ? "" : value);
    }
    return "";
  };
  const detectDesktop = () => {
    const ua = requestUserAgent();
    if (/iPhone|iPad|iPod|Android/i.test(ua)) return false;
    if (/Macintosh|Mac OS X|Darwin|Windows NT/i.test(ua)) return true;
    const loon = typeof $loon !== "undefined" ? String($loon) : "";
    return /^Mac\b/i.test(loon);
  };
  const desktopMode = (v) => {
    if (v === undefined || v === null || v === "") return detectDesktop();
    const mode = String(v).trim().toLowerCase();
    if (mode === "auto") return detectDesktop();
    if (mode === "macos" || mode === "mac" || mode === "desktop") return true;
    if (mode === "ios" || mode === "iphone" || mode === "ipad" || mode === "mobile") return false;
    return flag(v, false);
  };
  const desktop = desktopMode(opt.desktop);

  // 匹配用的繁→简折叠：Spotify 的中文曲名 / 歌手常是繁体，网易云 / QQ 曲库是
  // 简体；不折叠时「說謊」对不上「说谎」，「周杰倫」对不上「周杰伦」。
  const foldHanVariants = flag(opt.ignore_han_variants, true);
  // 歌词显示字形：hans（默认）把官方与第三方歌词都转成简体，source 保持原文。
  // 官方响应以 language 字段为准（zh-Hant / zh-TW 直接转，并同步改成 zh-Hans），
  // 第三方歌词只在整段判定为繁体时转换；简体 / 英文 / 日文歌词原样返回。
  // 纯文本伪同步：只有纯文本歌词时，按歌曲时长把行均分出时间轴，让它能跟着滚动。
  // 默认开：反正拿不到同步歌词，能滚动比只能整屏文字有用；关掉则保持 UNSYNCED。
  const pseudoSync = flag(opt.sync_plain_lyrics, true);
  // ISRC 反查：前面几轮都没搜到时，用 Deezer 公开 API 反查 ISRC，再用 ISRC 直查
  // Musixmatch、用 Deezer 的规范曲名重查一遍。只在落空后才跑，不占主链路预算。
  const isrcLookup = flag(opt.lyrics_isrc, true);
  // 预取下一首：只有 feed 脚本（辅助模式）会用。
  const prefetchNextOn = flag(opt.prefetch_lyrics, true);

  const hansLyrics = (() => {
    const raw = opt.lyrics_script === undefined || opt.lyrics_script === null ? "hans" : opt.lyrics_script;
    const mode = String(raw).trim().toLowerCase();
    return mode !== "source" && mode !== "original" && mode !== "keep";
  })();

  // 参数关闭时直接放行；请求阶段的缓存命中在下面处理，未命中同样立即放行。
  // Loon 靠 enable= 决定是否加载脚本，Egern 不支持条件加载，只能在这里早退。
  if (!HELPER && !flag(opt.enable_lyrics, true)) {
    $done({});
    return;
  }

  const match = /\/color-lyrics\/v\d\/track\/([A-Za-z0-9]+)/.exec(url);
  let trackId = HELPER ? "" : match ? match[1] : "";
  if (!HELPER && !match) {
    $done({});
    return;
  }

  // 桌面端（macOS / Windows 新版播放器）跑在 CEF 里，歌词请求是跨域 fetch：
  // 先发 OPTIONS 预检，再发 GET。预检响应只带 CORS 头、没有 body，脚本一旦
  // 把它当成「官方没歌词」回一份歌词 JSON，Access-Control-Allow-* 就被顶掉，
  // 浏览器直接判 PreflightMissingAllowOriginHeader，GET 根本发不出去，
  // App 显示「无法加载这首歌曲的歌词，请稍后再试」。
  // 所以：预检一律原样放行；带预检标记头（Allow-Methods / Max-Age）的响应
  // 也不碰，避免误判。iOS 客户端不发 OPTIONS，这条分支对移动端不生效。
  const requestMethod = String((req && req.method) || "").toUpperCase();
  const preflightResponse = !!res && (headerValue(res.headers, "access-control-allow-methods") !== ""
    || headerValue(res.headers, "access-control-max-age") !== "");
  if (!HELPER && (requestMethod === "OPTIONS" || preflightResponse)) {
    $done({});
    return;
  }

  // LRCLIB 要求请求方在 UA 里说明自己是谁，所以默认保留这个描述性 UA。
  // 网易云 / QQ 音乐用的是网页接口，按接口形态换成浏览器 UA：
  // 非浏览器 UA 目前也能拿到数据，但更容易被风控或后续加白名单时挡掉。
  const USER_AGENT = "xzavier-modules/1.0 (https://github.com/xzavier-amico/modules)";
  const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
  // search_for_qq_cp 是 QQ 音乐的移动端入口，配移动浏览器 UA 更一致。
  const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const utf8 = new TextDecoder("utf-8");
  const encoder = new TextEncoder();

  // spotify.js 在改写曲目元数据时，顺手把曲名 / 歌手 / 时长存进了本地存储。
  // 命中时连 oEmbed 都不用请求，只留 embed 页面取封面配色。
  const TRACK_CACHE_KEY = "spotify.track.meta.v2";
  const TRACK_CACHE_MAX = 64;

  // 歌词结果缓存：同一首歌的播放器、歌词页与歌词卡会重复请求 color-lyrics，
  // 命中后直接回缓存，不再打第三方源。命中的歌词基本不会变，存久一点；
  // 查不到 / 超时都不写缓存，避免一次网络抖动把这首歌判成「无歌词」。
  const LYRICS_CACHE_KEY = "spotify.lyrics.cache.v2";
  const LYRICS_CACHE_MAX = 24;
  const LYRICS_CACHE_HIT_TTL = 24 * 60 * 60 * 1000;
  const LYRICS_CACHE_MAX_LINES = 400;
  const LYRICS_CACHE_MAX_BYTES = 400 * 1024;
  // 4.5s 是「官方响应到达后」的预算：客户端大约 5s 就不再刷新 Now Playing，
  // 再等下去结果也显示不出来。只有真的在等第三方轮次时才会用满；所有源都
  // 快速返回「没有」时仍会立刻放行。
  const LYRICS_DEADLINE_MS = 4500;
  const PLAIN_FALLBACK_MS = 3500;
  // 元数据回源（open.spotify.com 的 oEmbed / embed 页面）单次上限。两个请求
  // 并行发出，超时不会让整条链路多等一轮；卡住不返回的请求最多拖 2.5 秒。
  const META_TIMEOUT_MS = 2500;
  // feed 在 scrollsita 里顺手回填曲名 / 歌手；首次进 Now Playing 时它可能比
  // 歌词脚本晚一点点。100ms 看一次缓存，最多 2s；命中后立刻开始查歌词，
  // 不用等 open.spotify.com 的 oEmbed。定时器只是优化：没命中时仍按原来的
  // oEmbed / embed 流程走，不会多等。
  const META_WAIT_MS = 2000;
  const META_POLL_MS = 100;

  // 确认没有歌词的曲目，短期内不再补空卡。
  const MISS_KEY = "spotify.lyrics.miss";
  const MISS_TTL_MS = 5 * 60 * 1000;

  // 歌词请求进度：请求阶段写 pending。feed 补卡时据此判断「这首歌的歌词正在查」，
  // 有请求在路上时旧的 miss 标记不作数，避免把这次可能成功的歌词挡掉。
  const PENDING_KEY = "spotify.lyrics.pending";
  // 歌词脚本自己的 deadline 是 4.5s；超过 10s 还没清掉就是脚本被杀了，按失效处理。
  const PENDING_TTL_MS = 10 * 1000;
  // 官方有歌词的曲目记一笔：后续重开歌词页不再并发空跑第三方源，只在官方未命中时查询。
  const OFFICIAL_HIT_KEY = "spotify.official.hits";
  const OFFICIAL_HIT_MAX = 64;
  const OFFICIAL_HIT_TTL_MS = 6 * 60 * 60 * 1000;
  // 官方请求在路时允许它有 1.2s 的优先窗口，尽量不抢跑官方歌词。
  const OFFICIAL_GRACE_MS = 1200;

  // Musixmatch：两跳要各给短超时，整条链路的总预算是 4.5s，token 慢就等于这一源
  // 白等。换到的匿名 token 大约 10 分钟有效，存起来省掉下一次往返；接口回非 200
  // 说明 token 失效，下次重新换。
  // 这些常量必须声明在顶层调用 resolveLyrics() 之前：const 有 TDZ，函数声明虽然
  // 提升，执行到函数体时读到的常量可能还没初始化（ReferenceError）。
  const MMX_APP_ID = "mac-ios-v2.0";
  const MMX_TOKEN_KEY = "spotify.mmx.token";
  const MMX_TOKEN_TIMEOUT_MS = 1500;
  const MMX_TIMEOUT_MS = 2500;
  const MMX_TOKEN_TTL_MS = 8 * 60 * 1000;

  // 预取下一首歌词：attempt 记录免掉重复网络请求（同一首 30 分钟内只试一次），
  // 队列整体过期时间与 spotify.queue 保持一致。
  const PREFETCH_KEY = "spotify.prefetch.v1";
  const PREFETCH_TTL_MS = 30 * 60 * 1000;
  const PREFETCH_MARK_MAX = 32;
  const QUEUE_KEY = "spotify.queue";
  const QUEUE_TTL_MS = 30 * 60 * 1000;
  const DEEZER_TIMEOUT_MS = 2500;
  const DEEZER_API = "https://api.deezer.com";

  const storeBackend = () =>
    typeof $persistentStore !== "undefined" && $persistentStore ? $persistentStore : null;

  function readJsonMap(key) {
    const store = storeBackend();
    if (!store) return null;
    try {
      const raw = store.read(key);
      const map = raw ? JSON.parse(raw) : null;
      return map && "object" == typeof map && !Array.isArray(map) ? map : {};
    } catch (e) {
      return {};
    }
  }

  function writeJsonMap(key, map) {
    const store = storeBackend();
    if (!store) return;
    try {
      store.write(JSON.stringify(map), key);
    } catch (e) {
      // 存储写失败不影响本次响应。
    }
  }

  // 请求标记：不同脚本实例（歌词 / connect-state / feed）之间只靠持久化存储
  // 通信，标记一律带时间戳，脚本被超时杀掉时也不会长期阻塞后续调度。
  function readMark(key) {
    const store = storeBackend();
    if (!store) return null;
    try {
      const raw = store.read(key);
      const value = raw ? JSON.parse(raw) : null;
      return value && "object" == typeof value ? value : null;
    } catch (e) {
      return null;
    }
  }

  function writeMark(key, value) {
    const store = storeBackend();
    if (!store) return;
    try {
      store.write(value ? JSON.stringify(value) : "", key);
    } catch (e) {
      // 存储写失败不影响本次响应。
    }
  }

  function activeMark(key, id, ttl) {
    const mark = readMark(key);
    return mark && (!id || mark.id === id) && Number(mark.at) && Date.now() - Number(mark.at) < ttl ? mark : null;
  }

  // 歌词请求已经开始（请求阶段放行官方请求之前），feed 据此判断这首歌是否
  // 正在查询，避免旧的 miss 标记把这次可能成功的歌词挡掉。
  const markPending = () => {
    if (trackId) writeMark(PENDING_KEY, { id: trackId, at: Date.now() });
  };

  function hasOfficialHit(id) {
    if (!id) return false;
    const map = readJsonMap(OFFICIAL_HIT_KEY);
    const at = Number(map && map[id]);
    return Number.isFinite(at) && at > 0 && Date.now() - at < OFFICIAL_HIT_TTL_MS;
  }

  function markOfficialHit(id) {
    if (!id) return;
    const map = readJsonMap(OFFICIAL_HIT_KEY) || {};
    map[id] = Date.now();
    const ids = Object.keys(map).sort((a, b) => Number(map[b] || 0) - Number(map[a] || 0));
    for (const key of ids.slice(OFFICIAL_HIT_MAX)) delete map[key];
    writeJsonMap(OFFICIAL_HIT_KEY, map);
  }

  function clearOfficialHit(id) {
    if (!id) return;
    const map = readJsonMap(OFFICIAL_HIT_KEY);
    if (!map || !Object.prototype.hasOwnProperty.call(map, id)) return;
    delete map[id];
    writeJsonMap(OFFICIAL_HIT_KEY, map);
  }

  function cachedTrackMeta(id) {
    const map = readJsonMap(TRACK_CACHE_KEY);
    const value = map && map[id];
    if (!value || !value[0]) return null;
    const ms = Number(value[2]);
    const color = value[4];
    return {
      title: String(value[0]),
      artist: String(value[1] || "").trim(),
      duration: Number.isFinite(ms) && ms > 10000 ? ms / 1000 : undefined,
      color: color && Number.isFinite(Number(color.r)) && Number.isFinite(Number(color.g)) && Number.isFinite(Number(color.b))
        ? { r: Number(color.r), g: Number(color.g), b: Number(color.b) }
        : null,
    };
  }

  // 从 oEmbed / embed 拿到的元数据也写回同一份缓存：下次播放直接命中，
  // 连 open.spotify.com 都不用请求。顺便缓存封面色，歌词页背景保持一致。
  function rememberTrackMeta(id, title, artist, durationMs, color) {
    if (!id || !title) return;
    const map = readJsonMap(TRACK_CACHE_KEY) || {};
    const next = [String(title), String(artist || ""), Number(durationMs) || 0, Date.now()];
    if (color && Number.isFinite(Number(color.r)) && Number.isFinite(Number(color.g)) && Number.isFinite(Number(color.b))) {
      next[4] = { r: Number(color.r), g: Number(color.g), b: Number(color.b) };
    }
    const old = map[id];
    if (
      old &&
      old[0] === next[0] &&
      old[1] === next[1] &&
      Number(old[2]) === next[2] &&
      (!next[4] || (old[4] && old[4].r === next[4].r && old[4].g === next[4].g && old[4].b === next[4].b))
    ) return;
    map[id] = next;
    const ids = Object.keys(map).sort((a, b) => Number(map[b][3] || 0) - Number(map[a][3] || 0));
    for (const key of ids.slice(TRACK_CACHE_MAX)) delete map[key];
    writeJsonMap(TRACK_CACHE_KEY, map);
  }

  function lyricsSourceKey() {
    const wanted = String(opt.lyrics_source || "auto").toLowerCase();
    return wanted === "lrclib" || wanted === "musixmatch" || wanted === "netease" || wanted === "qq" ? wanted : "auto";
  }

  const lyricsCacheKey = (id) => lyricsSourceKey() + "|" + (hansLyrics ? "hans" : "source") + "|" + id;

  function validLyricsCacheEntry(value) {
    return !!value && "object" == typeof value && !value.m &&
      Date.now() - Number(value.t || 0) < LYRICS_CACHE_HIT_TTL &&
      // 缓存存的是已经转换过的歌词；字形设置换过就不复用，避免显示成另一种字形。
      // feed 预取未携带 t2s 词表，存的是未折叠原文（u === 1）：hans 与 source 都可复用，
      // hans 命中时在下面按词表补一次折叠。
      (HELPER || Number(value.u) === 1 || (Number(value.z) || 0) === (hansLyrics ? 1 : 0));
  }

  function findLyricsCacheEntry(key, id) {
    const map = readJsonMap(LYRICS_CACHE_KEY);
    let entry = map && map[key];
    // 配置换过歌词源（auto ↔ lrclib）时旧缓存 key 会不同；按曲目 id 再找一次，
    // 避免同一首歌已经缓存过却因为前缀不同重新查源。
    if (!validLyricsCacheEntry(entry) && id) {
      const suffix = "|" + id;
      for (const name of Object.keys(map || {})) {
        if (name.slice(-suffix.length) !== suffix) continue;
        const candidate = map[name];
        if (validLyricsCacheEntry(candidate)) {
          entry = candidate;
          break;
        }
      }
    }
    return validLyricsCacheEntry(entry) && Array.isArray(entry.a) && entry.a.length ? entry : null;
  }

  function hasLyricsCache(key, id) {
    return !!findLyricsCacheEntry(key, id);
  }

  function readLyricsCache(key, id) {
    const entry = findLyricsCacheEntry(key, id);
    if (!entry) return null;
    const lines = entry.a;
    const signed = (value) => (value > 0x7fffffff ? value - 0x100000000 : value);
    const provider = String(entry.p || "LRCLIB");
    const rebuilt = lines.map((pair) => ({
      startTimeMs: String(Number(pair && pair[0]) || 0),
      words: String((pair && pair[1]) || ""),
      syllables: [],
      endTimeMs: "0",
    }));
    // 预取由 feed 脚本完成，它没有携带 t2s 词表；旧版本写下的缓存也可能没转。
    // 命中时逐行补一次折叠：简体是 no-op，含假名的日文行跳过。不再用整首
    // isTraditional 判定，避免旧缓存因为样本问题一直显示繁体。
    if (!HELPER && hansLyrics && typeof SPOTIFY_HAN_VARIANTS !== "undefined") {
      for (let i = 0; i < rebuilt.length; i += 1) {
        if (KANA_MARK.test(rebuilt[i].words)) continue;
        rebuilt[i].words = SPOTIFY_HAN_VARIANTS.fold(rebuilt[i].words);
      }
    }
    const syncType = entry.s === "UNSYNCED" ? "UNSYNCED" : "LINE_SYNCED";
    const fullLines = stripLegacyCredit(rebuilt);
    const language = String(entry.l || "en");
    return {
      payload: {
        lyrics: {
          syncType: syncType,
          lines: fullLines,
          // 缓存里只存了行，重建时一样要补 previewLines：桌面端直接对它
          // .map()，缺字段会抛 TypeError，命中缓存的歌一律变成「无法加载」。
          previewLines: previewFromLines(fullLines),
          provider: provider,
          providerLyricsId: entry.i === undefined || entry.i === null ? "" : String(entry.i),
          providerDisplayName: provider,
          syncLyricsUri: "",
          isDenseTypeface: /^(?:zh|ja|ko)(?:-|$)/i.test(language),
          alternatives: [],
          language: language,
          isRtlLanguage: false,
          fullscreenAction: "FULLSCREEN_LYRICS",
        },
        colors: {
          background: signed(Number(entry.c && entry.c[0]) || 0xff808080),
          text: signed(Number(entry.c && entry.c[1]) || 0xff000000),
          highlightText: signed(Number(entry.c && entry.c[2]) || 0xffffffff),
        },
        hasVocalRemoval: false,
      },
    };
  }

  function writeLyricsCache(key, payload) {
    // 只缓存真正拿到的歌词；查不到 / 超时都不写，下一次打开可以立刻重试。
    if (!payload) return;
    const map = readJsonMap(LYRICS_CACHE_KEY) || {};
    const now = Date.now();
    const lyrics = payload.lyrics || {};
    const colors = payload.colors || {};
    const lines = [];
    const raw = Array.isArray(lyrics.lines) ? lyrics.lines : [];
    for (let i = 0; i < raw.length && lines.length < LYRICS_CACHE_MAX_LINES; i += 1) {
      const line = raw[i];
      if (!line || typeof line.words !== "string" || !line.words.trim()) continue;
      if (LEGACY_CREDIT_RE.test(line.words)) continue;
      lines.push([Number(line.startTimeMs) || 0, line.words.slice(0, 200)]);
    }
    if (!lines.length) return;
    const unfolded = typeof SPOTIFY_HAN_VARIANTS === "undefined" ? 1 : 0;
    map[key] = {
      t: now,
      m: 0,
      z: hansLyrics && !unfolded ? 1 : 0,
      u: unfolded,
      s: lyrics.syncType === "UNSYNCED" ? "UNSYNCED" : "LINE_SYNCED",
      p: String(lyrics.provider || "LRCLIB"),
      i: lyrics.providerLyricsId === undefined || lyrics.providerLyricsId === null ? "" : String(lyrics.providerLyricsId),
      l: String(lyrics.language || "en"),
      c: [Number(colors.background) || 0xff808080, Number(colors.text) || 0xff000000, Number(colors.highlightText) || 0xffffffff],
      a: lines,
    };
    for (const id of Object.keys(map)) {
      const entry = map[id];
      // 清掉过期条目和 miss 记录。
      if (!entry || entry.m || !(now - Number(entry.t || 0) < LYRICS_CACHE_HIT_TTL)) delete map[id];
    }
    // 按时间倒序（最新在前）：超过条数上限时淘汰尾部最旧条目。
    const ordered = Object.keys(map).sort((a, b) => Number(map[b].t || 0) - Number(map[a].t || 0));
    for (let i = LYRICS_CACHE_MAX; i < ordered.length; i += 1) delete map[ordered[i]];
    const kept = ordered.slice(0, LYRICS_CACHE_MAX);

    // 存储空间和解析成本都要控住：整包超过上限时从最旧（数组尾部）开始淘汰，保留刚写入的最新条目。
    const store = storeBackend();
    if (!store) return;
    try {
      let json = JSON.stringify(map);
      for (let i = kept.length - 1; i > 0 && json.length > LYRICS_CACHE_MAX_BYTES; i -= 1) {
        delete map[kept[i]];
        json = JSON.stringify(map);
      }
      store.write(json, LYRICS_CACHE_KEY);
    } catch (e) {
      // 存储写失败不影响本次响应。
    }
  }

  // 歌词页配色在 albumColors() 里按官方规则计算：封面主色做背景，未激活行黑色，
  // 当前 / 已唱行白色。三项都是 alpha=0xFF 的不透明色，不能依赖 alpha 区分。
  // 官方 previewLines 给 5 行；超过歌词总行数时按实际行数截断。
  const PREVIEW_LINES = 5;
  // 旧版本会在第三方歌词末尾追加「— 歌词来自第三方（QQ） —」来源行。
  // 现在不再追加；读取旧缓存时顺手剔除，避免升级后还残留。
  const LEGACY_CREDIT_RE = /^— 歌词来自第三方（.+） —$/;
  function stripLegacyCredit(lines) {
    let end = lines.length;
    while (end > 0 && LEGACY_CREDIT_RE.test(String((lines[end - 1] && lines[end - 1].words) || ""))) end -= 1;
    return end === lines.length ? lines : lines.slice(0, end);
  }
  function previewFromLines(lines) {
    return stripLegacyCredit(lines).slice(0, PREVIEW_LINES);
  }

  // 这些正则会在逐行解析里反复用到，提到外层只创建一次。
  const LRC_STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const LRC_OFFSET = /^\[offset:\s*(-?\d+)\s*\]$/i;
  const LRC_BRACKET = /\[[^\]]*\]/g;
  const NORMALIZE_DROP = /[^\p{L}\p{M}\p{N}]+/gu;
  const LIVE_MARK = /(?:\blive\b|live版|现场|現場|[一二三四五六七八九十\d]+公)/i;
  const STAGE_MARK = /([一二三四五六七八九十\d]+公)/;
  const INSTRUMENTAL_MARK = /伴奏|instrumental|karaoke/i;
  const SONG_TITLE_LIVE = /\s*[-–—]\s*[^-–—]*(?:\blive\b|live版|现场|現場).*$/i;
  const SONG_TITLE_LIVE_BRACKET = /[（(][^()（）]*(?:live|现场|現場)[^()（）]*[)）]/gi;
  const SONG_TITLE_BRACKET_GROUP = /[（(]([^()（）]*)[)）]/g;
  // 括号里带这些词时说明是不同版本（Live / Remix / 伴奏…），不能当装饰信息删掉。
  const SONG_TITLE_VERSION_BRACKET = /\b(?:live|acoustic|unplugged|remix|mix|version|edit|remaster(?:ed)?|instrumental|karaoke|demo|cover|session|mono|stereo|deluxe|bonus|explicit|clean)\b|现场|現場|演唱会|演唱會|伴奏|纯音乐|純音樂|混音|重制|重製|翻唱|翻自|试听|試聽|片段|版/i;
  const SONG_TITLE_BRACKET_NOISE = /[（(\[][^()（）\[\]]*\b(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|feat\.?|ft\.?|featuring|with|prod\.?|radio edit|single version|album version|bonus track|deluxe(?: edition)?|explicit|clean|mono|stereo)\b[^()（）\[\]]*[)）\]]/gi;
  const SONG_TITLE_DASH_FEAT = /\s*[-–—]\s*(?:feat\.?|ft\.?|featuring|with|prod\.?)\b.*$/i;
  const SONG_TITLE_DASH_EDITION = /\s*[-–—]\s*(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|radio edit|single version|album version|bonus track|deluxe(?: edition)?|explicit|clean|mono|stereo)\s*$/i;
  // DJ 版本：DJ版 / DJ Remix / DJ Mix / (DJ) / 末尾 - DJ。只认这些版本写法，
  // 避免把 "DJ Got Us Fallin' In Love" 这类曲名当成 DJ 版本。
  const DJ_VERSION_MARK = /dj\s*(?:版|remix|mix|version|edit|抖音|舞曲|慢摇|house|club)|[（(\[]\s*dj\s*[)）\]]|(?:^|[\s\-–—])dj\s*$/i;
  const SONG_TITLE_DASH_DJ = /\s*[-–—]\s*dj\s*(?:版|remix|mix|version|edit|抖音|舞曲|慢摇|house|club).*$|\s*[-–—]\s*dj\s*$/i;
  const SONG_TITLE_LEADING_DJ = /^\s*dj\s*(?:版|remix|mix|version|edit|抖音|舞曲|慢摇|house|club)\s*[-–—:]?\s*/i;
  const ARTIST_SPLIT = /[,，、/;&]|\b(?:feat\.?|ft\.?|featuring|with)\b/i;
  const CJK_MARK = /[\u3400-\u9fff]/;
  const KANA_MARK = /[\u3040-\u30ff]/;
  const HANGUL_MARK = /[\uac00-\ud7af]/;
  const HAN_MARK = /[\u4e00-\u9fff]/;
  const HTML_ENTITIES = { apos: "'", quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " " };
  const LRC_HAS_STAMP = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;
  const INSTRUMENTAL_NOTICE = /^(?:纯音乐[，, ]*请欣赏|此歌曲为没有填词的纯音乐[，, ]*请您?欣赏)$/;

  // 响应体上限：官方歌词正常 < 300 KiB，第三方 JSON 也远小于 2 MiB。
  // 超过上限直接放行 / 当作没查到，避免异常响应把脚本内存打爆。
  const MAX_LYRICS_BYTES = 2 * 1024 * 1024;
  const MAX_HTTP_JSON_BYTES = 2 * 1024 * 1024;

  let settled = false;
  let officialWon = false;
  let deadline;
  let graceTimer;
  let plainTimer;
  let metaPollTimer;
  let plainFallback = null;
  // plainFallback 里的时间轴是不是「按行均分」编出来的（伪同步）。
  let plainFallbackPseudo = false;
  let onPlainFallback = null;
  let cacheKey = "";
  // 第三方源的应答情况。miss 标记（5 分钟内不再补卡）只在「确实有源回了答、
  // 且都说没歌词」时才写；全部请求都失败时是临时故障（代理没连上、App 在后台
  // 被挂起、脚本被掐），不能拿来判这首歌没歌词，否则回到前台的这 5 分钟里
  // 歌词卡会一直被挡掉。
  let netAnswered = 0;
  // 主链路 settle 之后，嵌套查询（ISRC 反查、预取）仍然可以继续跑：它们不再影响
  // 已经交给客户端的响应，结果只写缓存。stopped() 因此在嵌套轮里保持 false。
  let nestedRuns = 0;
  // 预取轮：辅助模式下替「下一首」查歌词，绝对不能碰 $done（滚动页响应早就交回去了）。
  let prefetching = false;
  const stopped = () => officialWon || (settled && !nestedRuns);
  const clearTimers = () => {
    if (typeof clearTimeout !== "function") return;
    if (deadline !== undefined) { clearTimeout(deadline); deadline = undefined; }
    if (graceTimer !== undefined) { clearTimeout(graceTimer); graceTimer = undefined; }
    if (plainTimer !== undefined) { clearTimeout(plainTimer); plainTimer = undefined; }
    if (metaPollTimer !== undefined) { clearTimeout(metaPollTimer); metaPollTimer = undefined; }
  };
  const markMiss = () => {
    if (!trackId || !netAnswered || officialWon) return;
    writeMark(MISS_KEY, { id: trackId, at: Date.now() });
  };

  const finish = (value) => {
    if (settled || prefetching) return;
    settled = true;
    clearTimers();
    writeMark(PENDING_KEY, null);
    // 请求阶段没有 $response：Loon / Egern / Shadowrocket 用 { response } 直接
    // 返回合成结果，跳过官方 color-lyrics 请求。
    if (!res) {
      $done(value && (value.status || value.body) ? { response: value } : {});
      return;
    }
    $done(value);
  };

  if (HELPER) {
    // 辅助模式：feed 脚本只复用缓存查询与补卡判断，不发起主响应歌词查询。
    // 曲目元数据回填：feed 从 scrollsita 里抄到的曲名 / 歌手写进同一份缓存。
    globalThis.__spotifyRememberTrackMeta = rememberTrackMeta;
    globalThis.__spotifyHasTrackMeta = (id) => !!cachedTrackMeta(id);

    // 最近确认没有歌词的曲目不再补空卡；已经查到歌词、或有歌词请求在路上时
    // 以实际进度为准，避免旧的 miss 标记把这次可能成功的歌词挡掉。
    // 先查极小的 MISS_KEY：绝大多数曲目没有 miss 标记，直接返回 true，
    // 避免每次打开 Now Playing 都反序列化 400KB 的歌词缓存。
    globalThis.__spotifyLyricsCard = (id) => {
      if (!id || !flag(opt.enable_lyrics, true)) return false;
      if (!activeMark(MISS_KEY, id, MISS_TTL_MS)) return true;
      if (activeMark(PENDING_KEY, id, PENDING_TTL_MS)) return true;
      return hasLyricsCache(lyricsCacheKey(id), id);
    };

    // ---- 预取下一首歌词 ---------------------------------------------------
    //
    // 由 feed 脚本在滚动页里调用（fire-and-forget，绝不等待）：把队列里下一首的
    // 歌词先查出来写进缓存，换歌后客户端请求 color-lyrics 时请求阶段就直接命中。
    // 只在辅助模式里有这功能 —— 这条链路没有主响应要交付，多等几秒没代价。
    //
    // 去重：已经缓存过、或 30 分钟内试过同一首，都不再打网络。
    const prefetchMark = (id) => {
      const map = readJsonMap(PREFETCH_KEY) || {};
      const at = Number(map[id]);
      return Number.isFinite(at) && at > 0 && Date.now() - at < PREFETCH_TTL_MS;
    };
    const rememberPrefetch = (id) => {
      const map = readJsonMap(PREFETCH_KEY) || {};
      map[id] = Date.now();
      const ids = Object.keys(map).sort((a, b) => Number(map[b]) - Number(map[a]));
      for (const key of ids.slice(PREFETCH_MARK_MAX)) delete map[key];
      writeJsonMap(PREFETCH_KEY, map);
    };

    globalThis.__spotifyPrefetch = (id) => {
      const target = id ? String(id) : "";
      if (!target || !prefetchNextOn || !flag(opt.enable_lyrics, true)) return false;
      const targetCacheKey = lyricsCacheKey(target);
      if (hasLyricsCache(targetCacheKey, target)) return false;
      if (prefetchMark(target)) return false;
      // 没有曲名 / 歌手时要先请求 open.spotify.com，预取就没意义了：等元数据到了再说。
      const meta = cachedTrackMeta(target);
      if (!meta || !meta.title) return false;
      // 闭包绑定当前预取的目标 key，避免并发预取时模块级变量互相覆盖导致串歌；
      // 只有命中歌词或网络确实给过答复后才写 prefetch 冷却标记，断网不误伤。
      const netBefore = netAnswered;
      prefetching = true;
      trackId = target;
      cacheKey = targetCacheKey;
      plainFallback = null;
      plainFallbackPseudo = false;
      resolveLyrics((payload) => {
        if (payload) writeLyricsCache(targetCacheKey, payload);
        if (payload || netAnswered > netBefore) rememberPrefetch(target);
      }, target, targetCacheKey);
      return true;
    };
    return;
  }

  const rawBody = res ? res.body : null;
  const rawBytes = toBytes(rawBody);
  const rawLength = "string" == typeof rawBody ? rawBody.length : rawBytes.length;
  if (rawLength > MAX_LYRICS_BYTES) {
    // 超大的官方响应不解析，原样放行；超大 404 也当作没有歌词。
    finish({});
    return;
  }

  // protobuf 不先转 UTF-8：只检查第一个非空白字节来区分 JSON。
  let start = 0;
  while (start < rawBytes.length && (rawBytes[start] === 32 || rawBytes[start] === 9 || rawBytes[start] === 10 || rawBytes[start] === 13)) start++;
  const trimmed = typeof rawBody === "string" ? rawBody.trim() : rawBytes[start] === 123 ? toText(rawBytes).trim() : "";
  const hasBody = typeof rawBody === "string" ? trimmed.length > 0 : rawBytes.length > 0;
  const status = Number(res && (res.status || res.statusCode));

  function headerValue(headers, name) {
    if (!headers || "object" != typeof headers) return "";
    for (const key in headers) {
      if (String(key).toLowerCase() !== name) continue;
      const value = headers[key];
      if (Array.isArray(value)) return String(value[0] || "");
      return String(value === undefined || value === null ? "" : value);
    }
    return "";
  }

  // 404 的 body 和 Content-Type 都描述错误，不能用来推断歌词响应格式。
  // 补全时遵循请求的 format / Accept；没有提示则用客户端默认格式。
  function requestedProtoMode() {
    const accept = headerValue(req && req.headers, "accept").toLowerCase();
    const format = /[?&]format=(json|protobuf)(?:&|$)/i.exec(url);
    const requested = format ? format[1].toLowerCase() === "protobuf"
      : accept.indexOf("protobuf") >= 0 ? true
      : accept.indexOf("json") >= 0 ? false
      : null;
    return requested !== null ? requested : !desktop;
  }
  const protoMode = status === 200 && hasBody
    ? trimmed.charAt(0) !== "{"
    : requestedProtoMode();

  // iOS request hook: proxy the official request ourselves and race it against the
  // third-party lookup. Loon's request script can return a synthetic response, so this
  // removes the request/response phase handoff and starts both paths at once.
  if (!res) {
    const loonRuntime = typeof $loon !== "undefined";
    if (!HELPER && !desktop && trackId && flag(opt.enable_lyrics, true)) {
      cacheKey = lyricsCacheKey(trackId);
      const cached = readLyricsCache(cacheKey, trackId);
      if (cached) {
        writeMark(MISS_KEY, null);
        writeMark(PENDING_KEY, null);
        if (requestedProtoMode()) {
          const bytes = encodeProto(cached.payload.lyrics.lines, cached.payload.lyrics.syncType,
            cached.payload.lyrics.provider, cached.payload.lyrics.providerLyricsId,
            cached.payload.lyrics.language, cached.payload.colors);
          finish({ status: 200, headers: { "Content-Type": "application/vnd.google.protobuf" }, body: bytes });
        } else {
          const body = JSON.stringify(cached.payload);
          finish({ status: 200, headers: syntheticHeaders("application/json; charset=utf-8", encoder.encode(body).length), body: body });
        }
        return;
      }

      if (!loonRuntime) {
        markPending();
        finish({});
        return;
      }
      if (typeof $httpClient === "undefined" || !$httpClient || typeof $httpClient.get !== "function") {
        markPending();
        finish({});
        return;
      }
      markPending();
      const officialHeaders = {};
      const requestHeaders = req && req.headers && typeof req.headers === "object" ? req.headers : {};
      for (const key in requestHeaders) {
        if (!Object.prototype.hasOwnProperty.call(requestHeaders, key)) continue;
        const lower = String(key).toLowerCase();
        if (lower === "host" || lower === "content-length" || lower === "connection" || lower === "accept-encoding") continue;
        officialHeaders[key] = requestHeaders[key];
      }
      const officialUrl = url;
      const knownOfficial = hasOfficialHit(trackId);
      let officialDone = false;
      let officialMiss = null;
      let providersDone = false;
      let providersStarted = false;
      let syncedCandidate = null;
      const cleanOfficialHeaders = (source, body) => {
        const headers = {};
        if (source && "object" == typeof source) {
          for (const key in source) {
            const lower = String(key).toLowerCase();
            if (lower === "content-length" || lower === "content-encoding" || lower === "transfer-encoding") continue;
            headers[key] = source[key];
          }
        }
        const length = typeof body === "string" ? encoder.encode(body).length : toBytes(body).length;
        headers["Content-Length"] = String(length);
        return headers;
      };
      const emitThirdParty = (payload) => {
        if (settled || officialWon || !payload) return;
        writeLyricsCache(cacheKey, payload);
        writeMark(MISS_KEY, null);
        emit(payload);
      };
      const winOfficial = (value) => {
        if (settled) return;
        markOfficialHit(trackId);
        officialWon = true;
        settled = true;
        clearTimers();
        writeMark(PENDING_KEY, null);
        writeMark(MISS_KEY, null);
        $done({ response: { status: value.status, headers: cleanOfficialHeaders(value.headers, value.body), body: value.body } });
      };
      const maybeFinishRace = () => {
        if (settled || !officialDone) return;
        if (syncedCandidate) {
          emitThirdParty(syncedCandidate);
          return;
        }
        if (!providersDone && !plainFallback) return;
        if (plainFallback) {
          emitThirdParty(plainFallback);
        } else {
          finish(officialMiss || {});
        }
      };
      const startProviders = () => {
        if (providersStarted || settled || officialWon) return;
        providersStarted = true;
        resolveLyrics((payload) => {
          providersDone = true;
          if (settled) {
            // 官方歌词已胜出时绝不把晚到的第三方歌词写进缓存，避免下次播放覆盖官方歌词。
            if (!officialWon && payload) writeLyricsCache(cacheKey, payload);
            return;
          }
          const isPseudo = !!(payload && payload === plainFallback && plainFallbackPseudo);
          if (payload && payload.lyrics.syncType === "LINE_SYNCED" && !isPseudo) {
            // 官方刚回 404/未命中，或者环境无定时器，立刻发射第三方；
            // 否则先留 OFFICIAL_GRACE_MS 给在路上的官方响应优先。
            if (officialDone || typeof setTimeout !== "function") {
              emitThirdParty(payload);
              return;
            }
            syncedCandidate = payload;
            if (graceTimer === undefined) {
              graceTimer = setTimeout(() => {
                graceTimer = undefined;
                if (!settled && !officialWon && syncedCandidate) emitThirdParty(syncedCandidate);
              }, OFFICIAL_GRACE_MS);
            }
            return;
          }
          if (payload) plainFallback = payload;
          else markMiss();
          maybeFinishRace();
        });
      };
      const finishOfficial = (error, response, data) => {
        if (settled) return;
        const code = Number(response && (response.status || response.statusCode));
        if (error || !response) {
          officialDone = true;
          if (!providersStarted) startProviders();
          return maybeFinishRace();
        }
        // 登录失效、限流或服务端错误不伪装成歌词，原样透传清理后的官方响应。
        if (code && code !== 200 && code !== 404) {
          return winOfficial({ status: code, headers: response.headers || {}, body: data });
        }
        const bytes = typeof data === "string" ? encoder.encode(data) : toBytes(data);
        if (bytes.length > MAX_LYRICS_BYTES) {
          return winOfficial({ status: code || 200, headers: response.headers || {}, body: data });
        }
        if (code === 200 && !bytes.length) {
          const declared = Number(headerValue(response.headers, "content-length"));
          if (Number.isFinite(declared) && declared > 0) {
            officialWon = true;
            return finish({});
          }
        }
        let first = 0;
        while (first < bytes.length && (bytes[first] === 32 || bytes[first] === 9 || bytes[first] === 10 || bytes[first] === 13)) first += 1;
        const text = typeof data === "string" ? data.trim() : (bytes[first] === 123 ? toText(bytes).trim() : "");
        const isJson = text.charAt(0) === "{";
        if (code === 200 && bytes.length) {
          if (isJson && hasLyrics(text)) {
            const rewritten = rewriteOfficialJson(text);
            return winOfficial({ status: 200, headers: response.headers || {}, body: rewritten || data });
          }
          if (!isJson) {
            const inspected = inspectProto(bytes);
            if (inspected && inspected.count > 0) {
              const rewritten = rewriteOfficialProto(inspected);
              return winOfficial({ status: 200, headers: response.headers || {}, body: rewritten || bytes });
            }
          }
        }
        clearOfficialHit(trackId);
        officialDone = true;
        officialMiss = { status: code || 404, headers: cleanOfficialHeaders(response.headers, data), body: data };
        if (!providersStarted) startProviders();
        maybeFinishRace();
      };
      const raceDeadline = () => {
        if (settled) return;
        const candidate = syncedCandidate || plainFallback;
        if (candidate) {
          emitThirdParty(candidate);
        } else if (officialDone && officialMiss) {
          finish(officialMiss);
        } else {
          finish({});
        }
      };
      onPlainFallback = maybeFinishRace;
      if (typeof setTimeout === "function") deadline = setTimeout(raceDeadline, LYRICS_DEADLINE_MS);

      try {
        $httpClient.get({ url: officialUrl, headers: officialHeaders, timeout: LYRICS_DEADLINE_MS, "binary-mode": true }, finishOfficial);
      } catch (e) {
        officialDone = true;
      }
      if (settled) return;
      if (!knownOfficial || officialDone) startProviders();
      return;
    }
    markPending();
    finish({});
    return;
  }

  // 不把登录、限流或服务端错误伪装成有歌词。
  if (status !== 200 && status !== 404) {
    finish({});
    return;
  }

  // 官方「没有歌词」不一定回 404：protobuf 请求经常是 200 + 空体。
  // 空体有两种情况，必须区分开：
  //   * 上游确实没内容（content-length 缺失或 0）-> 当作没有歌词，去第三方补；
  //   * body 没交到脚本手里（content-length > 0）-> 原样放行，不能把官方歌词顶掉。
  if (status === 200 && !hasBody) {
    const declared = Number(headerValue(res && res.headers, "content-length"));
    if (Number.isFinite(declared) && declared > 0) {
      finish({});
      return;
    }
  } else if (status === 200) {
    if (protoMode) {
      // 解析不了（拿不到原始字节）时返回 -1，宁可放行也不要顶掉官方歌词。
      const inspected = rawBytes.length ? inspectProto(rawBytes) : null;
      const count = inspected ? inspected.count : -1;
      if (count !== 0) {
        markOfficialHit(trackId);
        // 免费号的歌词有每月额度，用完服务端会在 restriction（字段 14）里回
        // monthlyLimitReached，客户端就只显示「额度已用完」。归一成 showLyrics 再放行。
        const cleaned = count > 0 ? rewriteOfficialProto(inspected) : null;
        if (cleaned) {
          finish(protoResponse(cleaned));
        } else {
          // 原样放行，但 count > 0 说明官方歌词确实有内容。
          finish({});
        }
        return;
      }
    } else if (hasLyrics(trimmed)) {
      markOfficialHit(trackId);
      const cleaned = rewriteOfficialJson(trimmed);
      if (cleaned) {
        finish(jsonResponse(cleaned));
      } else {
        finish({});
      }
      return;
    }
  }
  clearOfficialHit(trackId);

  // 歌词结果缓存：同一首歌在播放器 / 歌词页 / 歌词卡之间的重复请求不再重复查源。
  // 只缓存「官方没有歌词」的分支，官方歌词不会走到这里。
  cacheKey = lyricsCacheKey(trackId);
  const cachedLyrics = readLyricsCache(cacheKey, trackId);
  if (cachedLyrics) {
    writeMark(MISS_KEY, null);
    emit(cachedLyrics.payload);
    return;
  }

  // 总时限；超时后用纯文本兜底，没有就放行。超时不写 miss 标记：第三方歌词
  // 可能还在路上，后续到达的歌词会写进缓存，用户重新进歌词页时请求阶段直接命中。
  // 只有所有第三方源都确认没歌词时才写 miss。
  if (typeof setTimeout === "function") deadline = setTimeout(() => {
    if (settled) return;
    if (plainFallback) {
      writeLyricsCache(cacheKey, plainFallback);
      writeMark(MISS_KEY, null);
      emit(plainFallback);
    } else {
      finish({});
    }
  }, LYRICS_DEADLINE_MS);
  resolveLyrics((payload) => {
    if (settled) {
      // 响应已经放行（超时 / 已出结果）：晚到的歌词照样写缓存 —— ISRC 反查和预取
      // 都会走到这里，下次打开歌词页 / 卡片直接命中。
      if (payload) writeLyricsCache(cacheKey, payload);
      else markMiss();
      return;
    }
    writeLyricsCache(cacheKey, payload);
    if (!payload) {
      markMiss();
      finish({});
      return;
    }
    writeMark(MISS_KEY, null);
    emit(payload);
  });

  // 取曲目元数据 -> 按配置的歌词源找 -> 回调 payload
  function resolveLyrics(cb, activeTrackId = trackId, activeCacheKey = cacheKey) {
    resolvePublicLyrics(cb, activeTrackId, activeCacheKey);
  }

  function resolvePublicLyrics(cb, activeTrackId = trackId, activeCacheKey = cacheKey) {
    // 客户端拉过的元数据优先：命中时直接查歌词，open.spotify.com 一次都不请求，
    // 歌词页背景用默认底色（不再为封面配色抓 embed 页面）。
    const startWith = (info, colorOf) => {
      runWithIsrc(sourceOrder(info.title, info.artist), info.title, info.artist, cb, info.duration, colorOf, activeCacheKey);
    };
    const cached = cachedTrackMeta(activeTrackId);
    if (cached) {
      startWith(cached, () => cached.color || null);
      return;
    }
    const oembedUrl = "https://open.spotify.com/oembed?url=" + encodeURIComponent("https://open.spotify.com/track/" + activeTrackId);
    const embedUrl = "https://open.spotify.com/embed/track/" + activeTrackId;
    let meta = null;
    let embed = null;
    let metaDone = false;
    let embedStarted = false;
    let embedDone = false;
    let started = false;
    const merged = () => {
      const oembed = {
        title: String((meta && meta.title) || ""),
        artist: String((meta && meta.author_name) || "").trim(),
      };
      const page = embed || {};
      // 缺歌手或 Live 曲目时以 embed 的写法 / 时长为准，其余优先 oEmbed。
      const preferEmbed = !oembed.title || !oembed.artist || isLive(oembed.title);
      return {
        title: String((preferEmbed ? page.title : oembed.title) || oembed.title || page.title || ""),
        artist: String((preferEmbed ? page.artist : oembed.artist) || oembed.artist || page.artist || "").trim(),
        duration: page.duration,
      };
    };
    const colorOf = () => (embed && embed.color) || null;
    const stopMetaPoll = () => {
      if (metaPollTimer !== undefined && typeof clearTimeout === "function") {
        clearTimeout(metaPollTimer);
        metaPollTimer = undefined;
      }
    };
    const start = () => {
      if (started) return;
      stopMetaPoll();
      const info = merged();
      if (!info.title) {
        started = true;
        cb(null);
        return;
      }
      started = true;
      rememberTrackMeta(activeTrackId, info.title, info.artist, info.duration ? info.duration * 1000 : 0, colorOf());
      startWith({ title: info.title, artist: info.artist, duration: info.duration }, colorOf);
    };
    // embed 提供封面主色与兜底元数据；与 oEmbed 并行发出，谁先到用谁。
    const beginEmbed = () => {
      if (embedStarted) return;
      embedStarted = true;
      httpGetText(embedUrl, (html) => {
        embed = parseEmbedTrack(html);
        embedDone = true;
        // 歌词可能已经先返回了；embed 晚到时只补一份封面配色与更准确的元数据。
        if (started && embed && embed.color) {
          const info = merged();
          rememberTrackMeta(activeTrackId, info.title, info.artist, info.duration ? info.duration * 1000 : 0, embed.color);
        }
        maybeStart();
      }, null, META_TIMEOUT_MS);
    };
    const maybeStart = () => {
      if (started) return;
      const info = merged();
      if (!metaDone) return;
      if (!info.title) {
        // oEmbed 没给曲名时靠 embed 补；embed 也失败才放弃。
        if (!embedDone) {
          beginEmbed();
          return;
        }
        start();
        return;
      }
      // 缺歌手、Live 或 DJ 版本要靠 embed 的歌手 / 时长做校验，才等 embed。
      if ((!info.artist || isLive(info.title) || isDj(info.title)) && !embedDone) {
        beginEmbed();
        return;
      }
      // 正常曲目立即开始查歌词，同时发出配色请求，但不等待它。
      beginEmbed();
      start();
    };
    // 两个来源并行：oEmbed 有曲名 / 歌手，embed 有封面色和更规范的写法。
    beginEmbed();
    httpGetJson(oembedUrl, (data) => {
      meta = data;
      metaDone = true;
      maybeStart();
    }, null, META_TIMEOUT_MS);
    // feed 回填的元数据可能比 oEmbed 先就绪：100ms 看一次缓存，最多 2s。
    // 命中就直接开始查歌词，oEmbed / embed 晚到只补封面配色；没命中则保持原流程。
    if (storeBackend() && typeof setTimeout === "function") {
      let waited = 0;
      const poll = () => {
        metaPollTimer = setTimeout(() => {
          metaPollTimer = undefined;
          if (started || settled) return;
          const hit = cachedTrackMeta(activeTrackId);
          if (hit) {
            started = true;
            startWith(hit, () => (embed && embed.color) || hit.color || null);
            return;
          }
          waited += META_POLL_MS;
          if (waited < META_WAIT_MS) poll();
        }, META_POLL_MS);
      };
      poll();
    }
  }

  // ---- 歌词源 -----------------------------------------------------------

  function sourceOrder(title, artist) {
    const wanted = String(opt.lyrics_source || "auto").toLowerCase();
    // Musixmatch 是 Spotify 的官方歌词上游，还能用 track_spotify_id 直查，匹配
    // 精度最好。它在 auto 里排在最后：四个源并行发出，前三个有结果就立刻用，
    // 它只负责前三个都落空时再兜一层（以前只在显式选择时才查）。
    const auto = CJK_MARK.test(title + artist)
      ? ["netease", "qq", "lrclib", "musixmatch"] : ["lrclib", "netease", "qq", "musixmatch"];
    if (wanted === "lrclib" || wanted === "musixmatch" || wanted === "netease" || wanted === "qq") return [wanted];
    return auto;
  }

  // 主链路：先按正常顺序查一轮；全部落空且开了 ISRC 反查时，再用 Deezer 的
  // 规范曲名 / 歌手和 ISRC 补两枪。这一轮通常在客户端 4.5s 窗口之后才回来，
  // 结果是写进缓存（下次打开 / 卡片直接命中），不占主链路的时间预算。
  function runWithIsrc(order, title, artist, done, duration, colorOf, activeCacheKey = cacheKey) {
    const writeKey = activeCacheKey || cacheKey;
    runSource(order, title, artist, (payload) => {
      if (payload || !isrcLookup || officialWon) {
        done(payload);
        return;
      }
      nestedRuns += 1;
      const endNested = () => {
        nestedRuns = Math.max(0, nestedRuns - 1);
      };
      let left = 0;
      let settledInner = false;
      const finishInner = (found) => {
        if (settledInner) {
          if (found) writeLyricsCache(writeKey, found);
          return;
        }
        if (found) {
          settledInner = true;
          endNested();
          done(found);
          return;
        }
        left -= 1;
        if (left > 0) return;
        settledInner = true;
        endNested();
        done(null);
      };
      lookupDeezer(title, artist, duration, (canonical) => {
        if (!canonical) {
          finishInner(null);
          return;
        }
        // 1) ISRC 直查 Musixmatch：不再依赖任何名字匹配。
        // 2) 用 Deezer 的规范曲名 / 歌手再查一轮曲库。
        left = canonical.isrc ? 2 : 1;
        if (canonical.isrc) {
          lookupMusixmatchByIsrc(canonical.isrc, (record) => {
            finishInner(record ? payloadFrom(record, canonical.duration || duration) : null);
          });
        }
        runSource(sourceOrder(canonical.title, canonical.artist), canonical.title, canonical.artist,
          (payload) => finishInner(payload), canonical.duration || duration, colorOf, writeKey);
      });
    }, duration, colorOf, writeKey);
  }

  // 并发查询所有来源：首个通过校验的同步歌词胜出；只有纯文本时等全部结束。
  // settled 后不再 emit（响应已放行），但仍然写缓存：用户重新进歌词页时
  // 请求阶段就能直接命中。全部源都确认没歌词时才写 miss 标记。
  function runSource(order, title, artist, done, duration, colorOf, activeCacheKey = cacheKey) {
    const writeKey = activeCacheKey || cacheKey;
    if (stopped()) return;
    if (!order.length) {
      done(null);
      return;
    }
    let remaining = order.length;
    let finished = false;
    let localPlain = null;
    let localPlainPseudo = false;
    const checkAllDone = () => {
      if (!remaining && !finished) {
        finished = true;
        done(localPlain || plainFallback);
      }
    };
    for (const name of order) {
      if (stopped() || finished) return;
      lookup(name, title, artist, duration, (record) => {
        // 伪同步要按歌曲时长均分时间轴，时长只能从这一层传下去。
        if (record && duration && !record.trackDurationMs) record.trackDurationMs = Number(duration) * 1000;
        if (stopped()) {
          // deadline 超时放行：歌词晚到时写缓存（官方已胜出时绝不覆盖）。
          if (!officialWon) {
            if (record && colorOf) record.albumColor = colorOf();
            const latePayload = buildPayload(record);
            if (latePayload) writeLyricsCache(writeKey, latePayload);
          }
          remaining -= 1;
          checkAllDone();
          return;
        }
        if (finished) return;
        if (record && colorOf) record.albumColor = colorOf();
        // record.pseudo 表示这份 payload 的时间轴是按行均分编出来的：它不能让
        // 这一轮提前收工，得等真正的同步歌词；只有实在没有同步歌词时才用它兜底。
        const payload = buildPayload(record);
        const pseudo = !!(record && record.pseudo);
        if (payload && (order.length === 1 || (payload.lyrics.syncType === "LINE_SYNCED" && !pseudo))) {
          finished = true;
          if (plainTimer !== undefined && typeof clearTimeout === "function") {
            clearTimeout(plainTimer);
            plainTimer = undefined;
          }
          if (pseudo) {
            localPlain = payload;
            localPlainPseudo = true;
            plainFallback = payload;
            plainFallbackPseudo = true;
          }
          done(payload);
          return;
        }
        if (payload && (!localPlain || (!localPlainPseudo && pseudo))) {
          localPlain = payload;
          localPlainPseudo = pseudo;
          plainFallback = payload;
          plainFallbackPseudo = pseudo;
          // 有纯文本但同步歌词还在路上时，先把纯文本发出去，后续结果不再覆盖。
          // 仅在主链路未结束且非预取模式下调度，避免重复创建定时器或覆盖真同步缓存。
          // 注意：在 Loon 请求阶段 race 模式下（onPlainFallback 存在），不能在官方响应未回来前
          // 直接写缓存，否则慢速官方歌词随后胜出时缓存已被第三方纯文本污染；由 onPlainFallback 在确认官方 miss 后再写。
          if (!prefetching && !settled && plainTimer === undefined && typeof setTimeout === "function") {
            plainTimer = setTimeout(() => {
              plainTimer = undefined;
              if (finished || settled || prefetching || officialWon || !plainFallback) return;
              if (onPlainFallback) {
                onPlainFallback();
              } else {
                writeLyricsCache(writeKey, plainFallback);
                emit(plainFallback);
              }
            }, PLAIN_FALLBACK_MS);
          }
        }
        remaining -= 1;
        checkAllDone();
      });
    }
  }

  function lookup(name, title, artist, duration, cb) {
    if (name === "lrclib") return lookupLrclib(title, artist, duration, cb);
    if (name === "netease") return lookupNetease(title, artist, duration, cb);
    if (name === "qq") return lookupQq(title, artist, duration, cb);
    if (name === "musixmatch") return lookupMusixmatch(title, artist, duration, cb);
    cb(null);
  }

  // LRCLIB：/api/get 与 /api/search 都会带回歌词。完整曲名、去掉装饰括号后的
  // 曲名、以及繁→简折叠后的写法，各发 get + search；歌名-only 的搜索也放进
  // 同一批。全部并行，首个通过校验的同步歌词立即返回——不再有串行的兜底轮次。
  function lookupLrclib(title, artist, duration, cb) {
    const cleanTitle = queryTitle(title);
    // DJ 版本常换制作人署名，查询时不带歌手；pickRecord 仍会拿 artist 做打分。
    const queryArtist = isDj(title) ? "" : artist;
    const fold = (value) => (foldHanVariants && typeof SPOTIFY_HAN_VARIANTS !== "undefined"
      ? SPOTIFY_HAN_VARIANTS.fold(String(value || ""))
      : String(value || ""));

    // 每个曲名配对应的歌手写法；繁简折叠后的曲名配折叠后的歌手。
    const variants = [];
    const addVariant = (name, singer) => {
      const text = String(name || "").trim();
      if (!text) return;
      const key = text + "\n" + String(singer || "");
      if (variants.some((item) => item.key === key)) return;
      variants.push({ key: key, name: text, artist: String(singer || "") });
    };
    addVariant(title, queryArtist);
    addVariant(cleanTitle, queryArtist);
    if (foldHanVariants && typeof SPOTIFY_HAN_VARIANTS !== "undefined") {
      const foldedArtist = fold(queryArtist);
      addVariant(fold(title), foldedArtist);
      addVariant(fold(cleanTitle), foldedArtist);
    }

    const lists = [];
    const records = [];
    let done = false;
    // 候选必须摊平成一维：search 回来的是数组，get 回来的是单条记录。
    // 以前这里直接 concat 数组，pickRecord 收到的是「数组套数组」，只有 /api/get
    // 的结果会被考虑，search 里的同名版本全被丢掉 —— 纯文本兜底基本等于没生效。
    const all = () => {
      const out = [];
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const item of list) out.push(item);
      }
      for (const record of records) out.push(record);
      return out;
    };
    const syncedPick = () => pickRecord(all().filter(isSynced), title, duration, artist);

    // 先把所有请求列出来再统一发出：同步回调不会在批次中途把 pending 减到 0，
    // pending 减到 0，避免提前判定「都没命中」。
    const specs = [];
    const addSpec = (path, name, singer) => {
      const query = "track_name=" + encodeURIComponent(name) + (singer ? "&artist_name=" + encodeURIComponent(singer) : "");
      const url = "https://lrclib.net/api/" + path + "?" + query;
      if (specs.some((item) => item.url === url)) return;
      specs.push({ url: url, path: path });
    };
    for (let i = 0; i < variants.length; i++) {
      const item = variants[i];
      addSpec("get", item.name, item.artist);
      if (i < 2) addSpec("search", item.name, item.artist);
    }
    const baseName = cleanTitle || title;
    const foldedName = fold(baseName);
    if (foldedName !== baseName) addSpec("search", foldedName, fold(queryArtist));
    // 歌手写法不一致（feat. / 多歌手 / 翻译名）时的兜底也并进首轮。
    addSpec("search", baseName, "");
    if (foldedName !== baseName) addSpec("search", foldedName, "");
    if (!specs.length) {
      cb(null);
      return;
    }
    let pending = specs.length;

    const settle = (added) => {
      pending -= 1;
      if (done) return;
      if (added) {
        const hit = syncedPick();
        if (hit) {
          done = true;
          cb(withProvider(hit, "LRCLIB"));
          return;
        }
      }
      if (pending) return;
      done = true;
      // 严格规则一条都没命中时，再用「同名 + 时长」放宽一轮：歌手写法对不上
      // （feat. / 制作人署名 / 翻译名）的曲目在这一轮会被救回来。
      const combined = all();
      const picked = pickRecord(combined, title, duration, artist)
        || pickRecord(combined, title, duration, artist, matchesSongLoose);
      cb(picked ? withProvider(picked, "LRCLIB") : null);
    };

    for (const spec of specs) {
      httpGetJson(spec.url, (data) => {
        let added = false;
        if (spec.path === "get") {
          if (data && "object" === typeof data) { records.push(data); added = true; }
        } else if (Array.isArray(data) && data.length) {
          lists.push(data);
          added = true;
        }
        settle(added);
      });
    }
  }

  function decodeHtmlEntities(text) {
    if (typeof text !== "string" || text.indexOf("&") < 0) return String(text || "");
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|apos|quot|amp|lt|gt|nbsp);/g, (whole, body) => {
      if (body.charAt(0) === "#") {
        const code = body.charAt(1) === "x" || body.charAt(1) === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return HTML_ENTITIES[body] || whole;
    });
  }

  function makeLyricRecord(provider, providerId, text) {
    if (!text) return null;
    if (LRC_HAS_STAMP.test(text)) return { provider: provider, providerId: providerId, syncedLyrics: text };
    const trimmed = String(text).trim();
    if (!trimmed || INSTRUMENTAL_NOTICE.test(trimmed)) return null;
    return { provider: provider, providerId: providerId, plainLyrics: trimmed };
  }

  // 网易云：搜索接口不需要 token，中文曲库覆盖最好。
  function lookupNetease(title, artist, duration, cb) {
    const queryArtist = isDj(title) ? "" : artist;
    const query = encodeURIComponent(queryTitle(title) + (queryArtist ? " " + queryArtist : ""));
    const headers = { Referer: "https://music.163.com/", "User-Agent": BROWSER_UA };
    const artistOf = (item) => (item.artists || []).reduce((names, a) => names.concat(artistNames(a)), []);
    const durationOf = (item) => Number(item.duration) / 1000;
    httpGetJson("https://music.163.com/api/search/get?s=" + query + "&type=1&limit=10&offset=0", (data) => {
      const songs = data && data.result && data.result.songs;
      // 同一首歌的歌词只取一次：alias 补全期间的预取和正式候选会并行，
      // 后到的调用合并到在途请求上，不重复打接口。
      const lyrics = Object.create(null);
      const waiting = Object.create(null);
      const fetchLyric = (song, next) => {
        const id = String(song.id);
        if (lyrics[id] !== undefined) {
          next(lyrics[id]);
          return;
        }
        if (waiting[id]) {
          waiting[id].push(next);
          return;
        }
        waiting[id] = [next];
        httpGetJson("https://music.163.com/api/song/lyric?id=" + id + "&lv=-1&kv=-1&tv=-1", (lyric) => {
          const text = lyric && lyric.lrc && lyric.lrc.lyric;
          const record = makeLyricRecord("NetEase", id, text);
          lyrics[id] = record;
          const callbacks = waiting[id] || [];
          delete waiting[id];
          for (const fn of callbacks) fn(record);
        }, headers);
      };
      // 先按严格规则找；落空后先走歌手 alias 核对，alias 也对不上时再放宽。
      // 不能在 alias 之前就放宽歌手：同名的别的歌手版本会抢先命中，alias 白查。
      const ranked = rankSongs(songs, title, artist, duration, (item) => item.name, artistOf, durationOf);
      if (ranked.length) {
        tryCandidates(ranked, fetchLyric, cb);
        return;
      }
      // 搜索结果可能缺少歌手别名：只对匹配的曲目按歌手 ID 补全，最多 3 次请求。
      const pending = [];
      if (artist && Array.isArray(songs)) {
        const speculative = [];
        for (const song of songs) {
          if (!song || !matchesSong(title, "", duration, song.name, "", durationOf(song))) continue;
          const people = Array.isArray(song.artists) ? song.artists : [];
          if (matchesArtist(artist, artistOf(song))) continue;
          // 歌名 / 时长已对上、只差歌手写法：先把歌词取回来，alias 确认后直接复用。
          if (speculative.length < 2) speculative.push(song);
          for (const person of people) {
            if (!person || !/^\d+$/.test(String(person.id)) || pending.some((p) => p.id === person.id)) continue;
            if (pending.length < 3) pending.push(person);
          }
        }
        // 预取与歌手详情并行发出；晚到的结果由 fetchLyric 合并。
        for (const song of speculative) fetchLyric(song, () => {});
      }
      const resolve = () => {
        if (!pending.length) {
          tryCandidates(rankSongsWithFallback(songs, title, artist, duration, (item) => item.name, artistOf, durationOf), fetchLyric, cb);
          return;
        }
        // 歌手详情请求并行发出，全部回来后再统一补 alias。
        let left = pending.length;
        for (const person of pending) {
          httpGetJson("https://music.163.com/api/artist/" + person.id, (details) => {
            const verified = details && details.artist;
            if (verified && String(verified.id) === String(person.id) && Array.isArray(songs)) {
              for (const song of songs) {
                for (const candidate of (song && Array.isArray(song.artists) ? song.artists : [])) {
                  if (candidate && candidate.id === person.id) candidate.alias = artistNames(candidate).concat(artistNames(verified));
                }
              }
            }
            left -= 1;
            if (!left) {
              // 已经查过歌手 ID / alias 仍对不上，说明是另一位歌手的同名版本，
              // 不再用「同名 + 时长」放宽，避免贴错歌词。
              tryCandidates(rankSongs(songs, title, artist, duration, (item) => item.name, artistOf, durationOf), fetchLyric, cb);
            }
          }, headers);
        }
      };
      resolve();
    }, headers);
  }

  // QQ 音乐：搜索拿 songmid，再用 nobase64=1 取明文 LRC。
  function lookupQq(title, artist, duration, cb) {
    const queryArtist = isDj(title) ? "" : artist;
    const query = encodeURIComponent(queryTitle(title) + (queryArtist ? " " + queryArtist : ""));
    const headers = { Referer: "https://y.qq.com/", "User-Agent": MOBILE_UA };
    // QQ 旧版 client_search_cp 在部分网络下会直接 500 且要等 5 秒；
    // search_for_qq_cp 是同一个搜索服务的移动端入口，返回结构一致。
    httpGetJson("https://c.y.qq.com/soso/fcgi-bin/search_for_qq_cp?w=" + query + "&format=json&n=10&p=1", (data) => {
      const list = data && data.data && data.data.song && data.data.song.list;
      const candidates = rankSongsWithFallback(list, title, artist, duration, (item) => item.songname,
        (item) => (item.singer || []).reduce((names, a) => names.concat(artistNames(a)), []), (item) => Number(item.interval));
      tryCandidates(candidates, (picked, next) => {
        httpGetJson(
          "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=" + encodeURIComponent(String(picked.songmid)) + "&format=json&nobase64=1&g_tk=5381",
          (lyric) => {
            const text = lyric && lyric.lyric ? decodeHtmlEntities(lyric.lyric) : "";
            next(makeLyricRecord("QQ Music", String(picked.songmid), text));
          },
          headers,
        );
      }, cb);
    }, headers);
  }

  // Musixmatch：沿用 EeveeSpotify 的做法，先用固定 app_id 换匿名 token，
  // 再调 macro.subtitles.get 拿逐行字幕。两跳各给短超时：整条链路的总预算是
  // 4.5s，token 慢就等于这一源白等。token 大约 10 分钟有效，存起来省一次往返。
  function cachedMusixToken() {
    const mark = readMark(MMX_TOKEN_KEY);
    if (!mark || !mark.token || !Number(mark.at)) return "";
    if (Date.now() - Number(mark.at) >= MMX_TOKEN_TTL_MS) return "";
    return String(mark.token);
  }

  // 按 spotify id 或 isrc 取字幕；validate 用来做曲目校验（ISRC 直查时不需要）。
  function musixSubtitles(params, validate, cb) {
    const withToken = (userToken) => {
      if (!userToken) {
        cb(null);
        return;
      }
      let target = "https://apic.musixmatch.com/ws/1.1/macro.subtitles.get?format=json&app_id=" + MMX_APP_ID +
        "&usertoken=" + encodeURIComponent(userToken) + "&subtitle_format=lrc&user_language=zh";
      if (params.isrc) {
        target += "&track_isrc=" + encodeURIComponent(params.isrc);
      } else {
        target += "&track_spotify_id=" + encodeURIComponent(params.spotifyId || "");
        if (params.title) target += "&q_track=" + encodeURIComponent(params.title);
        if (params.artist) target += "&q_artist=" + encodeURIComponent(params.artist);
      }
      httpGetJson(target, (data) => {
        const status = data && data.message && data.message.header && data.message.header.status_code;
        const calls = data && data.message && data.message.body && data.message.body.macro_calls;
        // token 失效时清掉缓存，下一次重新换。
        if (data && Number(status) !== 200) writeMark(MMX_TOKEN_KEY, null);
        const matched = calls && calls["matcher.track.get"] && calls["matcher.track.get"].message;
        const track = matched && matched.body && matched.body.track;
        // 字幕接口可能返回无关的默认结果，需同时校验曲目匹配与字幕状态。
        if (Number(status) !== 200 || !matched || !matched.header || Number(matched.header.status_code) !== 200 ||
            !track || Number(track.instrumental) === 1 || (validate && !validate(track))) {
          cb(null);
          return;
        }
        const sub = calls && calls["track.subtitles.get"] && calls["track.subtitles.get"].message;
        const list = sub && sub.body && sub.body.subtitle_list;
        const first = Array.isArray(list) ? list[0] : null;
        const body = first && first.subtitle && first.subtitle.subtitle_body;
        if (!sub || !sub.header || Number(sub.header.status_code) !== 200 || !body || Number(first.subtitle.restricted) === 1) {
          cb(null);
          return;
        }
        cb({ provider: "Musixmatch", providerId: String(first.subtitle.subtitle_id || ""), syncedLyrics: body });
      }, null, MMX_TIMEOUT_MS);
    };
    const cached = cachedMusixToken();
    if (cached) {
      withToken(cached);
      return;
    }
    httpGetJson("https://apic.musixmatch.com/ws/1.1/token.get?app_id=" + MMX_APP_ID, (token) => {
      const userToken = token && token.message && token.message.body && token.message.body.user_token;
      if (userToken) writeMark(MMX_TOKEN_KEY, { token: String(userToken), at: Date.now() });
      withToken(userToken);
    }, null, MMX_TOKEN_TIMEOUT_MS);
  }

  function lookupMusixmatch(title, artist, duration, cb) {
    // 该接口不提供足够的场次信息，Live 曲目直接跳过。
    if (isLive(title)) { cb(null); return; }
    const queryArtist = isDj(title) ? "" : artist;
    musixSubtitles(
      { spotifyId: trackId, title: title, artist: queryArtist },
      (track) => matchesSong(title, artist, duration, track.track_name, track.artist_name, Number(track.track_length)),
      cb,
    );
  }

  function lookupMusixmatchByIsrc(isrc, cb) {
    // ISRC 已经是「同一首录音」的强标识，这里不再做名字校验。
    musixSubtitles({ isrc: isrc }, null, cb);
  }

  // ---- ISRC 反查（Deezer 公开 API，不需要 token）--------------------------
  //
  // 用它解决两类漏配：Spotify 上的曲名 / 歌手写法太特殊（feat.、译名、装饰括号、
  // CJK 罗马字），以及同名不同版。拿到 Deezer 的规范写法与 ISRC 后：
  //   * Musixmatch 可以用 track_isrc 直查字幕，完全不依赖名字匹配；
  //   * LRCLIB / 网易云 / QQ 用规范写法再搜一轮，命中率明显高于原名。
  // Deezer 本身不提供歌词，它只用来「认出这首歌是谁」。
  function lookupDeezer(title, artist, duration, cb) {
    const clean = (value) => String(value || "").replace(/["\\]/g, " ").trim();
    const query = 'track:"' + clean(title) + '"' + (artist ? ' artist:"' + clean(artist) + '"' : "");
    httpGetJson(DEEZER_API + "/search?q=" + encodeURIComponent(query) + "&limit=5", (data) => {
      const list = data && Array.isArray(data.data) ? data.data : [];
      if (!list.length) {
        cb(null);
        return;
      }
      let picked = null;
      for (const item of list) {
        if (!item || !item.title) continue;
        const singer = item.artist && item.artist.name;
        if (matchesSong(title, artist, duration, item.title, singer, Number(item.duration))) {
          picked = item;
          break;
        }
      }
      if (!picked) {
        // 严格规则没命中时按放宽规则再试一次（同名 + 时长），仍然要求曲名完全一致。
        for (const item of list) {
          if (!item || !item.title) continue;
          const singer = item.artist && item.artist.name;
          if (matchesSongLoose(title, artist, duration, item.title, singer, Number(item.duration))) {
            picked = item;
            break;
          }
        }
      }
      if (!picked || !picked.id) {
        cb(null);
        return;
      }
      httpGetJson(DEEZER_API + "/2/track/" + picked.id, (detail) => {
        const track = detail && detail.id ? detail : null;
        if (!track || !track.title) {
          cb(null);
          return;
        }
        cb({
          title: String(track.title),
          artist: String((track.artist && track.artist.name) || (picked.artist && picked.artist.name) || ""),
          duration: Number(track.duration) || Number(picked.duration) || 0,
          isrc: String(track.isrc || ""),
        });
      }, null, DEEZER_TIMEOUT_MS);
    }, null, DEEZER_TIMEOUT_MS);
  }

  function withProvider(record, name) {
    const out = {};
    for (const key in record) {
      if (Object.prototype.hasOwnProperty.call(record, key)) out[key] = record[key];
    }
    out.provider = name;
    return out;
  }

  function isSynced(record) {
    return Boolean(record && "string" == typeof record.syncedLyrics && record.syncedLyrics.trim());
  }

  function rankSongs(list, title, artist, duration, nameOf, artistOf, durationOf, matcher) {
    if (!Array.isArray(list)) return [];
    const wanted = normalize(queryTitle(title));
    const singer = normalize(artist);
    const matches = matcher || matchesSong;
    const score = (item) => {
      const name = normalize(queryTitle(nameOf(item)));
      const seconds = durationOf(item);
      return (name === wanted ? 4 : name.indexOf(wanted) === 0 ? 2 : 0)
        + (singer && matchesArtist(artist, artistOf(item)) ? 8 : 0)
        + (Number.isFinite(duration) && duration > 0 && Math.abs(seconds - duration) <= 4 ? 6 : 0);
    };
    return list.filter((item) => item && matches(title, artist, duration, nameOf(item), artistOf(item), durationOf(item)))
      .sort((a, b) => score(b) - score(a)).slice(0, 3);
  }

  // 严格轮没结果时再按放宽规则挑一遍。曲名仍要完全相等，所以不会串到同名
  // 不同版的另一首；只有歌手写法不一致这类「曲库里其实有这首歌」的情况才会救回来。
  function rankSongsWithFallback(list, title, artist, duration, nameOf, artistOf, durationOf) {
    const strict = rankSongs(list, title, artist, duration, nameOf, artistOf, durationOf);
    if (strict.length) return strict;
    return rankSongs(list, title, artist, duration, nameOf, artistOf, durationOf, matchesSongLoose);
  }

  function isLive(title) {
    return LIVE_MARK.test(String(title));
  }

  function isDj(title) {
    return DJ_VERSION_MARK.test(String(title));
  }

  function stripDecorativeParentheses(value) {
    const text = String(value || "");
    const pairs = { "(": ")", "（": "）" };
    const stack = [];
    const remove = [];
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (pairs[char]) {
        stack.push({ start: i, close: pairs[char] });
        continue;
      }
      if (!stack.length || char !== stack[stack.length - 1].close) continue;
      const group = stack.pop();
      if (!stack.length) {
        const whole = text.slice(group.start, i + 1);
        const inner = text.slice(group.start + 1, i);
        if (!SONG_TITLE_VERSION_BRACKET.test(inner)) remove.push([group.start, i + 1]);
        SONG_TITLE_VERSION_BRACKET.lastIndex = 0;
      }
    }
    if (!remove.length) return text;
    let out = "";
    let start = 0;
    for (const range of remove) {
      out += text.slice(start, range[0]) + " ";
      start = range[1];
    }
    return out + text.slice(start);
  }

  // 去掉 DJ 版本标记后再比较曲名：Spotify 写 "Song (DJ版)"，曲库可能只写
  // "Song"；括号里是 "DJ Snake Remix" 这类制作人署名时不会误删。
  function stripDjVersion(title) {
    let text = String(title);
    text = text.replace(SONG_TITLE_BRACKET_GROUP, (whole, inner) => (DJ_VERSION_MARK.test(inner) ? " " : whole));
    return text.replace(SONG_TITLE_DASH_DJ, "").replace(SONG_TITLE_LEADING_DJ, "");
  }

  function songTitle(title) {
    let text = String(title).replace(SONG_TITLE_LIVE, "").replace(SONG_TITLE_LIVE_BRACKET, "");
    // 歌手名、版本说明不参与歌名比较：Spotify 常见 "Song (feat. X)"、
    // "Song - 2011 Remaster" 而曲库只写 "Song"。
    text = stripDjVersion(text);
    text = text.replace(SONG_TITLE_DASH_FEAT, "").replace(SONG_TITLE_DASH_EDITION, "");
    text = text.replace(SONG_TITLE_BRACKET_NOISE, "");
    return normalize(text);
  }

  // 查询第三方曲库时也先去掉 feat / remaster 等后缀；Live / Acoustic / Remix
  // 这类真正决定版本的信息保留，避免把现场版查成录音室版。
  // 括号里的影视 / 节目 / 歌手等装饰信息也一并去掉；只有包含版本词时才保留。
  // DJ 版本单独去掉，先按原曲名去搜，再靠 matchesSong 的放宽规则匹配。
  function queryTitle(title) {
    let text = stripDjVersion(String(title));
    text = text.replace(SONG_TITLE_DASH_FEAT, "").replace(SONG_TITLE_DASH_EDITION, "");
    text = text.replace(SONG_TITLE_BRACKET_NOISE, "");
    text = stripDecorativeParentheses(text);
    return text.replace(/\s+/g, " ").trim() || String(title);
  }

  // 曲名可能是 "Song (电影《…》主题曲)"，曲库只写 "Song"；两边都按完整曲名
  // 和去掉装饰括号后的曲名各比一次。版本词、Live、歌手等校验仍在 matchesSong
  // 里单独进行。
  function matchTitles(title, candidateTitle) {
    const wanted = [];
    for (const value of [songTitle(title), normalize(queryTitle(title))]) {
      if (value && wanted.indexOf(value) < 0) wanted.push(value);
    }
    for (const value of [songTitle(candidateTitle), normalize(queryTitle(candidateTitle))]) {
      if (value && wanted.indexOf(value) >= 0) return true;
    }
    return false;
  }

  function artistNames(person) {
    if (!person || "object" != typeof person) return [];
    return [person.name, person.trans].concat(Array.isArray(person.alias) ? person.alias : [],
      Array.isArray(person.transNames) ? person.transNames : []).filter((name) => typeof name === "string" && name.trim());
  }

  function matchesArtist(artist, candidates) {
    const names = [];
    const add = (value) => {
      if (typeof value !== "string") return;
      const text = value.trim();
      if (!text) return;
      names.push(text);
      for (const part of text.split(ARTIST_SPLIT)) {
        const name = part.trim();
        if (name) names.push(name);
      }
    };
    if (Array.isArray(candidates)) {
      for (const candidate of candidates) add(candidate);
    } else {
      add(candidates);
    }
    // 兼容曲库的“姓, 名”写法。
    const key = (name) => normalize(String(name || "").replace(/^([^,，]+)[,，]\s*([^,，]+)$/, "$2 $1"));
    const wanted = new Set([key(artist)]);
    for (const part of String(artist || "").split(ARTIST_SPLIT)) {
      if (part.trim()) wanted.add(key(part));
    }
    wanted.delete("");
    return names.some((name) => wanted.has(key(name)));
  }

  // LRCLIB 用秒，网易云搜索用毫秒，QQ 用秒；时长可能来自任一方。
  // 大于 10000 的值按毫秒归一，避免同一首歌因为单位不同被判成两首。
  function durationSeconds(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 10000 ? number / 1000 : number;
  }

  function matchesSong(title, artist, duration, candidateTitle, candidateArtist, candidateDuration) {
    if (!candidateTitle || !matchTitles(title, candidateTitle)) return false;
    if (isLive(title) !== isLive(candidateTitle)) return false;
    if (INSTRUMENTAL_MARK.test(candidateTitle) && !INSTRUMENTAL_MARK.test(title)) return false;
    // DJ 版本经常换制作人署名，歌手对不上不代表不是同一首；时长也可能因为
    // 加长 / 剪辑差出几十秒。命中 DJ 标记时放宽这两项，其余校验照旧。
    const dj = isDj(title) || isDj(candidateTitle);
    const singer = normalize(artist);
    if (singer && !dj && !matchesArtist(artist, candidateArtist)) return false;
    const stage = STAGE_MARK.exec(title);
    const otherStage = STAGE_MARK.exec(candidateTitle);
    if (stage && otherStage && stage[1] !== otherStage[1]) return false;
    // 时长是最便宜的「同名翻唱 / 伴奏 / 剪辑版」过滤器：两边都有时长时，
    // 相差超过 10 秒基本不是同一版。缺时长（Spotify 元数据没拿到）时不拦。
    const wantedDuration = durationSeconds(duration);
    const candidateSeconds = durationSeconds(candidateDuration);
    const timed = Number.isFinite(wantedDuration) && wantedDuration > 0 &&
      Number.isFinite(candidateSeconds) && candidateSeconds > 0;
    const delta = timed ? Math.abs(candidateSeconds - wantedDuration) : 0;
    // 仅凭 “Live” 无法确定具体场次，需再核对时长和场次信息。
    if (isLive(title)) {
      if (timed && delta > (dj ? 60 : 8)) return false;
      if (stage && !otherStage && (!timed || !singer)) return false;
    } else if (timed && delta > (dj ? 60 : 10)) {
      return false;
    }
    return true;
  }

  // 严格匹配失败后的第二轮：只放开「歌手」一项，曲名必须完全对得上
  // （不是前缀、不是包含），Live / 伴奏 / 场次仍按原规则拦。
  // 曲库侧常见「歌手写法不同 / 挂的制作人不同 / 合唱拆开」，严格轮会把整首歌
  // 判成没有歌词；这一轮用同名 + 时长兜底，同名加上时长对得上基本不会串歌。
  function matchesSongLoose(title, artist, duration, candidateTitle, candidateArtist, candidateDuration) {
    if (!candidateTitle) return false;
    const wanted = [songTitle(title), normalize(queryTitle(title))].filter(Boolean);
    const found = [songTitle(candidateTitle), normalize(queryTitle(candidateTitle))].filter(Boolean);
    if (!wanted.length || !found.some((name) => wanted.indexOf(name) >= 0)) return false;
    if (isLive(title) !== isLive(candidateTitle)) return false;
    if (INSTRUMENTAL_MARK.test(candidateTitle) && !INSTRUMENTAL_MARK.test(title)) return false;
    const stage = STAGE_MARK.exec(title);
    const otherStage = STAGE_MARK.exec(candidateTitle);
    if (stage && otherStage && stage[1] !== otherStage[1]) return false;
    const wantedDuration = durationSeconds(duration);
    const candidateSeconds = durationSeconds(candidateDuration);
    const timed = Number.isFinite(wantedDuration) && wantedDuration > 0 &&
      Number.isFinite(candidateSeconds) && candidateSeconds > 0;
    const singer = normalize(artist);
    // 场次对不上又缺时长 / 歌手时无法确认是不是同一场，这里仍按严格轮拦。
    if (stage && !otherStage && (!timed || !singer)) return false;
    if (timed) {
      // 同名不同版的时长差通常远大于 10 秒；两边都有时长时用它挡掉翻唱 / 剪辑版。
      if (Math.abs(candidateSeconds - wantedDuration) > 12) return false;
      return true;
    }
    // 没有时长可对时只认「毫无歧义」的情况：名字完全一致，且歌手也对得上或
    // 曲库里根本没写歌手。宁可少补一首，也不要把别的歌的歌词贴上去。
    return !singer || !candidateArtist || matchesArtist(artist, candidateArtist);
  }

  // 候选歌词请求并行发出（最多 3 个），首个拿到可解析歌词的胜出；全部没歌词
  // 时返回 null。
  function tryCandidates(candidates, fetch, cb, limit = 3) {
    if (stopped()) return;
    const picked = Array.isArray(candidates) ? candidates.slice(0, limit) : [];
    if (!picked.length) { cb(null); return; }
    let pending = picked.length;
    let done = false;
    for (const candidate of picked) {
      fetch(candidate, (record) => {
        if (stopped() || done) return;
        if (buildPayload(record)) {
          done = true;
          cb(record);
          return;
        }
        pending -= 1;
        if (!pending) {
          done = true;
          cb(null);
        }
      });
    }
  }

  // ---- 工具函数 ---------------------------------------------------------

  function toText(value) {
    if (typeof value === "string") return value;
    if (value instanceof ArrayBuffer) return utf8.decode(new Uint8Array(value));
    if (value && ArrayBuffer.isView(value)) return utf8.decode(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return "";
  }

  function toBytes(value) {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value && ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return new Uint8Array(0);
  }

  function hasLyrics(text) {
    try {
      const data = JSON.parse(text);
      const lines = data && data.lyrics && data.lyrics.lines;
      return Array.isArray(lines) && lines.some((line) => line && String(line.words || "").trim());
    } catch (e) {
      return false;
    }
  }

  function httpGetJson(target, callback, extraHeaders, timeoutMs) {
    httpGetText(target, (data) => {
      let parsed = null;
      try { parsed = data ? JSON.parse(data) : null; } catch (e) {}
      callback(parsed);
    }, extraHeaders, timeoutMs);
  }

  function httpGetText(target, callback, extraHeaders, timeoutMs) {
    if (stopped()) return;
    let done = false;
    const reply = (value) => {
      if (done || stopped()) return;
      done = true;
      callback(value);
    };
    try {
      const headers = { "User-Agent": USER_AGENT, Accept: target.indexOf("/embed/track/") >= 0 ? "text/html" : "application/json" };
      if (extraHeaders) {
        for (const key in extraHeaders) {
          if (Object.prototype.hasOwnProperty.call(extraHeaders, key)) headers[key] = extraHeaders[key];
        }
      }
      const ms = timeoutMs || 4000;
      // Shadowrocket 的 $httpClient timeout 单位是秒，传毫秒会被放大 1000 倍。
      const clientTimeout = typeof shadowrocketBase64From === "function" ? Math.max(1, Math.ceil(ms / 1000)) : ms;
      const options = { url: target, headers: headers, timeout: clientTimeout };
      // 元数据请求（open.spotify.com 的 oEmbed / embed）和 Musixmatch 换 token 的
      // 那一跳也走这里，它们成功不代表歌词源给过答复，所以统计只算真正的歌词查询。
      const counted = target.indexOf("open.spotify.com") < 0 && target.indexOf("/token.get") < 0;
      const onReply = (error, response, data) => {
        if (done || stopped()) return;
        const statusCode = Number(response && (response.status || response.statusCode));
        if (error || !response) {
          reply(null);
          return;
        }
        // 404 / 400 是第三方源的「确定没有」答复，算有效应答；5xx / 429 / 超时
        // 属于临时故障，不算，避免把网络故障写成 miss。
        if (statusCode === 404 || statusCode === 400) {
          if (counted) netAnswered += 1;
          reply(null);
          return;
        }
        if (!Number.isFinite(statusCode) || statusCode >= 400 || !data) {
          reply(null);
          return;
        }
        // 第三方接口不可控：超长响应不解析，避免 JSON.parse 占满内存。
        if ("string" != typeof data || data.length > MAX_HTTP_JSON_BYTES) {
          reply(null);
          return;
        }
        if (counted) netAnswered += 1;
        reply(data);
      };

      // 优先用客户端的 $httpClient；没有注入时回退到 QX 的 $task.fetch 和
      // 运行时自带的 fetch。某个客户端只实现了其中一种时也不会静默失败。
      if (typeof $httpClient !== "undefined" && $httpClient && typeof $httpClient.get === "function") {
        $httpClient.get(options, onReply);
        return;
      }
      if (typeof $task !== "undefined" && $task && typeof $task.fetch === "function") {
        $task.fetch({ url: target, headers: headers, timeout: ms }).then(
          (res) => onReply(null, { status: res.statusCode || res.status }, res.body),
          (err) => onReply(err, null, null),
        );
        return;
      }
      if (typeof fetch === "function") {
        const fetchOpt = { headers: headers };
        if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
          fetchOpt.signal = AbortSignal.timeout(ms);
        }
        fetch(target, fetchOpt).then(
          (res) => res.text().then((text) => onReply(null, { status: res.status }, text)),
          (err) => onReply(err, null, null),
        );
        return;
      }
      onReply(new Error("no http client"), null, null);
    } catch (e) {
      reply(null);
    }
  }

  function emit(payload) {
    if (protoMode) {
      const bytes = encodeProto(payload.lyrics.lines, payload.lyrics.syncType, payload.lyrics.provider,
        payload.lyrics.providerLyricsId, payload.lyrics.language, payload.colors);
      // 与官方响应头保持一致。
      finish({ status: 200, headers: { "Content-Type": "application/vnd.google.protobuf" }, body: bytes });
      return;
    }

    // 桌面端是跨域 fetch：合成响应必须带上原响应的 CORS 头，否则浏览器判定
    // 实际响应不可读，App 显示「无法加载这首歌曲的歌词」。
    finish(jsonResponse(JSON.stringify(payload)));
  }

  // 请求阶段合成没有官方响应头可抄。只有请求带 Origin（浏览器 / CEF 桌面端）
  // 时才补 CORS 头；iOS 原生客户端不带 Origin，返回的响应头和以前完全一致。
  function syntheticHeaders(contentType, length) {
    const headers = { "Content-Type": contentType };
    if (length !== undefined) headers["Content-Length"] = String(length);
    const origin = headerValue(req && req.headers, "origin");
    if (origin) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Credentials"] = "true";
      headers["Vary"] = "Origin";
    }
    return headers;
  }

  // 用官方响应头做底、只换 body：CORS 头（Access-Control-Allow-Origin 等）
  // 原样保留，Content-Length 按新 body 重算，Content-Encoding 去掉（脚本拿到的
  // 已经是解压后的字节，再声明 gzip / br 浏览器会解析失败）。
  function jsonResponse(body) {
    const headers = {};
    const source = res && res.headers;
    if (source && "object" == typeof source) {
      for (const key in source) {
        const lower = String(key).toLowerCase();
        if (lower === "content-length" || lower === "content-encoding"
          || lower === "content-type" || lower === "transfer-encoding") continue;
        headers[key] = source[key];
      }
    }
    let hasOrigin = false;
    for (const key in headers) {
      if (String(key).toLowerCase() === "access-control-allow-origin") hasOrigin = true;
    }
    if (!hasOrigin) {
      // 预检通过后，实际响应仍要回一条 Allow-Origin；带 authorization 头的
      // 请求按凭据模式处理，还需要 Allow-Credentials。
      const origin = headerValue(req && req.headers, "origin");
      headers["Access-Control-Allow-Origin"] = origin || "*";
      if (origin) {
        headers["Access-Control-Allow-Credentials"] = "true";
        headers["Vary"] = "Origin";
      }
    }
    headers["Content-Type"] = "application/json; charset=utf-8";
    headers["Content-Length"] = String(encoder.encode(body).length);
    return { status: 200, headers: headers, body: body };
  }

  function protoResponse(body) {
    const headers = {};
    let contentType = "";
    const source = res && res.headers;
    if (source && "object" == typeof source) {
      for (const key in source) {
        const lower = String(key).toLowerCase();
        if (lower === "content-length" || lower === "content-encoding" || lower === "transfer-encoding") continue;
        if (lower === "content-type") contentType = String(source[key] || "");
        else headers[key] = source[key];
      }
    }
    const bytes = toBytes(body);
    headers["Content-Type"] = contentType || "application/x-protobuf";
    headers["Content-Length"] = String(bytes.length);
    return { status: 200, headers: headers, body: body };
  }

  // ---- protobuf ---------------------------------------------------------
  //
  // 字段与官方 color-lyrics 响应一致（Content-Type: application/vnd.google.protobuf）：
  //   message Response   { LyricsData data = 1; LyricsColors colors = 2; }
  //   message LyricsData {
  //     bool timeSynchronized = 1;         // 1 = 逐行同步
  //     repeated LyricsLine lines = 2;     // 完整歌词
  //     string provider = 3;               // "MusixMatch"
  //     string providerLyricsId = 4;       // "9539392"
  //     string providerDisplayName = 5;    // "Musixmatch"
  //     bool isDenseTypeface = 8;          // 中日韩用更紧的字形
  //     string language = 10;              // "zh-Hant"
  //     LyricsRestriction restriction = 14;// 1 = showLyrics
  //     repeated LyricsLine previewLines = 17;  // 歌词卡用的前几行
  //   }
  //   message LyricsLine { int32 offsetMs = 1; string content = 2; }
  //   message LyricsColors { uint32 backgroundColor = 1; uint32 lineColor = 2; uint32 activeLineColor = 3; }
  //
  // previewLines 供 Now Playing 歌词卡使用，必须和完整歌词一起返回。

  function encodeLine(line) {
    const content = encoder.encode(String(line.words || ""));
    return pbConcat([pbUint(1, Number(line.startTimeMs) || 0), pbBytes(2, content)]);
  }

  function encodeProto(lines, syncType, provider, providerId, language, colors) {
    const parts = [pbUint(1, syncType === "LINE_SYNCED" ? 1 : 0)];
    for (let i = 0; i < lines.length; i += 1) parts.push(pbBytes(2, encodeLine(lines[i])));
    parts.push(pbBytes(3, encoder.encode(provider || "LRCLIB")));
    parts.push(pbBytes(4, encoder.encode(String(providerId === undefined || providerId === null ? "" : providerId))));
    parts.push(pbBytes(5, encoder.encode(provider || "LRCLIB")));

    const lang = String(language || "");
    const dense = /^(?:zh|ja|ko)(?:-|$)/i.test(lang);
    if (dense) parts.push(pbUint(8, 1));
    if (lang) parts.push(pbBytes(10, encoder.encode(lang)));
    parts.push(pbUint(14, 1));
    const preview = previewFromLines(lines);
    for (let i = 0; i < preview.length; i += 1) parts.push(pbBytes(17, encodeLine(preview[i])));

    const lyrics = pbConcat(parts);
    // colors 必须给：客户端拿它刷歌词页的背景和文字，字段缺失时是 0，alpha 也是 0，
    // 整页歌词就成了透明的。JSON 用有符号整数，protobuf 这里必须还原成 uint32。
    const argb = (value) => Number(value) >>> 0;
    const palette = colors || {};
    const colorsBytes = pbConcat([
      pbUint(1, argb(palette.background === undefined ? 0xff808080 : palette.background)),
      pbUint(2, argb(palette.text === undefined ? 0xff000000 : palette.text)),
      pbUint(3, argb(palette.highlightText === undefined ? 0xffffffff : palette.highlightText)),
    ]);
    return pbConcat([pbBytes(1, lyrics), pbBytes(2, colorsBytes)]);
  }

  function inspectProto(bytes) {
    try {
      const top = pbFields(bytes);
      for (let i = 0; i < top.length; i += 1) {
        const field = top[i];
        if (field.field !== 1 || field.wire !== 2) continue;
        const inner = pbFields(field.bytes);
        let count = 0;
        for (let j = 0; j < inner.length; j += 1) {
          if (inner[j].field === 2 && inner[j].wire === 2 && inner[j].bytes && inner[j].bytes.length) count += 1;
        }
        return { count, top, lyrics: field, inner };
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  // 官方歌词的语言标记决定要不要转简体：zh-Hant / zh-TW / zh-HK 直接转；
  // zh-Hans / zh-CN 默认不动，但正文出现繁体特征字时仍会补一次转换；
  // "zh" 或缺失时完全按正文判断。
  function hanLanguage(value) {
    const lang = String(value || "").trim().toLowerCase();
    if (!lang) return "unknown";
    if (!/^zh(?:$|[-_])/.test(lang)) return "other";
    if (/hant|[-_](?:tw|hk|mo)(?:$|[-_])/.test(lang)) return "hant";
    if (/hans|[-_](?:cn|sg)(?:$|[-_])/.test(lang)) return "hans";
    return "zh";
  }

  // 语言标记只用来排除「明确是外语」的响应；zh / zh-Hans / az-Hant / 缺失时
  // 一律逐行尝试折叠。fold() 对简体是 no-op，含假名的行会单独跳过。
  // 之前用 isTraditional(sample) 做整首开关，样本里只要混进一个假名或
  // TRAD_HINT 没覆盖到的繁体字，整首歌词就不会转 —— 这是偶发漏转的主因。
  function shouldFoldHan(kind, sample) {
    if (kind === "other") return false;
    // 语言缺失时，含假名的样本更像日文，保持原样；纯中文仍逐行折叠。
    if (kind === "unknown" && KANA_MARK.test(String(sample || ""))) return false;
    return true;
  }

  function protoLineText(field) {
    try {
      const line = pbFields(field.bytes);
      let out = "";
      for (let i = 0; i < line.length; i += 1) {
        const part = line[i];
        if (part.wire !== 2) continue;
        const text = toText(part.bytes);
        if (CJK_MARK.test(text) || KANA_MARK.test(text)) out += text;
      }
      return out;
    } catch (e) {
      // 单行解析失败时按没有正文处理，整条响应仍然可以放行。
    }
    return "";
  }

  // 采样时收集整首歌的汉字与假名行（最多 200 行）：既跳过长英文前奏，也避免
  // 歌曲后半段才出现的「妳」等繁体字被前 40 行截断漏判，且保留日文纯假名行。
  function protoSample(inner) {
    const sample = [];
    const fallback = [];
    let hasHan = false;
    for (let i = 0; i < inner.length; i += 1) {
      const field = inner[i];
      if (!((field.field === 2 || field.field === 17) && field.wire === 2)) continue;
      const text = protoLineText(field);
      if (!text) continue;
      if (CJK_MARK.test(text) || KANA_MARK.test(text)) {
        if (CJK_MARK.test(text)) hasHan = true;
        if (sample.length < 200) sample.push(text);
        if (sample.length >= 200) break;
      } else if (fallback.length < 40) {
        fallback.push(text);
      }
    }
    return { text: (sample.length ? sample : fallback).join(""), hasHan: hasHan };
  }

  // 只改歌词行里的文本字段，offsetMs（wire 0）和未知字段按原字节保留。
  // 官方行通常只有 content(2)，逐字歌词还会带 syllables 之类的子消息；
  // 这里对所有 wire 2 文本字段做折叠，字段号变了也能覆盖。
  // 官方歌词里有只带时间戳、没有正文的空行，这种行原样写回。
  function foldProtoLine(field) {
    let line;
    try {
      line = pbFields(field.bytes);
    } catch (e) {
      return null;
    }
    let changed = false;
    const out = [];
    for (let i = 0; i < line.length; i += 1) {
      const part = line[i];
      if (part.wire === 2) {
        const text = toText(part.bytes);
        // 跳过含二进制控制字节的嵌套子消息（如 syllables），避免把 tag/长度当文本改坏；
        // 含假名的行视为日文，保持原样。
        if (CJK_MARK.test(text) && !KANA_MARK.test(text) && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) {
          const folded = SPOTIFY_HAN_VARIANTS.fold(text);
          if (folded !== text) {
            // toText 是非 fatal 解码；非法 UTF-8 重编码后会变样，这种行不碰。
            const original = encoder.encode(text);
            let valid = original.length === part.bytes.length;
            for (let j = 0; valid && j < original.length; j += 1) {
              if (original[j] !== part.bytes[j]) valid = false;
            }
            if (valid) {
              out.push(pbBytes(part.field, encoder.encode(folded)));
              changed = true;
              continue;
            }
          }
        }
      }
      out.push(pbEncodeField(part));
    }
    return changed ? pbConcat(out) : null;
  }

  // 官方 protobuf 的改写：歌词转简体 + restriction 归一。
  // 顶层 Response 与 LyricsData 的其它字段都按原字节写回，避免客户端解析异常。
  function rewriteOfficialProto(inspected) {
    if (!inspected) return null;
    const inner = inspected.inner;
    let language = "";
    for (let i = 0; i < inner.length; i += 1) {
      if (inner[i].field === 10 && inner[i].wire === 2) {
        language = toText(inner[i].bytes);
        break;
      }
    }
    const kind = hanLanguage(language);
    const sample = protoSample(inner);
    const fold = hansLyrics && typeof SPOTIFY_HAN_VARIANTS !== "undefined" && shouldFoldHan(kind, sample.text);
    const nextLanguage = fold && sample.hasHan && (kind === "hant" || kind === "zh") ? "zh-Hans" : "";

    let changed = false;
    const outInner = [];
    for (let i = 0; i < inner.length; i += 1) {
      const field = inner[i];
      if (fold && (field.field === 2 || field.field === 17) && field.wire === 2) {
        const folded = foldProtoLine(field);
        if (folded) {
          outInner.push(pbBytes(field.field, folded));
          changed = true;
          continue;
        }
      }
      if (nextLanguage && field.field === 10 && field.wire === 2) {
        outInner.push(pbBytes(10, encoder.encode(nextLanguage)));
        changed = true;
        continue;
      }
      // 免费号额度用完时服务端回 3，客户端只显示额度提示；改回 1 后正常放行。
      if (field.field === 14 && field.wire === 0) {
        if (field.value !== 1) changed = true;
        outInner.push(pbUint(14, 1));
        continue;
      }
      outInner.push(pbEncodeField(field));
    }
    if (!changed) return null;

    const outTop = [];
    for (let i = 0; i < inspected.top.length; i += 1) {
      const field = inspected.top[i];
      outTop.push(field === inspected.lyrics ? pbBytes(1, pbConcat(outInner)) : pbEncodeField(field));
    }
    return pbConcat(outTop);
  }

  function jsonSample(lines) {
    const sample = [];
    const fallback = [];
    let hasHan = false;
    if (!Array.isArray(lines)) return { text: "", hasHan: false };
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line || typeof line.words !== "string" || !line.words) continue;
      if (CJK_MARK.test(line.words) || KANA_MARK.test(line.words)) {
        if (CJK_MARK.test(line.words)) hasHan = true;
        if (sample.length < 200) sample.push(line.words);
        if (sample.length >= 200) break;
      } else if (fallback.length < 40) {
        fallback.push(line.words);
      }
    }
    return { text: (sample.length ? sample : fallback).join(""), hasHan: hasHan };
  }

  // 桌面端 JSON：lines 与 previewLines 都要转，逐字同步的 syllables 也跟着转，
  // 否则整行是简体、逐字高亮又跳回繁体。
  function foldJsonLine(line) {
    if (!line || "object" != typeof line) return false;
    // 含假名的行按日文处理，整行保持原样（包括逐字 syllables）。
    if (typeof line.words === "string" && KANA_MARK.test(line.words)) return false;
    let changed = false;
    if (typeof line.words === "string") {
      const folded = SPOTIFY_HAN_VARIANTS.fold(line.words);
      if (folded !== line.words) {
        line.words = folded;
        changed = true;
      }
    }
    if (Array.isArray(line.syllables)) {
      for (let i = 0; i < line.syllables.length; i += 1) {
        const syllable = line.syllables[i];
        if (!syllable || typeof syllable.words !== "string" || KANA_MARK.test(syllable.words)) continue;
        const folded = SPOTIFY_HAN_VARIANTS.fold(syllable.words);
        if (folded !== syllable.words) {
          syllable.words = folded;
          changed = true;
        }
      }
    }
    return changed;
  }

  function foldJsonLines(lines) {
    if (!Array.isArray(lines)) return false;
    let changed = false;
    for (let i = 0; i < lines.length; i += 1) {
      if (foldJsonLine(lines[i])) changed = true;
    }
    return changed;
  }

  // 官方 JSON 的改写：删掉额度限制，并按语言标记把正文转成简体。
  // 返回 null 表示不需要改，调用方原样放行。
  function rewriteOfficialJson(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return null;
    }
    const lyrics = data && data.lyrics;
    if (!lyrics || "object" != typeof lyrics) return null;

    let changed = false;
    if (Object.prototype.hasOwnProperty.call(lyrics, "restriction")) {
      delete lyrics.restriction;
      changed = true;
    }
    if (hansLyrics && typeof SPOTIFY_HAN_VARIANTS !== "undefined") {
      const kind = hanLanguage(lyrics.language);
      const sample = jsonSample(lyrics.lines);
      const fold = shouldFoldHan(kind, sample.text);
      if (fold) {
        if (foldJsonLines(lyrics.lines)) changed = true;
        if (foldJsonLines(lyrics.previewLines)) changed = true;
        if (sample.hasHan && (kind === "hant" || kind === "zh")) {
          lyrics.language = "zh-Hans";
          changed = true;
        }
      }
      // alternatives 是另一份译文；无论主歌词是不是繁体，只要译文自身是繁体就一起转。
      const alternatives = Array.isArray(lyrics.alternatives) ? lyrics.alternatives : [];
      for (let i = 0; i < alternatives.length; i += 1) {
        const alt = alternatives[i];
        if (!alt || "object" != typeof alt) continue;
        const altKind = hanLanguage(alt.language);
        const altSample = jsonSample(alt.lines);
        if (!shouldFoldHan(altKind, altSample.text)) continue;
        if (foldJsonLines(alt.lines)) changed = true;
        if (altSample.hasHan && (altKind === "hant" || altKind === "zh")) {
          alt.language = "zh-Hans";
          changed = true;
        }
      }
    }
    return changed ? JSON.stringify(data) : null;
  }

  function pbEncodeField(f) {
    return f.raw;
  }

  // 直接拼 Uint8Array，避免逐字节 push 到普通数组：长歌词时既慢，
  // 也可能撞上 Function.prototype.apply 的参数上限。
  function pbConcat(list) {
    let size = 0;
    for (let i = 0; i < list.length; i += 1) size += list[i].length;
    const out = new Uint8Array(size);
    let at = 0;
    for (let i = 0; i < list.length; i += 1) {
      out.set(list[i], at);
      at += list[i].length;
    }
    return out;
  }

  function pbFields(bytes) {
    const out = [];
    let pos = 0;
    while (pos < bytes.length) {
      const start = pos;
      const key = pbReadVarint(bytes, pos);
      if (key.next < 0 || !Number.isSafeInteger(key.value) || key.value < 8) throw new Error("protobuf key");
      const field = Math.floor(key.value / 8);
      const wire = key.value % 8;
      if (wire === 0) {
        const value = pbReadVarint(bytes, key.next);
        if (value.next < 0) throw new Error("protobuf varint");
        out.push({ field: field, wire: 0, value: value.value });
        pos = value.next;
      } else if (wire === 2) {
        const len = pbReadVarint(bytes, key.next);
        if (len.next < 0 || !Number.isSafeInteger(len.value) || len.value > bytes.length - len.next) throw new Error("protobuf length");
        out.push({ field: field, wire: 2, bytes: bytes.subarray(len.next, len.next + len.value) });
        pos = len.next + len.value;
      } else if (wire === 5) {
        pos = key.next + 4;
        out.push({ field, wire });
      } else if (wire === 1) {
        pos = key.next + 8;
        out.push({ field, wire });
      } else {
        throw new Error("protobuf wire");
      }
      if (pos > bytes.length) throw new Error("protobuf truncated");
      out[out.length - 1].raw = bytes.subarray(start, pos);
    }
    return out;
  }

  function pbReadVarint(bytes, pos) {
    let value = 0;
    let shift = 0;
    while (pos < bytes.length) {
      const byte = bytes[pos];
      // 绝大多数是 1-4 字节的小整数，走位运算快路径；超出后再退回乘法。
      if (shift < 28) value |= (byte & 0x7f) << shift;
      else value += (byte & 0x7f) * Math.pow(2, shift);
      pos += 1;
      if (shift === 63 && byte > 1) break;
      if ((byte & 0x80) === 0) return { value: value, next: pos };
      shift += 7;
      if (shift > 63) break;
    }
    return { value: 0, next: -1 };
  }

  function pbWriteVarint(value) {
    const out = [];
    let rest = Math.max(0, Math.floor(value));
    // 字段号 / 长度 / 毫秒时间戳都小于 2^31，位运算比 % 和 Math.floor 快。
    if (rest <= 0x7fffffff) {
      while (rest >= 128) {
        out.push((rest & 0x7f) | 0x80);
        rest >>>= 7;
      }
      out.push(rest);
      return out;
    }
    while (rest >= 128) {
      out.push((rest % 128) | 128);
      rest = Math.floor(rest / 128);
    }
    out.push(rest);
    return out;
  }

  function pbUint(field, value) {
    return pbConcat([pbWriteVarint(field * 8), pbWriteVarint(value)]);
  }

  function pbBytes(field, bytes) {
    return pbConcat([pbWriteVarint(field * 8 + 2), pbWriteVarint(bytes.length), bytes]);
  }

  // 只有纯文本时，按歌曲时长把行均分出时间轴：能跟着滚动的歌词总比整屏文字有用。
  // 从第二行开始排（第一行通常留 1.2 秒前奏），最后一行落在结束前 4 秒。
  // 时长缺失或太短时不编时间轴，保持 UNSYNCED。
  function distributeLines(words, spanMs) {
    const first = 1200;
    const last = Math.max(first, spanMs - 4000);
    const step = words.length > 1 ? (last - first) / (words.length - 1) : 0;
    return words.map((text, index) => ({
      startTimeMs: String(Math.round(first + step * index)),
      words: text,
      syllables: [],
      endTimeMs: "0",
    }));
  }

  function plainWords(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function buildPayload(record) {
    if (!record || "object" != typeof record || record.instrumental) return null;

    if (typeof record.syncedLyrics === "string") {
      const lines = parseLrc(record.syncedLyrics);
      if (lines.length) return makePayload("LINE_SYNCED", lines, record);
    }

    if (typeof record.plainLyrics === "string") {
      const words = plainWords(record.plainLyrics);
      const span = Number(record.trackDurationMs) || 0;
      if (pseudoSync && words.length && span >= 20000) {
        const payload = makePayload("LINE_SYNCED", distributeLines(words, span), record);
        // 标记成伪同步：runSource 不让它提前收工，等真正的同步歌词先。
        if (payload) {
          record.pseudo = true;
          return payload;
        }
      }
      const lines = words.map((text) => ({ startTimeMs: "0", words: text, syllables: [], endTimeMs: "0" }));
      if (lines.length) return makePayload("UNSYNCED", lines, record);
    }

    return null;
  }

  // ISRC 反查拿回来的 record（只有时间轴歌词）转成 payload，走同一套规范化。
  function payloadFrom(record, duration) {
    if (record && duration && !record.trackDurationMs) record.trackDurationMs = Number(duration) * 1000;
    return buildPayload(record);
  }

  // 客户端按 startTimeMs 递增定位当前行，并据此滚动列表。外部来源的行统一在这里
  // 规范化：类型转字符串、丢掉无效和空行、按时间升序，避免乱序或空文本影响定位。
  function normalizeLines(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const line of raw) {
      if (!line || typeof line.words !== "string" || !line.words.trim()) continue;
      const ms = Number(line.startTimeMs);
      if (!Number.isSafeInteger(ms) || ms < 0) continue;
      out.push({ startTimeMs: String(ms), words: line.words, syllables: [], endTimeMs: "0" });
    }
    out.sort((a, b) => Number(a.startTimeMs) - Number(b.startTimeMs));
    return out;
  }

  // 客户端按严格结构读取这个对象，字段形状需要与官方 color-lyrics/v2 一致：
  //
  //   { lyrics: { syncType, lines[], provider, providerLyricsId, providerDisplayName,
  //               syncLyricsUri, isDenseTypeface, alternatives, language,
  //               isRtlLanguage, fullscreenAction },
  //     colors: { background, text, highlightText },
  //     hasVocalRemoval }
  //
  // iOS 与桌面共用同一套 JSON 形状。
  function makePayload(syncType, rawLines, record) {
    const lines = normalizeLines(rawLines);
    if (!lines.length) return null;
    // 补全歌词默认转简体：逐行折叠，简体 / 英文行是 no-op，含假名的日文行跳过。
    // 不做整首 isTraditional 判定，避免样本里混进假名或提示表没覆盖的繁体字时
    // 整首都不转（偶发漏转的来源之一）。
    if (hansLyrics && typeof SPOTIFY_HAN_VARIANTS !== "undefined") {
      for (let i = 0; i < lines.length; i += 1) {
        if (KANA_MARK.test(lines[i].words)) continue;
        lines[i].words = SPOTIFY_HAN_VARIANTS.fold(lines[i].words);
      }
    }
    const provider = record.provider || "LRCLIB";
    const id = record.providerId !== undefined ? record.providerId : record.id;
    const language = detectLanguage(lines);
    const preview = lines.slice(0, PREVIEW_LINES);
    // 值是 32 位有符号整数。
    const signed = (v) => (v > 0x7fffffff ? v - 0x100000000 : v);
    const palette = albumColors(record);
    return {
      lyrics: {
        syncType: syncType,
        lines: lines,
        provider: provider,
        providerLyricsId: id === undefined || id === null ? "" : String(id),
        providerDisplayName: provider,
        syncLyricsUri: "",
        isDenseTypeface: /^(?:zh|ja|ko)(?:-|$)/i.test(language),
        alternatives: [],
        language: language,
        isRtlLanguage: false,
        fullscreenAction: "FULLSCREEN_LYRICS",
        // 桌面端（CEF / xpui）直接读 previewLines 做歌词卡预览，缺这个字段会抛
        // TypeError（undefined.map），整页歌词退化成「无法加载」。官方 JSON
        // 一直带它，这里按同样的前 N 行补齐；iOS 走 protobuf，不受影响。
        previewLines: preview,
      },
      colors: {
        background: signed(palette.background),
        text: signed(palette.line),
        highlightText: signed(palette.active),
      },
      hasVocalRemoval: false,
    };
  }

  // ---- 歌词页配色 -------------------------------------------------------
  //
  // 官方歌词页把封面主色当背景，未激活的行用黑字，当前 / 已唱行用白字
  // （参考 EeveeSpotify 的 LyricsColors：backgroundColor=封面提取色，
  // lineColor=黑，activeLineColor=白）。默认值 0 会让整页透明，所以必须显式给。
  // 封面色统一压到中等亮度，黑字才不会在深色封面上消失；拿不到封面色时用
  // 灰色底，与参考实现的 Color.gray 兜底一致。
  function albumColors(record) {
    const line = 0xff000000;
    const active = 0xffffffff;
    const fallback = 0xff808080;
    const source = record && record.albumColor;
    const channel = (value) => Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
    if (!source || !Number.isFinite(Number(source.r)) || !Number.isFinite(Number(source.g)) || !Number.isFinite(Number(source.b))) {
      return { background: fallback, line: line, active: active };
    }
    const r = channel(source.r);
    const g = channel(source.g);
    const b = channel(source.b);
    const brightness = (r * 299 + g * 587 + b * 114) / 255000;
    const amount = Math.abs(0.5 - brightness);
    const mix = (value) => (brightness < 0.5
      ? Math.round(value * (1 - amount) + 255 * amount)
      : Math.round(value * (1 - amount)));
    const background = (0xff000000 | (mix(r) << 16) | (mix(g) << 8) | mix(b)) >>> 0;
    return { background: background, line: line, active: active };
  }

  // 公开 embed 页面（__NEXT_DATA__）同时带曲目元数据与封面主色。
  function parseEmbedTrack(html) {
    try {
      const match = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(String(html || ""));
      const data = match && JSON.parse(match[1]);
      const entity = data && data.props && data.props.pageProps && data.props.pageProps.state && data.props.pageProps.state.data && data.props.pageProps.state.data.entity;
      if (!entity || entity.type !== "track" || entity.id !== trackId || !(entity.title || entity.name)) return null;
      const artists = Array.isArray(entity.artists)
        ? entity.artists.filter(Boolean).map((item) => item && item.name).filter((name) => typeof name === "string" && name.trim())
        : [];
      const base = entity.visualIdentity && entity.visualIdentity.backgroundBase;
      const color = base && Number.isFinite(Number(base.red)) && Number.isFinite(Number(base.green)) && Number.isFinite(Number(base.blue))
        ? { r: Number(base.red), g: Number(base.green), b: Number(base.blue) }
        : null;
      return {
        title: String(entity.title || entity.name),
        artist: artists.join(", "),
        duration: Number(entity.duration) / 1000,
        color: color,
      };
    } catch (e) {
      return null;
    }
  }

  // LRC -> Spotify 的 lines。支持一行多个时间戳、[offset:±ms]、两位或三位毫秒。
  function parseLrc(text) {
    const out = [];
    let offset = 0;

    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;

      const off = LRC_OFFSET.exec(line);
      if (off) {
        offset = parseInt(off[1], 10) || 0;
        continue;
      }

      const stamps = [];
      let m;
      LRC_STAMP.lastIndex = 0;
      while ((m = LRC_STAMP.exec(line))) stamps.push(m);
      if (!stamps.length) continue;

      const words = line.replace(LRC_BRACKET, "").trim();
      if (!words) continue;

      for (const s of stamps) {
        const minutes = parseInt(s[1], 10);
        const seconds = parseInt(s[2], 10);
        const fracRaw = s[3] || "0";
        const frac = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length);
        let ms = Math.round((minutes * 60 + seconds + frac) * 1000) - offset;
        if (ms < 0) ms = 0;
        out.push({ startTimeMs: String(ms), words: words, syllables: [], endTimeMs: "0" });
      }
    }

    out.sort((a, b) => Number(a.startTimeMs) - Number(b.startTimeMs));
    return out;
  }

  // 同名曲目往往有好几版（原版、Video Edit、Extended Mix）。打分选版本：
  // 时长贴近的优先（时间轴才对得上），其次要有同步时间轴，其次曲名精确匹配。
  function pickRecord(list, title, duration, artist, matcher) {
    if (!Array.isArray(list) || !list.length) return null;
    const wanted = normalize(queryTitle(title));
    const matches = matcher || matchesSong;
    const usable = list.filter((item) => {
      if (!item || "object" != typeof item || item.instrumental) return false;
      if (!matches(title, artist, duration, item.trackName, item.artistName, Number(item.duration))) return false;
      return Boolean(
        (typeof item.syncedLyrics === "string" && item.syncedLyrics.trim()) ||
          (typeof item.plainLyrics === "string" && item.plainLyrics.trim()),
      );
    });
    if (!usable.length) return null;

    const synced = (item) => Boolean(item.syncedLyrics && item.syncedLyrics.trim());
    const named = (item) => normalize(queryTitle(item.trackName)) === wanted;
    const near = (item) =>
      Number.isFinite(duration) &&
      duration > 0 &&
      Number.isFinite(Number(item.duration)) &&
      Math.abs(Number(item.duration) - duration) <= 3;
    const singer = normalize(artist);
    const score = (item) => (synced(item) ? 2 : 0) + (named(item) ? 1 : 0) + (near(item) ? 4 : 0)
      + (singer && matchesArtist(artist, item.artistName) ? 8 : 0);

    let best = usable[0];
    let bestScore = score(best);
    for (let i = 1; i < usable.length; i += 1) {
      const current = score(usable[i]);
      if (current > bestScore) {
        best = usable[i];
        bestScore = current;
      }
    }
    return best;
  }

  function normalize(text) {
    // NFKC 处理全角 / 组合字符。查歌词时把繁体折叠成简体再比较：
    // Spotify 与曲库的繁简写法不同也能对上（可由 ignore_han_variants 关闭）。
    const value = String(text || "");
    const folded = foldHanVariants && typeof SPOTIFY_HAN_VARIANTS !== "undefined"
      ? SPOTIFY_HAN_VARIANTS.fold(value)
      : value;
    return folded
      .normalize("NFKC")
      .toLowerCase()
      .replace(NORMALIZE_DROP, "");
  }

  function detectLanguage(lines) {
    let hasHan = false;
    let scanned = 0;
    for (let i = 0; i < lines.length && scanned < 60; i += 1) {
      const words = lines[i] && lines[i].words;
      if (!words) continue;
      scanned += 1;
      if (KANA_MARK.test(words)) return "ja";
      if (HANGUL_MARK.test(words)) return "ko";
      if (HAN_MARK.test(words)) hasHan = true;
    }
    return hasHan ? "zh" : "en";
  }
})();

  // ------------------------------------------------------------ lyrics card
  //
  // 歌词卡是 Now Playing 滚动列表里的一格：列表里必须存在一个「歌词 section」，
  // 客户端才会把这一格排进卡片列表。结构：
  //
  //   section { field 5 { field 1: "spotify:track:{id}" }
  //             field 23 { field 1: "spotify:section:{section_id}" } }
  //
  // 官方没有歌词的曲目，服务端不下发这一格。这里按真实形状补一格，section id
  // 复用真实歌词 section 的值；只补当前曲目的列表，已有歌词 section 时不重复补。
  const LYRICS_SECTION_ID = "spotify:section:0JQ5DB6s3cssW5Bo6cGq21";
  const LYRICS_SECTION_ID_BYTES = TE.encode(LYRICS_SECTION_ID);

  function scrollTrackId(url) {
    // 路径式 /scroll/spotify:track:{id} 与查询式 /scroll?uri=spotify%3Atrack%3A{id}
    // 都要支持；桌面端两种都出现过。
    const match = /(?:\/scrollsita\/v\d+\/scroll\/|[?&]uri=)(?:spotify%3Atrack%3A|spotify:track:)([A-Za-z0-9]{22})/i.exec(url);
    return match ? match[1] : "";
  }

  // 在 Uint8Array 里用原生 indexOf 搜索 needle；比逐字节 JS 循环在 12MB 响应上快一个数量级。
  function containsBytes(buffer, needle) {
    if (!buffer || !buffer.length || buffer.length < needle.length) return false;
    const firstByte = needle[0];
    const last = buffer.length - needle.length;
    for (let i = buffer.indexOf(firstByte); i >= 0 && i <= last; i = buffer.indexOf(firstByte, i + 1)) {
      let j = 1;
      while (j < needle.length && buffer[i + j] === needle[j]) j += 1;
      if (j === needle.length) return true;
    }
    return false;
  }

  // 补卡前先做一次廉价的字节扫描：列表里已经有歌词 section 时不用去查歌词，
  // 避免每首官方有歌词的歌都白等一次第三方查询。patchScroll 内部也用同样的
  // 检测判断是否已有歌词 section，保持入口与补卡逻辑一致。
  function hasLyricsCard(buffer) {
    return containsBytes(buffer, LYRICS_SECTION_ID_BYTES);
  }

  function lyricsSection(trackId) {
    return serialize([
      fieldBytes(5, serialize([fieldString(1, "spotify:track:" + trackId)])),
      fieldBytes(23, serialize([fieldString(1, LYRICS_SECTION_ID)])),
    ]);
  }

  // ---- 曲目元数据回填 ---------------------------------------------------
  //
  // 歌词脚本取曲名 / 歌手要先读 spotify.track.meta；没命中就只能回源
  // open.spotify.com（oEmbed / embed），整条歌词链路跟着变慢。
  // scrollsita 的当前曲目 section 里本来就带着 track_title / artist_name
  // 的 metadata map，顺手抄一份写进同一个缓存：下次同一首再进 Now Playing
  // 就是零请求。
  //
  // 只在「section 里确实有当前曲目的 track 引用」时递归，并且限制遍历节点数，
  // 避免把 12MB 的列表整个走一遍。
  const META_TITLE_KEYS = ["track_title", "title", "track_name"];
  const META_ARTIST_KEYS = ["artist_name", "artist"];
  const META_WALK_LIMIT = 4000;

  function collectMetaPairs(bytes, found, depth, budget) {
    if (depth > 6 || budget.left <= 0) return;
    let fields;
    try {
      fields = parse(bytes);
    } catch (e) {
      return;
    }
    if (!fields) return;
    budget.left -= fields.length;
    // metadata map 的一项：{ 1: key, 2: value }
    if (fields.length === 2 && fields[0].w === 2 && fields[1].w === 2) {
      const key = fields[0].no === 1 ? text(fields[0]) : null;
      const value = fields[1].no === 2 ? text(fields[1]) : null;
      if (key && value && value.length <= 200) {
        if (!found.title && META_TITLE_KEYS.indexOf(key) >= 0) found.title = value;
        else if (!found.artist && META_ARTIST_KEYS.indexOf(key) >= 0) found.artist = value;
      }
    }
    if (found.title && found.artist) return;
    for (const f of fields) {
      if (f.w !== 2 || !f.p || f.p.length < 2) continue;
      collectMetaPairs(f.p, found, depth + 1, budget);
      if (found.title && found.artist) return;
    }
  }

  function rememberScrollMeta(bytes, trackId) {
    const remember = typeof globalThis !== "undefined" ? globalThis.__spotifyRememberTrackMeta : null;
    if (typeof remember !== "function" || !trackId) return;
    const hasMeta = typeof globalThis !== "undefined" ? globalThis.__spotifyHasTrackMeta : null;
    if (typeof hasMeta === "function" && hasMeta(trackId)) return;
    const found = { title: "", artist: "" };
    collectMetaPairs(bytes, found, 0, { left: META_WALK_LIMIT });
    if (!found.title) return;
    remember(trackId, found.title, found.artist, 0, null);
  }

  // 滚动页一次遍历：删广告 section + 补歌词 section。
  //
  // 只重建顶层字段 1 的 payload，保留的 section 和其余字段直接复用原始字节，
  // 不做整包 parse → serialize 校验。10MB 级别的响应在手机上重编码一次就要
  // 好几秒，客户端等不到就先渲染空列表了。
  function patchScroll(buffer, trackId, wantAds, wantCard) {
    if (!buffer || !buffer.length) return null;
    let top;
    let structure = null;
    let sections;
    try {
      top = wireParseFields(buffer);
      for (const f of top) {
        if (f.no === 1 && f.wire === 2) {
          structure = f;
          break;
        }
      }
      if (!structure) return null;
      sections = wireParseFields(structure.data);
    } catch (e) {
      return null;
    }

    const kept = [];
    let removed = 0;
    let hasLyrics = false;
    let sawTrackRef = false;
    // 认出来的卡片数量：section 里带 section id（23）/ 曲目引用（5）/ 广告内容（30）
    // 才算一列卡片。形状对不上说明这不是滚动页的卡片列表（或者客户端换了结构），
    // 这时插一个 section 进去会把整包结构写坏 —— 客户端解析失败后整页空白，
    // 比「没有歌词卡」严重得多，所以只删广告、不插卡。
    let recognized = 0;
    const trackRef = trackId ? TE.encode("spotify:track:" + trackId) : null;
    for (const section of sections) {
      if (section.no !== 1 || section.wire !== 2) {
        kept.push(section.raw);
        continue;
      }
      let ad = false;
      let hasTrack = false;
      let hasSectionId = false;
      try {
        // 歌词卡同时有字段 5（曲目引用）和字段 23（section id）。
        // 只看字段 5 会把相关推荐、下一首等卡片也误判为歌词卡，导致不补卡。
        wireScanFields(section.data, (no) => {
          if (no === 30) ad = true;
          else if (no === 5) hasTrack = true;
          else if (no === 23) hasSectionId = true;
          return ad && hasTrack && hasSectionId;
        });
      } catch (e) {
        return null;
      }
      if (!ad && wantAds && typeof hasAdTrackerBytes === "function" && hasAdTrackerBytes(section.data)) {
        ad = true;
      }
      if (ad || hasTrack || hasSectionId) recognized += 1;
      // 只有非广告的歌词 section 才算已有歌词卡，避免赞助卡误抑制补卡。
      if (!ad && hasTrack && hasSectionId) hasLyrics = true;
      // 当前曲目的 section 里通常带 track_title / artist_name，抄进元数据缓存。
      if (trackRef && hasTrack && containsBytes(section.data, trackRef)) {
        sawTrackRef = true;
        rememberScrollMeta(section.data, trackId);
      }
      if (wantAds && ad) {
        removed++;
        continue;
      }
      kept.push(section.raw);
    }

    // 只往「确实是一列卡片」的响应里插卡：列表形状对不上时插进去会把整包
    // 结构写坏，客户端解析失败后整页空白，比不补卡严重得多。
    // 判定条件放宽到「认出了任意一列卡片」或者「body 里确实有当前曲目的引用」，
    // 后者能兜住客户端换 section 结构、但列表确实属于这首歌的情况。
    const canAdd = !!trackId && !hasLyrics
      && (recognized > 0 || sawTrackRef || (trackRef && containsBytes(buffer, trackRef)));
    const addCard = canAdd && (typeof wantCard === "function" ? !!wantCard() : !!wantCard);
    if (!removed && !addCard) return null;
    if (addCard) kept.unshift(wireEncodeField(1, 2, lyricsSection(trackId)));

    const rebuilt = wireEncodeField(1, 2, wireConcat(kept));
    const parts = [];
    for (const f of top) parts.push(f === structure ? rebuilt : f.raw);
    const out = wireConcat(parts);
    return wireEqual(out, buffer) ? null : out;
  }

  // 入口：首页 / 搜索 / 滚动页的赞助内容过滤，滚动页额外补歌词卡对应的 section。
  const req = (typeof $request !== "undefined" && $request) || null;
  const res = (typeof $response !== "undefined" && $response) || null;
  if (!res) {
    $done({});
    return;
  }

  const url = res.url || (req && req.url) || "";
  const status = Number(res.status || res.statusCode);

  if (status >= 300) {
    $done({});
    return;
  }

  // 查询串很常见（?locale=zh / ?market=US）；只用 (?:\/|$) 会把这些请求整个放行。
  const HOME_URL = /\/casita\/v\d+\/home(?:\/|\?|$)/;
  const BROWSE_URL = /\/browsita\/v\d+\/browse(?:\/|\?|$)/;
  // 有些客户端把 URI 放在查询串里（/scroll?uri=...），不能只认 /scroll/{uri}。
  const SCROLL_URL = /\/scrollsita\/v\d+\/scroll(?:\/|\?|$)/;

  const isHome = HOME_URL.test(url);
  const isBrowse = BROWSE_URL.test(url);
  const isScroll = SCROLL_URL.test(url);
  const wantAds = adsOn;
  const wantCard = isScroll && lyricsOn;
  const wantNames = metaHans && typeof patchFeedNames === "function";
  if (!(isHome || isBrowse || isScroll) || !(wantAds || wantCard || wantNames)) {
    $done({});
    return;
  }

  let body = res.body;
  if (body instanceof ArrayBuffer) body = new Uint8Array(body);
  // 少数客户端在文本型响应上会直接给字符串；统一成字节后再做 protobuf 扫描。
  else if (typeof body === "string") body = WIRE_TEXT.encode(body);
  if (!body || !ArrayBuffer.isView(body) || !body.length) {
    $done({});
    return;
  }
  if (body.length > MAX_FEED_BYTES) {
    $done({});
    return;
  }

  const trackId = isScroll ? scrollTrackId(url) : "";

  function headerValue(headers, name) {
    if (!headers || "object" != typeof headers) return "";
    for (const key in headers) {
      if (String(key).toLowerCase() !== name) continue;
      const value = headers[key];
      if (Array.isArray(value)) return String(value[0] || "");
      return String(value === undefined || value === null ? "" : value);
    }
    return "";
  }

  // 换 body 时必须自己处理响应头，否则客户端拿到「新 body + 旧头」，整页直接空白：
  //   * Content-Length 要按新 body 重算。沿用旧长度客户端会按旧长度截断，
  //     protobuf 解析失败 —— Now Playing 走 connect-state 照旧显示，症状就是
  //     「只有卡片列表（scrollsita）没渲染」；
  //   * Content-Encoding 必须去掉。脚本拿到的是解压后的字节，再声明 gzip / br
  //     客户端解压失败，同样是空白列表；
  //   * CORS 头保留并在缺失时补上（桌面端 xpui 对这些接口是跨域 fetch）。
  function headersFor(length) {
    const source = res && res.headers;
    if (!source || "object" != typeof source) return null;
    const headers = {};
    let kept = 0;
    for (const key in source) {
      const lower = String(key).toLowerCase();
      if (lower === "content-length" || lower === "content-encoding" || lower === "transfer-encoding") continue;
      headers[key] = source[key];
      kept += 1;
    }
    // 拿不到原始响应头时返回 null，由 finish 退回「只换 body」的老路子。
    if (!kept) return null;
    headers["Content-Length"] = String(length);
    let hasOrigin = false;
    for (const key in headers) {
      if (String(key).toLowerCase() === "access-control-allow-origin") hasOrigin = true;
    }
    if (!hasOrigin) {
      const origin = headerValue(req && req.headers, "origin");
      if (origin) {
        headers["Access-Control-Allow-Origin"] = origin;
        headers["Access-Control-Allow-Credentials"] = "true";
        headers["Vary"] = "Origin";
      }
    }
    return headers;
  }

  const finish = (out) => {
    if (!out || same(out, body)) {
      $done({});
      return;
    }
    const headers = headersFor(out.length);
    if (!headers) {
      $done({ body: out });
      return;
    }
    $done({ status: status || 200, headers: headers, body: out });
  };

  // 任何异常都要落回原样放行：脚本不调用 $done，这条请求会挂到客户端超时，
  // 客户端拿不到 body，卡片列表整块空白。
  const safePatch = (fn) => {
    try {
      return fn();
    } catch (e) {
      return null;
    }
  };

  // 界面字形：在广告过滤 / 补卡之后再做一次纯字节的 metadata map 改写。
  const withNames = (out) => {
    if (!wantNames) return out;
    const named = safePatch(() => patchFeedNames(out || body));
    return named || out;
  };

  // 队列里的下一首：spotify.js 处理 connect-state 时写入 spotify.queue
  // （PlayerState: track = 7、next_tracks = 20）。只有队列里的当前曲目与本次
  // 滚动页一致时才认，避免用上一首歌的队列去预取。
  const nextQueueTrack = (current) => {
    const store = typeof $persistentStore !== "undefined" && $persistentStore ? $persistentStore : null;
    if (!store || !current) return "";
    try {
      const raw = store.read("spotify.queue");
      const queue = raw ? JSON.parse(raw) : null;
      if (!queue || !Array.isArray(queue.next)) return "";
      const at = Number(queue.at) || 0;
      if (at && Date.now() - at > 30 * 60 * 1000) return "";
      if (queue.current && queue.current !== current) return "";
      const next = String(queue.next[0] || "");
      return next && next !== current ? next : "";
    } catch (e) {
      return "";
    }
  };

  // 预取下一首：队列（spotify.queue）由 spotify.js 处理 connect-state 时写入，
  // 这里只读它、拿下一首的 id。查询是 fire-and-forget，绝不等待 —— 客户端要的是
  // 尽快拿到列表，多等一秒列表就可能不被采用。
  if (isScroll && trackId) {
    const prefetch = typeof globalThis !== "undefined" ? globalThis.__spotifyPrefetch : null;
    if (typeof prefetch === "function") {
      safePatch(() => {
        const next = nextQueueTrack(trackId);
        return next ? prefetch(next) : false;
      });
    }
  }

  // 补卡不等歌词：Now Playing 打开时客户端先渲染列表，之后才合并 scrollsita 的
  // 响应；晚到的响应只更新模型、不重绘列表，卡片要收起再展开才出现。
  // 所以立刻补卡，内容由随后的 color-lyrics 响应填充。
  // 传入惰性判定函数，只在响应本身确实缺歌词 section 时才读本地存储。
  if (isScroll && wantCard) {
    const card = typeof globalThis !== "undefined" ? globalThis.__spotifyLyricsCard : null;
    const allowCard = () => !!trackId && (typeof card === "function" ? card(trackId) : true);
    finish(withNames(safePatch(() => patchScroll(body, trackId, wantAds, allowCard))));
    return;
  }

  let out = null;
  if (isHome) {
    out = wantAds ? safePatch(() => stripHomeAds(body)) : null;
  } else if (isBrowse) {
    out = wantAds ? safePatch(() => hideBrowseAds(body)) : null;
  } else {
    // 滚动页一次遍历完成：先删广告 section，再按过滤后的列表补歌词 section，
    // 避免补在会被丢弃的 section 之后。
    out = safePatch(() => patchScroll(body, trackId, wantAds, wantCard));
  }

  finish(withNames(out));

})();

    } catch (e) {
      // 脚本抛错时按原样放行，和兼容模式下不调用 $done 的表现一致，但不拖到超时。
      finish(undefined);
    }
  });
}

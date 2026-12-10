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

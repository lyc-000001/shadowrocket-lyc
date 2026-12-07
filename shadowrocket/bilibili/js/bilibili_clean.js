//=======================================================================================
// BiliBili Enhance — JSON 响应（首页 / 搜索 / 详情 / 我的）
// 自动生成，请勿直接编辑。源文件在 src/，构建：node scripts/build.js
//=======================================================================================


// Shadowrocket 运行时兼容层。
//
// 只拼接到 shadowrocket/ 下的成品；Loon / Egern 自带这些 API，不会加载本文件。
// 全部按需安装：已有原生实现时整段跳过，不覆盖更快的原生版本。

if ("undefined" == typeof TextEncoder) {
  globalThis.TextEncoder = function () {};
  TextEncoder.prototype.encode = function (s) {
    s = String(s);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const d = s.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) {
          c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
          i++;
        }
      }
      if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  };
}

if ("undefined" == typeof TextDecoder) {
  globalThis.TextDecoder = function (label, options) {
    this.fatal = !!(options && options.fatal);
  };
  TextDecoder.prototype.decode = function (input) {
    const b = input instanceof Uint8Array ? input : new Uint8Array(input || []);
    const codes = [];
    let out = "";
    const flush = () => {
      if (codes.length) {
        out += String.fromCharCode.apply(null, codes);
        codes.length = 0;
      }
    };
    for (let i = 0; i < b.length; ) {
      const start = i;
      const first = b[i++];
      let cp = 0;
      let need = 0;
      if (first < 0x80) cp = first;
      else if (first >= 0xc2 && first <= 0xdf) {
        cp = first & 0x1f;
        need = 1;
      } else if (first >= 0xe0 && first <= 0xef) {
        cp = first & 0x0f;
        need = 2;
      } else if (first >= 0xf0 && first <= 0xf4) {
        cp = first & 7;
        need = 3;
      } else need = -1;
      let ok = need >= 0 && i + need <= b.length;
      for (let k = 0; ok && k < need; k++) {
        if ((b[i + k] & 0xc0) !== 0x80) ok = false;
        else cp = (cp << 6) | (b[i + k] & 63);
      }
      if (ok && need === 2 && (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff))) ok = false;
      if (ok && need === 3 && (cp < 0x10000 || cp > 0x10ffff)) ok = false;
      if (!ok) {
        if (this.fatal) throw new TypeError("invalid utf-8");
        codes.push(0xfffd);
        if (codes.length >= 4096) flush();
        i = start + 1;
        continue;
      }
      i += need;
      if (cp > 0xffff) {
        cp -= 0x10000;
        codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
      } else {
        codes.push(cp);
      }
      if (codes.length >= 4096) flush();
    }
    flush();
    return out;
  };
}

if ("undefined" == typeof Object.hasOwn) {
  Object.hasOwn = function (object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  };
}

// Uint8Array.fromBase64 / toBase64 是较新的 API，部分 Shadowrocket 的 JSC 没有。
// 这里补标准 base64（带填充），并保留命名函数供冒烟测试直接调用。
let shadowrocketB64Dec = null;

function shadowrocketBase64From(text) {
  if (!shadowrocketB64Dec) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    shadowrocketB64Dec = new Int16Array(128).fill(-1);
    for (let i = 0; i < chars.length; i++) shadowrocketB64Dec[chars.charCodeAt(i)] = i;
    shadowrocketB64Dec[45] = 62;
    shadowrocketB64Dec[95] = 63;
  }
  const s = String(text);
  const out = new Uint8Array(((s.length + 3) >>> 2) * 3);
  let p = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 128) continue;
    const v = shadowrocketB64Dec[code];
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[p++] = (acc >>> bits) & 0xff;
    }
  }
  return p === out.length ? out : out.subarray(0, p);
}

function shadowrocketBase64To(bytes) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += chars.charAt(b0 >> 2);
    out += chars.charAt(((b0 & 3) << 4) | (b1 >> 4));
    out += i + 1 < bytes.length ? chars.charAt(((b1 & 15) << 2) | (b2 >> 6)) : "=";
    out += i + 2 < bytes.length ? chars.charAt(b2 & 63) : "=";
  }
  return out;
}

if ("undefined" == typeof Uint8Array.fromBase64) {
  Uint8Array.fromBase64 = shadowrocketBase64From;
}
if ("undefined" == typeof Uint8Array.prototype.toBase64) {
  Uint8Array.prototype.toBase64 = function () {
    return shadowrocketBase64To(this);
  };
}

// BiliBili Enhance — Loon / Egern.
//
// 只做四件事：去广告、去会员推广、去遥测（遥测在模块规则里 REJECT）、自动最高画质
// （画质在 bilibili_quality.js 里改请求）。
//
// 广告和会员推广都在 JSON 里，按结构删，不做全量重编码：
//
//   /x/v2/splash/*            开屏：清空 list / event_list / brand_list
//   /x/v2/feed/index*         首页：只过滤 data.items 里 card_type=cm_* / card_goto=ad_* / goto=ad 的卡片
//   /x/v2/search/square       搜索：只过滤 data 数组里的广告项
//   /x/web-interface/wbi/...  网页推荐流：只过滤 data.item 里 goto=ad 的条目
//   /x/web-interface/wbi/search/type    网页搜索：过滤 data.result 里的广告项
//   /x/web-interface/archive/related    网页相关推荐：过滤 data 数组里的广告项
//   /x/web-interface/view              网页详情：删 cm_config，过滤 relates 广告
//   /x/polymer/web-dynamic/v1/feed/all 网页动态：删 DYNAMIC_TYPE_AD
//   /x/vip/ads/materials      大会员广告素材：清空
//   /pgc/view/v2/app/season   番剧页：删 data.payment（会员付费块）
//   /pgc/view/web/season      网页番剧页：删 result.payment
//   /pgc/page/bangumi         番剧页模块：删 module_style/type 为 ad 的模块
//   /xlive/app-interface/v2/index/feed  直播首页：只删 small_card_v1 里的广告卡
//   /xlive/app-interface/v2/room/recList 直播推荐：同上
//   /xlive/web-interface/v1/index/getList 网页直播首页：只删 banner 广告卡
//   /xlive/app-room/v1/index/getInfoByRoom 房间页：只删 banner / 购物位，不碰房间信息
//   /xlive/web-room/v1/index/getInfoByRoom 网页房间页：同上
//   /pgc/activity/.../receive 番剧弹窗广告：返回关闭
//   /x/resource/show/tab*     底部 tab：删「发布」+「会员购」，顶部删「游戏中心」
//   /x/v2/account/mine        我的页：删「我的服务」、大会员推广块与 VIP 分区
//
// 只处理上面这些接口，形状对不上就原样放行，最差是不生效，不会把播放改坏。

(() => {
  "use strict";

  const res = (typeof $response !== "undefined" && $response) || {};
  const req = (typeof $request !== "undefined" && $request) || {};
  const url = res.url || req.url || "";

  // Loon 传位置数组或对象，Egern 传 JSON 字符串，三种都兼容。
  let opt = {};
  try {
    const raw = typeof $argument !== "undefined" ? $argument : undefined;
    if (Array.isArray(raw)) opt = { block_ads: raw[0], hide_vip: raw[1], clean_ui: raw[2], web: raw[3] };
    else if (typeof raw === "string") opt = JSON.parse(raw || "{}") || {};
    else if (raw && "object" == typeof raw) opt = raw;
  } catch (e) {
    opt = {};
  }
  const flag = (v, d) =>
    v === undefined || v === null ? d : !(v === false || v === "false" || v === 0 || v === "0");

  const blockAds = flag(opt.block_ads, true);
  const hideVip = flag(opt.hide_vip, true);
  const cleanUi = flag(opt.clean_ui, true);
  const web = flag(opt.web, true);

  if (!blockAds && !hideVip && !cleanUi) {
    $done({});
    return;
  }

  const path = url.split("?")[0];

  // 番剧弹窗广告：不需要解析原响应，直接给一个「关闭」的合法响应。
  if (path.indexOf("/pgc/activity/deliver/material/receive") >= 0) {
    if (!blockAds) {
      $done({});
      return;
    }
    const out = JSON.stringify({
      code: 0,
      data: { closeType: "close_win", container: [], showTime: "" },
      message: "success",
    });
    $done({ body: out });
    return;
  }

  const isWebEndpoint =
    path.indexOf("/x/web-interface/") >= 0 ||
    path.indexOf("/x/v2/reply/wbi/") >= 0 ||
    path.indexOf("/x/polymer/web-dynamic/v1/feed/all") >= 0 ||
    path.indexOf("/pgc/view/web/season") >= 0 ||
    path.indexOf("/xlive/web-interface/") >= 0 ||
    path.indexOf("/xlive/web-room/") >= 0;
  if (isWebEndpoint && !web) {
    $done({});
    return;
  }

  // 只处理下面这些接口；模块正则之外万一命中，或者对应开关已关闭，在 JSON.parse 之前直接放行。
  const isSplash = path.indexOf("/x/v2/splash/") >= 0;
  const isFeed = path.indexOf("/x/v2/feed/index") >= 0;
  const isSearchSquare = path.indexOf("/x/v2/search/square") >= 0;
  const isWebRcmd = path.indexOf("/x/web-interface/wbi/index/top/feed/rcmd") >= 0;
  const isWebSearch =
    path.indexOf("/x/web-interface/wbi/search/type") >= 0 ||
    path.indexOf("/x/web-interface/wbi/search/square") >= 0;
  const isWebRelated = path.indexOf("/x/web-interface/archive/related") >= 0;
  const isWebViewDetail = path.indexOf("/x/web-interface/wbi/view/detail") >= 0;
  const isWebView = !isWebViewDetail && path.indexOf("/x/web-interface/view") >= 0;
  const isWebDynamic = path.indexOf("/x/polymer/web-dynamic/v1/feed/all") >= 0;
  const isReply = path.indexOf("/x/v2/reply/") >= 0;
  const isVipMaterials = path.indexOf("/x/vip/ads/materials") >= 0;
  const isPgcSeason = path.indexOf("/pgc/view/v2/app/season") >= 0 || path.indexOf("/pgc/view/web/season") >= 0;
  const isPgcPage = path.indexOf("/pgc/page/") >= 0;
  const isShowTab = path.indexOf("/x/resource/show/tab") >= 0;
  const isMine = path.indexOf("/x/v2/account/mine") >= 0;
  const isLive = path.indexOf("/xlive/") >= 0;

  const handled =
    ((isSplash || isFeed || isSearchSquare || isWebRcmd || isWebSearch || isWebRelated || isWebView || isWebViewDetail || isWebDynamic || isReply || isPgcPage || isLive) && blockAds) ||
    (isVipMaterials && (blockAds || hideVip)) ||
    (isPgcSeason && hideVip) ||
    (isShowTab && cleanUi) ||
    (isMine && (hideVip || cleanUi));
  if (!handled) {
    $done({});
    return;
  }

  const body = res.body;
  if (typeof body !== "string" || !body) {
    $done({});
    return;
  }

  // 快速字符串预检：大 JSON 响应如果没有任何目标广告标记，直接跳过 JSON.parse。
  if (isWebDynamic && body.indexOf("DYNAMIC_TYPE_AD") < 0) {
    $done({});
    return;
  }
  if ((isWebRcmd || isWebSearch || isWebRelated || isSearchSquare) && !/cm_|ad_|"ad"|"is_ad"\s*:\s*true|small_cover_v10|ad_info/.test(body)) {
    $done({});
    return;
  }
  if ((isWebView || isWebViewDetail) && !/cm_config|cm_ipad|cm_under_player|cm_|ad_|"ad"|"is_ad"\s*:\s*true|small_cover_v10|ad_info/.test(body)) {
    $done({});
    return;
  }
  if (isPgcSeason && body.indexOf('"payment"') < 0) {
    $done({});
    return;
  }
  if (isFeed && !/cm_|ad_|"ad"|"is_ad"|creative_id|small_cover_v10|banner_item|story_cart_icon|commercial_button|cm_info|vertical_/.test(body)) {
    $done({});
    return;
  }
  if (isReply && !/"cm"|"cm_info"|"is_ad"|b23\.tv\/(?:cm|mall)|(?:cm|gaoneng|huahuo|mall|ad)\.bilibili\.com/i.test(body)) {
    $done({});
    return;
  }

  // B 站动态流等接口可能含超过 2^53-1 的 64 位整数 ID，JSON.parse 会丢低位精度；
  // 先用占位对象保护字符串外的 16+ 位数字，JSON.stringify 后原样还原。
  const BIGINT_MARK = "__bili_bigint_";
  let hasBigInt = false;
  const safeBody = /\d{16}/.test(body)
    ? body.replace(/"(?:\\.|[^"\\])*"|(-?\d{16,})/g, (m, num) => {
        if (!num) return m;
        hasBigInt = true;
        return '"' + BIGINT_MARK + num + '"';
      })
    : body;

  let data;
  try {
    data = JSON.parse(safeBody);
  } catch (e) {
    $done({});
    return;
  }
  if (!data || typeof data !== "object") {
    $done({});
    return;
  }

  let changed = false;

  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  const str = (v) => (typeof v === "string" ? v.toLowerCase() : "");

  // 信息流广告只认这几个标记，不做全树遍历，
  // 避免把直播 tab、配置块这类正常对象误删。
  const isFeedAd = (o) => {
    if (!isObj(o)) return false;
    const ct = "string" == typeof o.card_type ? o.card_type : "";
    const cg = "string" == typeof o.card_goto ? o.card_goto : "";
    // small_cover_v10 + game 是游戏推广卡，卡片本身没有 cm_ / ad_ 标记。
    return (
      ct.indexOf("cm_") === 0 ||
      cg.indexOf("ad_") === 0 ||
      (ct === "small_cover_v10" && cg === "game") ||
      (isObj(o.ad_info) && Boolean(o.ad_info.creative_id)) ||
      o.goto === "ad" ||
      o.is_ad === true
    );
  };

  // 竖屏短视频流里的广告卡。
  const STORY_AD_GOTOS = ["vertical_ad_av", "vertical_ad_picture", "vertical_ad_live", "vertical_pgc"];

  const keepNotAd = (arr) => {
    if (!Array.isArray(arr)) return null;
    const kept = arr.filter((item) => !isFeedAd(item));
    return kept.length === arr.length ? null : kept;
  };

  // 直播卡片的广告标记：is_ad / show_ad_icon / ad_transparent_content。
  const truthyFlag = (v) => v === true || v === 1 || v === "1";
  const isLiveCardAd = (o) => {
    if (!isObj(o)) return false;
    const mark = o.ad_transparent_content;
    const transparent =
      "string" == typeof mark ? mark.trim().length > 0 : isObj(mark) ? Object.keys(mark).length > 0 : Boolean(mark);
    return truthyFlag(o.is_ad) || truthyFlag(o.show_ad_icon) || transparent;
  };

  const clearArray = (obj, key) => {
    if (isObj(obj) && Array.isArray(obj[key]) && obj[key].length) {
      obj[key] = [];
      changed = true;
    }
  };

  // 开屏：清空广告列表并拉长轮询间隔、把 max_time 归零，减少客户端重启后立刻重拉开屏。
  if (isSplash && blockAds) {
    const d = data.data;
    if (isObj(d)) {
      ["list", "event_list", "brand_list", "show"].forEach((k) => clearArray(d, k));
      if ("max_time" in d && d.max_time !== 0) {
        d.max_time = 0;
        changed = true;
      }
      ["min_interval", "pull_interval"].forEach((k) => {
        if (typeof d[k] === "number" && d[k] < 86400) {
          d[k] = 86400;
          changed = true;
        }
      });
    } else if (Array.isArray(d) && d.length) {
      data.data = [];
      changed = true;
    }
  }

  // 大会员广告素材。
  if (isVipMaterials && (blockAds || hideVip)) {
    const d = data.data;
    if (isObj(d)) {
      ["materials", "list", "items"].forEach((k) => clearArray(d, k));
    } else if (Array.isArray(d) && d.length) {
      data.data = [];
      changed = true;
    }
  }

  // 番剧页的会员付费块：App 在 data，网页版在 result。
  if (isPgcSeason && hideVip) {
    [data.data, data.result].forEach((d) => {
      if (!isObj(d) || !d.payment) return;
      delete d.payment;
      changed = true;
    });
  }

  // 直播：只处理这三个接口。通用 walk 会顺着对象树把
  // room_info / playurl_info 里带广告字段的正常对象也删掉，导致直播打不开。
  if (isLive && blockAds) {
    const d = isObj(data.data) ? data.data : {};
    if (path.indexOf("/xlive/app-interface/v2/index/feed") >= 0 && Array.isArray(d.card_list)) {
      const kept = d.card_list.filter((card) => !isLiveCardAd(card?.card_data?.small_card_v1));
      if (kept.length !== d.card_list.length) {
        d.card_list = kept;
        changed = true;
      }
    } else if (path.indexOf("/xlive/app-interface/v2/room/recList") >= 0 && Array.isArray(d.list)) {
      const kept = d.list.filter((card) => !isLiveCardAd(card));
      if (kept.length !== d.list.length) {
        d.list = kept;
        changed = true;
      }
    } else if (web && path.indexOf("/xlive/web-interface/v1/index/getList") >= 0 && Array.isArray(d.banner)) {
      // 网页版直播首页：banner 里带 is_ad / show_ad_icon 的卡片才删。
      const kept = d.banner.filter((card) => !isLiveCardAd(card));
      if (kept.length !== d.banner.length) {
        d.banner = kept;
        changed = true;
      }
    } else if (path.indexOf("getInfoByRoom") >= 0 && (web || path.indexOf("web-room") < 0)) {
      // App / 网页房间页只删 banner 和购物位，其余一律不碰。
      if ("activity_banner_info" in d) {
        delete d.activity_banner_info;
        changed = true;
      }
      if (isObj(d.shopping_info) && 0 !== d.shopping_info.is_show) {
        d.shopping_info = { is_show: 0 };
        changed = true;
      }
      const outer = d.new_tab_info?.outer_list;
      if (Array.isArray(outer)) {
        const kept = outer.filter((item) => 33 !== item?.biz_id);
        if (kept.length !== outer.length) {
          d.new_tab_info.outer_list = kept;
          changed = true;
        }
      }
    }
  }

  // 首页 / 推荐：只过滤 data.items；大图 banner 只删其中的广告项；
  // 竖屏短视频流额外剥掉卡片上的商业推广按钮（如「助TA必火」）。
  if (blockAds && isFeed) {
    const items = data.data?.items;
    if (Array.isArray(items)) {
      const story = path.indexOf("/story") >= 0;
      for (const item of items) {
        if (!isObj(item)) continue;
        if (Array.isArray(item.banner_item)) {
          const kept = item.banner_item.filter((b) => !(isObj(b) && (b.type === "ad" || b.type === "ad_inline")));
          if (kept.length !== item.banner_item.length) {
            item.banner_item = kept;
            changed = true;
          }
        }
        if (story) {
          for (const key of ["story_cart_icon", "commercial_button", "ad_info", "cm_info"]) {
            if (key in item) {
              delete item[key];
              changed = true;
            }
          }
        }
      }
      const kept = items.filter((item) => {
        if (!isObj(item)) return true;
        if (story) return STORY_AD_GOTOS.indexOf(item.card_goto) < 0 && !isFeedAd(item);
        return !isFeedAd(item);
      });
      if (kept.length !== items.length) {
        data.data.items = kept;
        changed = true;
      }
    }
  }

  // 网页版推荐流：只过滤 data.item 里 goto=ad 的条目。
  if (web && blockAds && isWebRcmd) {
    const kept = keepNotAd(data.data?.item);
    if (kept) {
      data.data.item = kept;
      changed = true;
    }
  }

  // 网页版搜索：/wbi/search/type 的 data.result 是视频数组；部分聚合接口
  // 会再包一层 { result_type, data: [...] }，两种都按同样的广告标记过滤。
  if (web && blockAds && isWebSearch) {
    const d = data.data;
    if (Array.isArray(d)) {
      const kept = keepNotAd(d);
      if (kept) {
        data.data = kept;
        changed = true;
      }
    } else if (isObj(d)) {
      const result = d.result;
      if (Array.isArray(result)) {
        let touched = false;
        for (const group of result) {
          if (!isObj(group) || !Array.isArray(group.data)) continue;
          const inner = keepNotAd(group.data);
          if (inner) {
            group.data = inner;
            touched = true;
          }
        }
        const kept = keepNotAd(result);
        if (kept) {
          d.result = kept;
          touched = true;
        }
        if (touched) changed = true;
      }
    }
  }

  // 网页版相关推荐：data 本身就是数组，只过滤广告项。
  if (web && blockAds && isWebRelated) {
    const kept = keepNotAd(data.data);
    if (kept) {
      data.data = kept;
      changed = true;
    }
  }

  // 网页版视频详情（/x/web-interface/view 与 /x/web-interface/wbi/view/detail）：
  // cm_config 是播放器广告配置；relates / Related 里的广告卡只在存在时过滤，不碰播放地址和分 P。
  if (web && blockAds && (isWebView || isWebViewDetail) && isObj(data.data)) {
    const d = data.data;
    const viewTargets = isObj(d.View) ? [d, d.View] : [d];
    for (const target of viewTargets) {
      ["cm_config", "cm_ipad", "cm_under_player"].forEach((key) => {
        if (key in target) {
          delete target[key];
          changed = true;
        }
      });
      const kept = keepNotAd(target.relates);
      if (kept) {
        target.relates = kept;
        changed = true;
      }
    }
    const keptRelated = keepNotAd(d.Related);
    if (keptRelated) {
      d.Related = keptRelated;
      changed = true;
    }
  }

  // 网页版动态流：广告条目是 DYNAMIC_TYPE_AD，部分版本放在 module_dynamic 里。
  if (web && blockAds && isWebDynamic && isObj(data.data) && Array.isArray(data.data.items)) {
    const items = data.data.items;
    const kept = items.filter((item) => {
      if (!isObj(item)) return true;
      if (item.type === "DYNAMIC_TYPE_AD") return false;
      const dynamic = item.modules?.module_dynamic;
      return dynamic?.additional?.type !== "DYNAMIC_TYPE_AD" && dynamic?.major?.type !== "DYNAMIC_TYPE_AD";
    });
    if (kept.length !== items.length) {
      data.data.items = kept;
      changed = true;
    }
  }

  // 网页版 / REST 评论区（/x/v2/reply/wbi/main 等）：删评论广告对象、带货置顶与商品/招募广告评论。
  if (blockAds && isReply && isObj(data.data)) {
    const d = data.data;
    const REPLY_AD_RE = /(?:b23\.tv\/(?:cm|mall)|cm\.bilibili\.com\/ad-showcase-h5|(?:gaoneng|huahuo|mall|ad)\.bilibili\.com)/i;
    const isReplyAd = (r) => {
      if (!isObj(r)) return false;
      if (truthyFlag(r.is_ad) || isObj(r.cm)) return true;
      const c = isObj(r.content) ? r.content : null;
      if (!c) return false;
      if (typeof c.message === "string" && REPLY_AD_RE.test(c.message)) return true;
      if (isObj(c.jump_url)) {
        for (const k of Object.keys(c.jump_url)) {
          if (REPLY_AD_RE.test(k)) return true;
          const v = c.jump_url[k];
          if (isObj(v) && (REPLY_AD_RE.test(String(v.pc_url || "")) || REPLY_AD_RE.test(String(v.url || "")))) {
            return true;
          }
        }
      }
      return false;
    };
    ["cm", "cm_info"].forEach((k) => {
      if (k in d) {
        delete d[k];
        changed = true;
      }
    });
    if (isObj(d.notice) && (REPLY_AD_RE.test(String(d.notice.link || "")) || REPLY_AD_RE.test(String(d.notice.content || "")))) {
      delete d.notice;
      changed = true;
    }
    if (isObj(d.upper) && isReplyAd(d.upper.top)) {
      delete d.upper.top;
      changed = true;
    }
    ["top_replies", "replies"].forEach((key) => {
      const list = d[key];
      if (!Array.isArray(list)) return;
      const kept = list.filter((r) => !isReplyAd(r));
      if (kept.length !== list.length) {
        d[key] = kept;
        changed = true;
      }
    });
  }

  // 搜索广场：data 本身就是数组，只过滤广告项。
  if (blockAds && isSearchSquare) {
    const kept = keepNotAd(data.data);
    if (kept) {
      data.data = kept;
      changed = true;
    }
  }

  // 番剧页的广告模块（module_style / module_type / type 为 ad）。
  // App 在 data.modules，网页版在 result.modules。
  if (blockAds && isPgcPage) {
    (web ? [data.data, data.result] : [data.data]).forEach((d) => {
      if (!isObj(d) || !Array.isArray(d.modules)) return;
      const modules = d.modules;
      const kept = modules.filter((m) => {
        if (!isObj(m)) return true;
        const style = str(m.module_style);
        const type = str(m.module_type) || str(m.type);
        const ad = style === "ad" || style.indexOf("ad_") === 0 || type === "ad" || type.indexOf("ad_") === 0;
        if (ad) changed = true;
        return !ad;
      });
      if (kept.length !== modules.length) d.modules = kept;
    });
  }

  // 底部 tab：去掉中间的「发布」按钮和「会员购」入口；顶部去掉「游戏中心」。
  // 删完要按新顺序重排 pos，否则客户端会按旧位置留空位。
  if (cleanUi && isShowTab) {
    const d = data.data;
    if (isObj(d)) {
      const dropTab = (t) => {
        if (!isObj(t)) return false;
        const name = typeof t.name === "string" ? t.name.trim() : "";
        const id = typeof t.tab_id === "string" ? t.tab_id : "";
        const idLow = id.toLowerCase();
        const uri = typeof t.uri === "string" ? t.uri : "";
        return (
          name === "发布" ||
          name === "發布" ||
          name === "会员购" ||
          name === "會員購" ||
          name === "游戏中心" ||
          name === "遊戲中心" ||
          id.indexOf("会员购") >= 0 ||
          id.indexOf("會員購") >= 0 ||
          idLow.indexOf("mall") >= 0 ||
          idLow.indexOf("publish") >= 0 ||
          uri.indexOf("mall.bilibili.com") >= 0 ||
          uri.indexOf("game.bilibili.com") >= 0 ||
          uri.indexOf("bilibili://upper/clip") >= 0
        );
      };
      ["top", "tab", "bottom"].forEach((key) => {
        const list = d[key];
        if (!Array.isArray(list)) return;
        const kept = list.filter((t) => !dropTab(t));
        if (kept.length === list.length) return;
        kept.forEach((t, i) => {
          if (isObj(t) && "pos" in t) t.pos = i + 1;
        });
        d[key] = kept;
        changed = true;
      });
    }
  }

  // 我的页（含 iPad 版 /x/v2/account/mine/ipad）：大会员推广块和「我的服务」分区。
  if (isMine) {
    const d = data.data;
    if (isObj(d)) {
      if (hideVip) {
        ["vip_section", "vip_section_v2", "vip_section_right"].forEach((k) => {
          if (k in d) {
            delete d[k];
            changed = true;
          }
        });
      }
      ["sections_v2", "sections", "pad_sections", "ipad_more_sections", "ipad_recommend_sections"].forEach((key) => {
        const list = d[key];
        if (!Array.isArray(list)) return;
        const kept = list.filter((s) => {
          if (!isObj(s)) return true;
          const title = typeof s.title === "string" ? s.title : "";
          if (hideVip && /大会员|大會員|会员购|會員購/.test(title)) return false;
          if (cleanUi && /我的服务|我的服務|更多服务|更多服務|推荐服务|推薦服務/.test(title)) return false;
          return true;
        });
        if (kept.length !== list.length) {
          d[key] = kept;
          changed = true;
        }
      });
    }
  }

  if (!changed) {
    $done({});
    return;
  }

  let out = JSON.stringify(data);
  if (hasBigInt) {
    out = out.replace(new RegExp('"' + BIGINT_MARK + '(-?\\d+)"', "g"), "$1");
  }
  $done({ body: out });
})();

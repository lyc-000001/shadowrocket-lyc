//=======================================================================================
// Shopping Clean — 京东 / 淘宝 / 闲鱼 / 菜鸟 / 丰巢 / 拼多多 / 美团 / 饿了么清理
// 自动生成，请勿直接编辑。源文件在 src/，构建：node scripts/build.js
//=======================================================================================


const ENV_BODY_BINARY = false;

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

//=======================================================================================
// Shopping Clean — 京东、淘宝、闲鱼、菜鸟裹裹、丰巢、拼多多、美团、饿了么去广告与界面净化
//
// 同时支持请求阶段（精准阻断闲鱼/菜鸟 AMDC 调度以防绕过 MITM，不误伤淘宝主站）与响应阶段 JSON/JSONP 清理：
//   1) 京东 (api.m.jd.com)：
//      - functionId=start 开屏清空 images & showTimesDaily
//      - welcomeHome 过滤 floorList 广告/营销楼层、清空 webViewFloorList 下拉二楼与 promotionTabs
//      - personinfoBusiness 过滤大促/推荐/金融楼层，并深入 basefloorinfo 清弹窗/浮层、userinfo 清 Plus 卡
//      - deliverLayer / orderTrackBusiness 删物流页寄件横幅 bannerInfo 与 jdDeliveryBanner
//      - getTabHomeInfo / myOrderInfo / readCustomSurfaceList 删浮窗/广告卡/冗余底栏
//      - 搜索/猜你喜欢商品流过滤 adIcon / exposalUrl 竞价商品
//   2) 淘宝 / 天猫 (guide-acs / trade-acs / acs.m.taobao.com, poplayer.template.alibaba.com)：
//      - mtop.taobao.wireless.home.splash.awesome.get 深入 bizData["taobao-splash"].data[] 覆写开屏有效期
//      - mtop.taobao.cloudvideo.video.query 清空视频开屏缓存与时长
//      - poplayer.template.alibaba.com 清空弹窗素材并置 enable=false
//      - 首页 containers / itemsArray 过滤 P4P 直通车广告（兼容 JSON 与 MTOP JSONP）
//   2.1) 闲鱼 (acs.m.goofish.com / g-acs.m.goofish.com)：
//      - 请求阶段拦截闲鱼 UA 的 amdc.m.(taobao|goofish).com/amdc/mobileDispatch，迫使走 HTTPS MITM
//      - 首页信息流 (idlehome.home.nextfresh / newitem.page / community) 过滤 mamaAD / homeMultiBanner 广告卡与顶部横幅
//      - 搜索结果与激活页 (idlemtopsearch.search / discover / activate) 过滤竞价广告与推广热词（保留搜索历史与联想）
//      - 同城、关注与详情推荐 (idle.local.home / item.recommend) 剥离 mamaAD / ads 广告卡（保留真实闲置推荐）
//      - 我的页 (mtop.idle.user.page.my.adapter / item.buy.feeds) 移除弹窗 ability、营销横幅与底部猜你喜欢冗余流
//   3) 菜鸟裹裹 (cn-acs.m.cainiao.com / acs.m.cainiao.com / netflow-mtop.cainiao.com)：
//      - 请求阶段拦截 Cainiao4iPhone 的 amdc.m.taobao.com/amdc/mobileDispatch，迫使走标准域名 MITM
//      - guoguo.nbnetflow.ads.mshow 按真实广告位数字 ID 删除横幅/商品推广
//      - guoguo.nbnetflow.ads.show 过滤 materialContentMapper 广告与裹酱/回收营销卡
//      - nbpresentation.protocol.homepage.get 清理 dataList 里的 banner_area / promotion 与 icons_scroll 营销图标
//      - nbpresentation.pickup.empty.page.get 清理取件空页营销卡片
//      - nbfriend.message.conversation.list 仅保留物流通知 (logistic_message)
//   4) 丰巢 (consumer / app / wx / api / m.fcbox.com)：清理开屏、取件页弹窗、横幅与广告列表
//   5) 拼多多 (api.pinduoduo.com / api.yangkeduo.com)：
//      - /api/alexa/homepage/hub 精简多多视频/大促会场/直播底栏、清 icon_set & search_bar_hot_query
//      - /api/philo/personal/hub 清省钱月卡入口与冗余图标
//      - /api/oak/integration/render 删 ui.bottom_section / float_info / bottom_section_list（不误杀页面）
//      - 商品流过滤 p_search.is_ad / ad 竞价商品
//   6) 美团 / 美团外卖 & 饿了么：
//      - 过滤 poilist / module_list (含 string_data 内嵌 JSON) CPC/CPM 竞价店、微信小程序推广与饿了么悬浮模板
//
// 保护字符串外的 16+ 位整数（订单号/SKU ID/traceId），防止 JSON.parse 丢精度。
//=======================================================================================

(() => {
  "use strict";

  const res = (typeof $response !== "undefined" && $response) || null;
  const req = (typeof $request !== "undefined" && $request) || {};
  const url = (res && res.url) || req.url || "";

  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

  let opt = {};
  try {
    const raw = typeof $argument !== "undefined" ? $argument : undefined;
    if (Array.isArray(raw)) opt = { block_ads: raw[0], clean_ui: raw[1] };
    else if (typeof raw === "string") opt = JSON.parse(raw || "{}") || {};
    else if (raw && "object" == typeof raw) opt = raw;
  } catch (e) {
    opt = {};
  }
  const flag = (v, d) =>
    v === undefined || v === null ? d : !(v === false || v === "false" || v === 0 || v === "0");

  const blockAds = flag(opt.block_ads, true);
  const cleanUi = flag(opt.clean_ui, true);
  if (!blockAds && !cleanUi) {
    $done({});
    return;
  }

  // 请求阶段：精准拦截闲鱼、菜鸟裹裹的 AMDC 调度（迫使其回退标准 HTTPS 域名走 MITM），放行淘宝主站避免误杀购物车/下单按钮
  if (!res) {
    if (/amdc\.m\.(?:taobao|goofish)\.com\/amdc\/mobileDispatch\b/i.test(url)) {
      const headers = req.headers || {};
      let ua = "";
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === "user-agent") {
          ua = String(headers[k] || "");
          break;
        }
      }
      if (/Cainiao4iPhone|AMapiPhone|%E9%97%B2%E9%B1%BC|闲鱼|Fish4iPhone|IdleFish/i.test(ua)) {
        $done({ response: { status: 404, headers: {}, body: "" } });
        return;
      }
    }
    $done({});
    return;
  }

  const status = Number(res.status || res.statusCode || 200);
  const body = res.body;
  if (status >= 300 || typeof body !== "string" || !body || body.length > 8388608) {
    $done({});
    return;
  }

  // 支持标准 JSON 与 MTOP JSONP (如 mtopjsonp1({...}))
  let jsonPrefix = "";
  let jsonSuffix = "";
  let rawJson = body;
  const first = body.charCodeAt(0);
  if (first !== 0x7b && first !== 0x5b) {
    const mtopMatch = /^(\s*[a-zA-Z0-9_$]+\s*\()(\{[\s\S]*\})(\)\s*;?\s*)$/.exec(body);
    if (!mtopMatch) {
      $done({});
      return;
    }
    jsonPrefix = mtopMatch[1];
    rawJson = mtopMatch[2];
    jsonSuffix = mtopMatch[3];
  }

  const BIGINT_MARK = "__shp_bigint_";
  let hasBigInt = false;
  // 线性非回溯正则 + 无 16 位整数时零开销跳过，避免 iOS JSC Yarr 在大 JSON 转义串上栈溢出或超时卡死
  const safeBody = /-?\d{16,}/.test(rawJson)
    ? rawJson.replace(/"[^"\\]*(?:\\.[^"\\]*)*"|(-?\d{16,})/g, (m, num) => {
        if (!num) return m;
        hasBigInt = true;
        return '"' + BIGINT_MARK + num + '"';
      })
    : rawJson;

  let root;
  try {
    root = JSON.parse(safeBody);
  } catch (e) {
    $done({});
    return;
  }
  if (!isObj(root)) {
    $done({});
    return;
  }

  let changed = false;

  const truthy = (v) => v === true || v === 1 || v === "1" || v === "true";
  const nonEmptyObj = (v) => isObj(v) && Object.keys(v).length > 0;
  const nonEmptyStr = (v) => typeof v === "string" && v.trim().length > 0;

  const clearSlot = (holder, key) => {
    if (!isObj(holder) || !Object.prototype.hasOwnProperty.call(holder, key)) return;
    const val = holder[key];
    if (Array.isArray(val)) {
      if (val.length) {
        holder[key] = [];
        changed = true;
      }
    } else if (isObj(val)) {
      if (Object.keys(val).length) {
        holder[key] = {};
        changed = true;
      }
    } else if (typeof val === "string" && val) {
      holder[key] = "";
      changed = true;
    }
  };

  const dropKeys = (holder, keys) => {
    if (!isObj(holder)) return;
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(holder, key) && holder[key] !== undefined && holder[key] !== null) {
        delete holder[key];
        changed = true;
      }
    }
  };

  const filterArray = (holder, key, isAdFn, allowEmpty = false) => {
    if (!isObj(holder) || !Array.isArray(holder[key])) return false;
    const list = holder[key];
    if (!list.length) return false;
    const kept = list.filter((item) => !isObj(item) || !isAdFn(item));
    if (kept.length !== list.length && (allowEmpty || kept.length > 0)) {
      holder[key] = kept;
      changed = true;
      return true;
    }
    return false;
  };

  const FUTURE_SEC = 2208960000;
  const FUTURE_MS = 2208960000000;
  const expireSplashItem = (ad) => {
    if (!isObj(ad)) return;
    for (const k of ["startTime", "start_time", "beginTime", "begin_time", "onlineTime", "online_time", "valid_from", "start"]) {
      if (typeof ad[k] === "number") {
        ad[k] = ad[k] > 1e11 ? FUTURE_MS : FUTURE_SEC;
        changed = true;
      } else if (typeof ad[k] === "string" && /^\d{10,13}$/.test(ad[k])) {
        ad[k] = ad[k].length > 10 ? String(FUTURE_MS) : String(FUTURE_SEC);
        changed = true;
      }
    }
    for (const k of ["endTime", "end_time", "expireTime", "expire_time", "offlineTime", "offline_time", "valid_to", "end"]) {
      if (typeof ad[k] === "number") {
        ad[k] = ad[k] > 1e11 ? FUTURE_MS + 86400000 : FUTURE_SEC + 86400;
        changed = true;
      } else if (typeof ad[k] === "string" && /^\d{10,13}$/.test(ad[k])) {
        ad[k] = ad[k].length > 10 ? String(FUTURE_MS + 86400000) : String(FUTURE_SEC + 86400);
        changed = true;
      }
    }
    for (const k of ["showTimes", "show_times", "duration", "display_time", "stay_time", "dwellTime", "time"]) {
      if (typeof ad[k] === "number" && ad[k] !== 0) {
        ad[k] = 0;
        changed = true;
      }
    }
  };

  // ---------- 通用电商/外卖商品与商家卡片广告判定 ----------
  const isShoppingAdItem = (item) => {
    if (!isObj(item)) return false;
    if (
      truthy(item.is_ad) ||
      truthy(item.isAd) ||
      truthy(item.ad_mark) ||
      truthy(item.adMark) ||
      truthy(item.is_p4p) ||
      truthy(item.isP4p) ||
      truthy(item.p4p) ||
      truthy(item.ad_flag) ||
      truthy(item.brand_ad) ||
      truthy(item.is_brand_ad)
    ) {
      return true;
    }
    if (
      nonEmptyStr(item.charge_info) ||
      nonEmptyObj(item.charge_info) ||
      nonEmptyObj(item.ad_info) ||
      nonEmptyObj(item.adInfo) ||
      nonEmptyObj(item.ad_data) ||
      nonEmptyObj(item.adData) ||
      nonEmptyObj(item.p4p_data) ||
      nonEmptyObj(item.p4pData) ||
      nonEmptyObj(item.ads_info) ||
      nonEmptyObj(item.ad_attr) ||
      nonEmptyObj(item.ad)
    ) {
      return true;
    }
    if (typeof item.ad_type === "number" && item.ad_type > 0) return true;
    if (typeof item.adType === "number" && item.adType > 0) return true;
    if ((item.ad_type || item.adType) && (item.ad_id || item.adId)) return true;

    if (
      nonEmptyStr(item.adIcon) ||
      nonEmptyStr(item.ad_click_url) ||
      nonEmptyStr(item.exposalUrl) ||
      (nonEmptyStr(item.clickUrl) && truthy(item.isJdAd))
    ) {
      return true;
    }

    if (isObj(item.p_search) && (truthy(item.p_search.is_ad) || truthy(item.p_search.is_sink_ad))) {
      return true;
    }
    if (isObj(item.ext) && (truthy(item.ext.is_p4p) || truthy(item.ext.is_ad) || item.ext.adType)) {
      return true;
    }
    if (isObj(item.args) && (truthy(item.args.is_ad) || truthy(item.args.is_p4p) || item.args.ad_id)) {
      return true;
    }
    if (isObj(item.bizData) && (truthy(item.bizData.isAd) || truthy(item.bizData.is_p4p))) {
      return true;
    }

    const ct = String(
      item.card_type || item.cardType || item.biz_type || item.bizType || item.module_type || item.template_name || ""
    );
    if (/^(?:ad|advert|ad[_-]|p4p|commercial|brand_ad|cpm_ad|cpc_ad|one_ad)/i.test(ct)) return true;

    for (const subKey of ["poi", "data", "item", "content"]) {
      const inner = item[subKey];
      if (!isObj(inner)) continue;
      if (
        truthy(inner.is_ad) ||
        truthy(inner.isAd) ||
        truthy(inner.ad_mark) ||
        truthy(inner.is_p4p) ||
        truthy(inner.p4p) ||
        nonEmptyStr(inner.charge_info) ||
        nonEmptyObj(inner.ad_info) ||
        nonEmptyObj(inner.ad_data) ||
        nonEmptyObj(inner.p4p_data) ||
        nonEmptyObj(inner.ad) ||
        (typeof inner.ad_type === "number" && inner.ad_type > 0)
      ) {
        return true;
      }
    }
    return false;
  };

  // ---------- 京东真实楼层常量 ----------
  const JD_AD_FLOOR_RE =
    /^(?:ad|advert|float|xview|shimmer|popup|banner_ad|commercial|hot_ad|bottomXview|ruleFloat|topAtmosphere)/i;
  const JD_FINANCE_FLOOR_RE =
    /baitiao|jintiao|jdpay_loan|borrow|credit_loan|xiaojinku|finance_loan|plus_banner|game_center|白条|金条|借钱|小金库|互动游戏/i;
  const JD_PERSON_MID_EXCLUDE = new Set([
    "bigSaleFloor",
    "buyOften",
    "newAttentionCard",
    "newBigSaleFloor",
    "newStyleAttentionCard",
    "newsFloor",
    "noticeFloor",
    "recommendfloor",
  ]);
  const JD_HOME_AD_TYPES = new Set([
    "bottomXview",
    "float",
    "photoCeiling",
    "ruleFloat",
    "searchIcon",
    "topRotate",
    "tabBarAtmosphere",
  ]);
  const JD_CUSTOM_SURFACE_KEEP = new Set(["index", "messagenew", "cart", "home"]);

  const isJdAdWare = (item) => {
    if (!isObj(item)) return false;
    if (truthy(item.isJdAd) || truthy(item.is_ad) || truthy(item.isAd) || truthy(item.ad_mark)) return true;
    if (nonEmptyStr(item.exposalUrl) || nonEmptyStr(item.adIcon) || nonEmptyStr(item.ad_click_url)) return true;
    return false;
  };

  const isJdFloorAd = (floor, allowFinanceClean = false) => {
    if (!isObj(floor)) return false;
    if (blockAds && JD_HOME_AD_TYPES.has(floor.type)) return true;
    if (blockAds && (truthy(floor.is_ad) || truthy(floor.isAd) || truthy(floor.isJdAd))) return true;
    const identity = [
      floor.mId,
      floor.bId,
      floor.refId,
      floor.type,
      floor.floorName,
      floor.showName,
      floor.labelName,
      floor.head && floor.head.name,
    ]
      .filter((x) => typeof x === "string")
      .join(" ");
    if (blockAds && JD_AD_FLOOR_RE.test(identity)) return true;
    if (cleanUi && allowFinanceClean && JD_FINANCE_FLOOR_RE.test(identity)) return true;
    return false;
  };

  const cleanJdPersonFloors = (floors, isPersonPage = false) => {
    if (!Array.isArray(floors) || !floors.length) return floors;
    const DROP_BANNER_MIDS = new Set(["banner", "jdDeliveryBanner", "bannerFloor", "bpDynamicFloor", "plusFloor"]);
    const out = [];
    for (const floor of floors) {
      if (!isObj(floor)) {
        out.push(floor);
        continue;
      }
      if (blockAds && DROP_BANNER_MIDS.has(floor.mId)) {
        changed = true;
        continue;
      }
      if (isJdFloorAd(floor, isPersonPage)) {
        changed = true;
        continue;
      }
      if (cleanUi && isPersonPage && JD_PERSON_MID_EXCLUDE.has(floor.mId)) {
        changed = true;
        continue;
      }
      if (blockAds && floor.mId === "basefloorinfo" && isObj(floor.data)) {
        dropKeys(floor.data, ["commonPopup", "commonPopup_dynamic", "floatLayer"]);
        clearSlot(floor.data, "commonTips");
        clearSlot(floor.data, "commonWindows");
      } else if (blockAds && floor.mId === "orderIdFloor" && isObj(floor.data?.commentRemindInfo)) {
        clearSlot(floor.data.commentRemindInfo, "infos");
      } else if (cleanUi && floor.mId === "userinfo" && isObj(floor.data)) {
        dropKeys(floor.data, ["newPlusBlackCard"]);
      }
      if (Array.isArray(floor.subFloors)) {
        filterArray(floor, "subFloors", (sub) => isJdFloorAd(sub, isPersonPage));
      }
      out.push(floor);
    }
    return out;
  };

  try {
    // =========================================================================
    // 1. 京东 (*.jd.com)
    // =========================================================================
    if (/\.jd\.com/i.test(url)) {
      const fnMatch = /[?&]functionId=([^&]+)/i.exec(url);
      const reqBodyStr = typeof req.body === "string" ? req.body : "";
      const bodyFnMatch = !fnMatch && reqBodyStr ? /(?:^|&)functionId=([^&]+)/i.exec(reqBodyStr) : null;
      const fn = fnMatch
        ? decodeURIComponent(fnMatch[1])
        : bodyFnMatch
          ? decodeURIComponent(bodyFnMatch[1])
          : "";

      // (a) 开屏与启动图：严禁仅凭裸 root.images 触发（商品详情/评价同样带 images 数组）
      const isJdSplash =
        /^(?:start|startup|getSplash|home_launchConfig|splash|getLoadingLinks)$/i.test(fn) ||
        (Array.isArray(root.images) && Object.prototype.hasOwnProperty.call(root, "showTimesDaily"));
      if (blockAds && isJdSplash) {
        if (Object.prototype.hasOwnProperty.call(root, "showTimesDaily") && Number(root.showTimesDaily) !== 0) {
          root.showTimesDaily = typeof root.showTimesDaily === "string" ? "0" : 0;
          changed = true;
        }
        for (const holder of [root, root.data]) {
          if (!isObj(holder)) continue;
          for (const k of ["images", "ads", "adList", "splashList", "show_list"]) {
            if (Array.isArray(holder[k])) {
              for (const item of holder[k]) expireSplashItem(item);
              clearSlot(holder, k);
            }
          }
        }
      }

      // (a2) serverConfig：软关闭京东内置 HTTPDNS 开关，避免强拦 dns.jd.com 导致商品/图片域名解析卡死
      if (blockAds) {
        for (const holder of [root, root.data]) {
          if (!isObj(holder)) continue;
          const monitors = [
            [holder.JDMessage?.socketmonitor, "isSocketEstablishedAhead"],
            [holder.JDMessage?.socketmonitor, "isSocketReport"],
            [holder.JDHttpToolKit?.httpdns, "httpdns"],
          ];
          for (const [obj, key] of monitors) {
            if (isObj(obj) && Object.prototype.hasOwnProperty.call(obj, key) && Number(obj[key]) !== 0) {
              obj[key] = typeof obj[key] === "string" ? "0" : 0;
              changed = true;
            }
          }
        }
      }

      // (b) 京东首页 (welcomeHome)：仅按黑名单清二楼 webViewFloorList、顶部推广 promotionTabs 与浮层广告，绝不白名单误杀商品流楼层
      if (/^welcomeHome$/i.test(fn) || Array.isArray(root.webViewFloorList) || root.promotionTabs !== undefined) {
        if (blockAds) {
          clearSlot(root, "webViewFloorList");
          dropKeys(root, ["promotionTabs"]);
        }
      }

      // (c) 底栏精简 (readCustomSurfaceList)
      if (cleanUi && /^readCustomSurfaceList$/i.test(fn) && isObj(root.result?.modeMap)) {
        for (const mode of ["dark", "normal"]) {
          const nav = root.result.modeMap[mode]?.navigationAll;
          if (Array.isArray(nav) && nav.length) {
            const kept = nav.filter((i) => !isObj(i) || JD_CUSTOM_SURFACE_KEEP.has(i.functionId));
            if (kept.length && kept.length !== nav.length) {
              root.result.modeMap[mode].navigationAll = kept;
              changed = true;
            }
          }
        }
      }

      // (d) 物流页 (deliverLayer / orderTrackBusiness)
      if (blockAds && (/^(?:deliverLayer|orderTrackBusiness)$/i.test(fn) || root.bannerInfo !== undefined)) {
        dropKeys(root, ["bannerInfo"]);
        if (Array.isArray(root.floors)) {
          const kept = root.floors.filter((i) => !isObj(i) || (i.mId !== "banner" && i.mId !== "jdDeliveryBanner"));
          if (kept.length !== root.floors.length) {
            root.floors = kept;
            changed = true;
          }
        }
      }

      // (e) 新品页 (getTabHomeInfo)
      if (blockAds && /^getTabHomeInfo$/i.test(fn) && isObj(root.result)) {
        dropKeys(root.result, ["iconInfo", "roofTop"]);
      }

      // (f) 订单页 (myOrderInfo)
      if (blockAds && /^myOrderInfo$/i.test(fn) && Array.isArray(root.floors)) {
        const DROP_ORDER_FLOORS = new Set(["bannerFloor", "bpDynamicFloor", "plusFloor"]);
        const kept = [];
        for (const floor of root.floors) {
          if (isObj(floor) && DROP_ORDER_FLOORS.has(floor.mId)) {
            changed = true;
            continue;
          }
          if (isObj(floor) && floor.mId === "virtualServiceCenter" && Array.isArray(floor.data?.virtualServiceCenters)) {
            for (const item of floor.data.virtualServiceCenters) {
              if (Array.isArray(item?.serviceList)) {
                const sKept = item.serviceList.filter((c) => !isObj(c) || c.serviceTitle !== "精选特惠");
                if (sKept.length !== item.serviceList.length) {
                  item.serviceList = sKept;
                  changed = true;
                }
              }
            }
          }
          kept.push(floor);
        }
        root.floors = kept;
      }

      // (g) 通用首页 / 我的页 (personinfoBusiness / floorList / floors) —— 避开商品详情页 wareBusiness 结构
      const isWareDetail =
        /^wareBusiness$/i.test(fn) ||
        (Array.isArray(root.floors) &&
          root.floors.some((f) => isObj(f) && /^bp(?:Masterdata|MainImage|Name|Price|Addr|Details)/i.test(String(f.mId || ""))));

      if (blockAds && !isWareDetail) {
        for (const holder of [root, root.data]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, [
            "floatLayer",
            "topAtmosphere",
            "shimmer",
            "xview",
            "xviewList",
            "bottomXview",
            "ruleFloat",
            "plusPromotion",
            "plus_promotion",
          ]);
          if (isObj(holder.searchBoxWords)) {
            clearSlot(holder.searchBoxWords, "words");
          }
        }
      }

      for (const holder of [root, root.data, root.others]) {
        if (!isObj(holder)) continue;
        if (Array.isArray(holder.floorList)) {
          filterArray(holder, "floorList", (fl) => isJdFloorAd(fl, false));
          for (const fl of holder.floorList) {
            if (isObj(fl) && Array.isArray(fl.subFloors)) {
              filterArray(fl, "subFloors", (sub) => isJdFloorAd(sub, false));
            }
          }
        }
        if (Array.isArray(holder.floors) && !isWareDetail) {
          const isPersonPage =
            /^personinfoBusiness$/i.test(fn) ||
            holder.floors.some(
              (f) => isObj(f) && /^(?:userinfo|basefloorinfo|orderIdFloor|my_order|buyOften|bigSaleFloor|newBigSaleFloor)$/.test(String(f.mId || ""))
            );
          holder.floors = cleanJdPersonFloors(holder.floors, isPersonPage);
        }
      }

      // (h) 京东搜索与商品推荐流：仅剔除带明确京东广告标记 (isJdAd / exposalUrl / adIcon) 的条目，绝不误伤普通商品列表
      if (blockAds && !isWareDetail) {
        for (const holder of [root, root.data, root.result, isObj(root.data) ? root.data.data : null]) {
          if (!isObj(holder)) continue;
          for (const listKey of ["wareInfo", "wareList", "recommendList", "feedList"]) {
            filterArray(holder, listKey, isJdAdWare);
          }
        }
      }
    }

    // =========================================================================
    // 2. 淘宝 / 天猫 / 阿里弹窗 (*.taobao.com / *.tmall.com / poplayer.template.alibaba.com)
    // =========================================================================
    if (/\.(?:taobao|tmall)\.com|poplayer\.template\.alibaba\.com/i.test(url)) {
      const d = isObj(root.data) ? root.data : root;

      if (blockAds) {
        // (a) 淘宝弹窗模板 (poplayer.template.alibaba.com/*.json)
        if (/poplayer\.template\.alibaba\.com/i.test(url)) {
          if (isObj(root.res)) {
            clearSlot(root.res, "images");
            clearSlot(root.res, "videos");
          }
          if (isObj(root.mainRes)) {
            clearSlot(root.mainRes, "images");
          }
          if (root.enable) {
            root.enable = false;
            changed = true;
          }
        }

        // (b) 淘宝视频开屏 (mtop.taobao.cloudvideo.video.query)
        if (/mtop\.taobao\.cloudvideo\.video\.query/i.test(url) && isObj(root.data)) {
          if (root.data.duration !== undefined) { root.data.duration = "0"; changed = true; }
          clearSlot(root.data, "resources");
          clearSlot(root.data, "caches");
          if (root.data.respTimeInMs !== undefined) { root.data.respTimeInMs = "3818332800000"; changed = true; }
        }

        // (c) 淘宝开屏 (mtop.taobao.wireless.home.splash.awesome.get)
        if (/mtop\.taobao\.wireless\.home\.splash\.awesome\.get/i.test(url)) {
          const sections = root.data?.containers?.splash_home_base?.base?.sections;
          if (Array.isArray(sections)) {
            for (const sec of sections) {
              const splashList = sec?.bizData?.["taobao-splash"]?.data;
              if (Array.isArray(splashList) && splashList.length) {
                for (const item of splashList) {
                  if (!isObj(item)) continue;
                  item.waitTime = "0";
                  item.times = "0";
                  item.hotStart = "false";
                  item.coldStart = "false";
                  item.haveVoice = "false";
                  item.hideTBLogo = "false";
                  item.enable4G = "false";
                  item.startTime = "3818332800000";
                  item.endTime = "3818419199000";
                  item.gmtStart = "2090-12-31 00:00:00";
                  item.gmtEnd = "2090-12-31 23:59:59";
                  item.gmtStartMs = "3818332800000";
                  item.gmtEndMs = "3818419199000";
                  if (item.imgUrl) item.imgUrl = "";
                  if (item.videoUrl) item.videoUrl = "";
                }
                changed = true;
              }
            }
          }
        }

        // (d) 通用 MTOP 浮层与 P4P 信息流清理
        for (const holder of [root, d, isObj(d.data) ? d.data : null, isObj(d.result) ? d.result : null]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, [
            "float_ad",
            "popup_ad",
            "banner_ad",
            "ad_banners",
            "splash_ad",
            "top_ad",
            "bottom_ad",
            "poplayer",
            "popLayer",
            "floatLayer",
            "atmosphere",
            "topAtmosphere",
            "adv_info",
            "adInfo",
            "adList",
            "ads",
            "bannerList",
            "marketingList",
            "operationList",
            "homePopup",
          ]);
          for (const listKey of ["items", "list", "modules", "cards", "feeds", "recommend_list", "resultList", "itemsArray", "sections"]) {
            filterArray(holder, listKey, isShoppingAdItem);
            if (Array.isArray(holder[listKey])) {
              for (const sub of holder[listKey]) {
                if (!isObj(sub)) continue;
                filterArray(sub, "items", isShoppingAdItem);
                filterArray(sub, "list", isShoppingAdItem);
                filterArray(sub, "sections", isShoppingAdItem);
                if (isObj(sub.data)) {
                  filterArray(sub.data, "items", isShoppingAdItem);
                  filterArray(sub.data, "list", isShoppingAdItem);
                }
              }
            }
          }
        }

        if (isObj(d.containers)) {
          for (const cKey of Object.keys(d.containers)) {
            const container = d.containers[cKey];
            if (!isObj(container)) continue;
            for (const secKey of ["sections", "base", "custom"]) {
              if (Array.isArray(container[secKey])) {
                filterArray(container, secKey, isShoppingAdItem);
              } else if (isObj(container[secKey]) && Array.isArray(container[secKey].sections)) {
                filterArray(container[secKey], "sections", isShoppingAdItem);
              }
            }
          }
        }
      }

      if (cleanUi) {
        const TB_CLUTTER_RE = /借钱|网商贷|花呗分期|芭芭农场|斗地主|小游戏|省钱月卡|红包签到|免费领水果|天天领现金/;
        if (isObj(d.hierarchy) && isObj(d.data)) {
          for (const k of Object.keys(d.data)) {
            const node = d.data[k];
            if (isObj(node) && TB_CLUTTER_RE.test(JSON.stringify(node.fields || node))) {
              delete d.data[k];
              changed = true;
            }
          }
        }
      }
    }

    // =========================================================================
    // 2.1 闲鱼 (acs.m.goofish.com / g-acs.m.goofish.com)
    // =========================================================================
    if (/\.goofish\.com/i.test(url)) {
      const d = isObj(root.data) ? root.data : root;

      const isGoofishAdSection = (sec) => {
        if (!isObj(sec)) return false;
        if (isShoppingAdItem(sec)) return true;
        const tplName = String(sec.template?.name || sec.data?.template?.name || "");
        const cardEnum = String(sec.template?.cardEnum || sec.data?.template?.cardEnum || "");
        if (cardEnum === "ads" || /^(?:ad|ads|advert|mama_?ad|cpm_?ad|cpc_?ad)(?:$|[_.-]|[A-Z0-9])/i.test(tplName)) return true;
        if (/(?:^|[_.-])(?:banner|ad_card|advert|mama_?ad)(?:$|[_.-])/i.test(tplName) && !/kingkong/i.test(tplName)) return true;

        const ct = String(sec.cardType || "");
        if (/^(?:mamaAD|ads|ad|homeMultiBanner)$/i.test(ct)) return true;

        const bizType = String(sec.cardData?.bizType || sec.data?.bizType || sec.bizType || "");
        if (/^(?:mamaAD|ad|ads|cpm|cpc|p4p)$/i.test(bizType)) return true;

        const clickArgs = sec.data?.clickParam?.args;
        if (isObj(clickArgs)) {
          const argCt = String(clickArgs.cardType || "");
          const argBt = String(clickArgs.biz_type || clickArgs.bizType || "");
          if (/^(?:mamaAD|homeMultiBanner|banner|ad|ads|cpm|cpc)$/i.test(argCt)) return true;
          if (/^(?:mamaAD|ad|ads|cpm|cpc|p4p)$/i.test(argBt) || truthy(clickArgs.is_ad)) return true;
        }

        const itemMain = sec.data?.item?.main;
        if (isObj(itemMain)) {
          const fbBt = String(itemMain.exContent?.dislikeFeedback?.clickParam?.args?.bizType || "");
          const mainBt = String(itemMain.clickParam?.args?.biz_type || itemMain.clickParam?.args?.bizType || "");
          if (/^(?:ad|ads|mamaAD|p4p|cpm|cpc)$/i.test(fbBt) || /^(?:ad|ads|mamaAD|p4p|cpm|cpc)$/i.test(mainBt)) {
            return true;
          }
          if (truthy(itemMain.clickParam?.args?.is_ad) || truthy(itemMain.exContent?.isAd)) return true;
        }

        if (truthy(sec.exContent?.isAd) || truthy(sec.data?.isAd) || nonEmptyObj(sec.data?.adInfo)) return true;
        return false;
      };

      // (a) 首页信息流 & 顶部运营位 (idlehome.home.nextfresh / widget.refresh.get / newitem.page / community)
      if (/mtop\.taobao\.idlehome\.(?:home\.(?:nextfresh|newitem\.page|community)|widget\.refresh\.get)\b/i.test(url) && isObj(d)) {
        if (blockAds) {
          filterArray(d, "sections", isGoofishAdSection);
          filterArray(d, "feedsList", isGoofishAdSection);
          if (Array.isArray(d.homeTopList) && d.homeTopList.length) {
            const noAdTop = d.homeTopList.filter((item) => {
              if (!isObj(item)) return true;
              const st = String(item.sectionType || "");
              if (/^(?:banner|ad|ads|mamaAD|float|popup|activityBanner)$/i.test(st)) return false;
              return !isGoofishAdSection(item);
            });
            if (noAdTop.length && noAdTop.length !== d.homeTopList.length) {
              d.homeTopList = noAdTop;
              changed = true;
            }
          }
        }
        if (cleanUi && Array.isArray(d.homeTopList) && d.homeTopList.length > 1) {
          const kkOnly = d.homeTopList.filter((item) => isObj(item) && item.sectionType === "kingkongDo");
          if (kkOnly.length && kkOnly.length !== d.homeTopList.length) {
            d.homeTopList = kkOnly;
            changed = true;
          }
        }
      }

      // (b) 首页顶部频道栏与氛围图 (idlehome.home.circle.list / magic.home.page.list)
      if (/mtop\.taobao\.idlehome\.home\.circle\.list\b/i.test(url) && isObj(d)) {
        if (blockAds) {
          if (Array.isArray(d.circleList)) {
            for (const c of d.circleList) {
              if (isObj(c?.showInfo)) {
                dropKeys(c.showInfo, ["titleImage", "atmosphereImageUrl", "rightTagImage"]);
              }
            }
          }
          if (Array.isArray(d.next?.headList)) {
            for (const h of d.next.headList) {
              if (isObj(h?.showInfo)) {
                dropKeys(h.showInfo, ["rightTagImage", "atmosphereImageUrl"]);
              }
            }
          }
        }
        if (cleanUi && Array.isArray(d.circleList)) {
          const kept = d.circleList.filter((c) => !isObj(c) || c.bizCode !== "saveMoney");
          if (kept.length && kept.length !== d.circleList.length) {
            d.circleList = kept;
            changed = true;
          }
        }
      }
      if (cleanUi && /mtop\.taobao\.idlehome\.magic\.home\.page\.list\b/i.test(url) && isObj(d)) {
        dropKeys(d, ["topList"]);
      }

      // (c) 搜索结果、搜索发现与搜索激活页（绝不触碰 suggest 搜索联想，保留历史记录）
      if (/mtop\.taobao\.idlemtopsearch\.search\b/i.test(url) && !/search\.(?:discover|shade)\b/i.test(url) && isObj(d)) {
        if (blockAds) {
          filterArray(d, "resultList", isGoofishAdSection);
          if (isObj(d.resultPrefixBar) && isGoofishAdSection(d.resultPrefixBar)) {
            delete d.resultPrefixBar;
            changed = true;
          }
        }
      }
      if (/mtop\.taobao\.idlemtopsearch\.search\.discover\b/i.test(url) && isObj(d)) {
        if (blockAds && Array.isArray(d.resultList)) {
          const kept = d.resultList.filter(
            (item) => !isObj(item) || (item.type !== "MarketHotSpot" && !isGoofishAdSection(item))
          );
          if (kept.length !== d.resultList.length) {
            d.resultList = kept;
            changed = true;
          }
        }
      }
      if (/mtop\.taobao\.idlemtopsearch\.item\.search\.activate\b/i.test(url) && isObj(d)) {
        if (blockAds && Array.isArray(d.cardList)) {
          for (const card of d.cardList) {
            if (isObj(card?.cardData) && Object.prototype.hasOwnProperty.call(card.cardData, "hotwords")) {
              delete card.cardData.hotwords;
              changed = true;
            }
          }
          filterArray(d, "cardList", isGoofishAdSection);
        }
      }

      // (d) 同城、关注与商品详情页底部相似推荐（仅剥离 mamaAD 等广告卡，保留真实闲置商品推荐）
      if (/mtop\.taobao\.idle\.(?:local\.(?:home|flow\.plat\.section)|fun\.follow\.feed\.list|item\.recommend)/i.test(url) && isObj(d)) {
        if (blockAds) {
          filterArray(d, "sections", isGoofishAdSection);
          filterArray(d, "cardList", isGoofishAdSection);
          filterArray(d, "items", isGoofishAdSection);
          if (isObj(d.data)) {
            filterArray(d.data, "components", isGoofishAdSection);
            filterArray(d.data, "sections", isGoofishAdSection);
          }
        }
      }

      // (e) 「我的」页面 (mtop.idle.user.page.my.adapter & idle.item.buy.feeds)
      if (/mtop\.idle\.user\.page\.my\.adapter\b/i.test(url) && isObj(d)) {
        if (blockAds) {
          dropKeys(d, ["ability"]);
          if (isObj(d.container)) {
            filterArray(d.container, "sections", isGoofishAdSection);
          }
        }
        if (cleanUi && Array.isArray(d.container?.sections)) {
          const sections = d.container.sections;
          const CORE_MY_TPL_RE = /^my_fy\d+_(?:header|user_info|trade|appraise|tools)$/i;
          const CLUTTER_TOKEN_RE =
            /(?:^|[_.-])(?:banner|ads?|advert|mama_?ad|borrow|loan|finance|game|activity|welfare|marketing|coin)(?:$|[_.-])/i;
          const hasStandardMyTpl = sections.some((s) => CORE_MY_TPL_RE.test(String(s?.template?.name || "")));
          const kept = [];
          for (const sec of sections) {
            if (!isObj(sec)) {
              kept.push(sec);
              continue;
            }
            const tpl = String(sec.template?.name || "");
            const biz = String(sec.sectionBizCode || "");
            const isCoreMy = CORE_MY_TPL_RE.test(tpl);
            if (!isCoreMy) {
              if (hasStandardMyTpl && /^my_fy\d+_/i.test(tpl)) {
                changed = true;
                continue;
              }
              if (CLUTTER_TOKEN_RE.test(biz) || CLUTTER_TOKEN_RE.test(tpl)) {
                changed = true;
                continue;
              }
            }
            if (isObj(sec.item?.level?.exContent) && Object.prototype.hasOwnProperty.call(sec.item.level.exContent, "tips")) {
              delete sec.item.level;
              changed = true;
            }
            kept.push(sec);
          }
          if (kept.length && kept.length !== sections.length) {
            d.container.sections = kept;
          }
        }
      }
      if (/mtop\.taobao\.idle\.item\.buy\.feeds\b/i.test(url) && isObj(d)) {
        if (cleanUi) {
          clearSlot(d, "sections");
        } else if (blockAds) {
          filterArray(d, "sections", isGoofishAdSection, true);
        }
      }

      // (f) 通用闲鱼浮层与广告列表兜底清理
      if (blockAds) {
        for (const holder of [root, d, isObj(d.data) ? d.data : null, isObj(d.container) ? d.container : null]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, ["float_ad", "popup_ad", "banner_ad", "splash_ad", "poplayer", "popLayer", "floatLayer", "adInfo", "adList", "ads", "homePopup"]);
          for (const listKey of ["sections", "feedsList", "cardList", "items", "list"]) {
            filterArray(holder, listKey, isGoofishAdSection);
          }
        }
      }
    }

    // =========================================================================
    // 2.2 菜鸟裹裹 (cn-acs.m.cainiao.com / acs.m.cainiao.com / netflow-mtop.cainiao.com)
    // =========================================================================
    if (/\.cainiao\.com/i.test(url)) {
      const d = isObj(root.data) ? root.data : root;

      // (a) 首页 / 物流页广告槽位字典 (.guoguo.nbnetflow.ads.mshow)
      if (blockAds && /\.guoguo\.nbnetflow\.ads\.mshow\b/i.test(url) && isObj(root.data)) {
        const DROP_SLOTS = [
          "10", "328", "366", "369", "498", "615", "616", "727", "793", "954",
          "1275", "1308", "1316", "1332", "1340", "1391", "1410", "1428",
          "1524", "1525", "1638", "1910",
        ];
        for (const id of DROP_SLOTS) {
          if (Object.prototype.hasOwnProperty.call(root.data, id)) {
            delete root.data[id];
            changed = true;
          }
        }
      }

      // (b) 我的页广告与裹酱营销 (.guoguo.nbnetflow.ads.show)
      if (/\.guoguo\.nbnetflow\.ads\.show\b/i.test(url) && Array.isArray(root.data?.result)) {
        const DROP_GROUPS = new Set(["common_header_banner", "entertainment", "interests", "kuaishou_banner"]);
        const DROP_IDS = new Set(["29338", "29339", "32103", "33927", "36649"]);
        const kept = root.data.result.filter((i) => {
          if (!isObj(i)) return true;
          const m = i.materialContentMapper;
          if (blockAds && (m?.adItemDetail || (m?.bgImg && m?.advRecGmtModifiedTime))) return false;
          if (cleanUi && (DROP_GROUPS.has(m?.group_id) || DROP_IDS.has(String(i.id || "")))) return false;
          return true;
        });
        if (kept.length !== root.data.result.length) {
          root.data.result = kept;
          changed = true;
        }
        for (const i of root.data.result) {
          if (i?.materialContentMapper?.show_tips_content) {
            i.materialContentMapper.show_tips_content = "";
            changed = true;
          }
        }
      }

      // (c) 菜鸟首页协议 (.nbpresentation.protocol.homepage.get)
      if (/\.nbpresentation\.protocol\.homepage\.get\b/i.test(url) && Array.isArray(root.data?.result?.dataList)) {
        const DROP_ICON_KEYS = new Set([
          "618cjhb", "bgxq", "cncy", "cngy", "cngreen", "cnhs",
          "dtxb", "gjjf", "jkymd", "ljjq", "ttlhb", "xybg",
        ]);
        const kept = [];
        for (const item of root.data.result.dataList) {
          if (!isObj(item)) { kept.push(item); continue; }
          const t = String(item.type || "");
          if (blockAds && (t.includes("banner_area") || t.includes("promotion"))) {
            changed = true;
            continue;
          }
          if (cleanUi && t.includes("kingkong") && Array.isArray(item.bizData?.items)) {
            for (const sub of item.bizData.items) {
              if (isObj(sub) && (sub.rightIcon !== null || sub.bubbleText !== null)) {
                sub.rightIcon = null;
                sub.bubbleText = null;
                changed = true;
              }
            }
          } else if (cleanUi && t.includes("icons_scroll") && Array.isArray(item.bizData?.items)) {
            const subKept = item.bizData.items.filter((sub) => !isObj(sub) || !DROP_ICON_KEYS.has(sub.key));
            if (subKept.length !== item.bizData.items.length) {
              item.bizData.items = subKept;
              changed = true;
            }
            for (const sub of item.bizData.items) {
              if (isObj(sub) && (sub.rightIcon !== null || sub.bubbleText !== null)) {
                sub.rightIcon = null;
                sub.bubbleText = null;
                changed = true;
              }
            }
          }
          kept.push(item);
        }
        root.data.result.dataList = kept;
      }

      // (d) 取件空页 (.nbpresentation.pickup.empty.page.get)
      if (cleanUi && /\.nbpresentation\.pickup\.empty\.page\.get\b/i.test(url) && Array.isArray(root.data?.result?.content?.middle)) {
        const DROP_TPL = new Set([
          "guoguo_pickup_empty_page_relation_add",
          "guoguo_pickup_helper_feedback",
          "guoguo_pickup_helper_tip_view",
        ]);
        const mid = root.data.result.content.middle;
        const kept = mid.filter((i) => !isObj(i) || !DROP_TPL.has(i.template?.name));
        if (kept.length !== mid.length) {
          root.data.result.content.middle = kept;
          changed = true;
        }
      }

      // (e) 消息中心 (.nbfriend.message.conversation.list)
      if (cleanUi && /\.nbfriend\.message\.conversation\.list\b/i.test(url) && Array.isArray(root.data?.data)) {
        const kept = root.data.data.filter((i) => !isObj(i) || String(i.conversationId || "").includes("logistic_message"));
        if (kept.length !== root.data.data.length) {
          root.data.data = kept;
          changed = true;
        }
      }

      // (f) 通用菜鸟浮层与营销模块兜底清理
      if (blockAds) {
        for (const holder of [root, d, isObj(d.data) ? d.data : null, isObj(d.result) ? d.result : null]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, ["homePopup", "pickupAd", "bannerList", "adList", "ads", "marketingList", "operationList"]);
          for (const listKey of ["modules", "sections", "cards", "items", "list"]) {
            filterArray(holder, listKey, isShoppingAdItem);
          }
        }
      }
      if (cleanUi) {
        const CN_CLUTTER_RE = /裹酱|免费领水果|天天领现金|省钱专区|好物推荐|猜你喜欢|借钱|小游戏/;
        for (const holder of [d, isObj(d.data) ? d.data : null, isObj(d.result) ? d.result : null]) {
          if (!isObj(holder)) continue;
          for (const arrKey of ["modules", "sections", "cards", "items", "list"]) {
            if (!Array.isArray(holder[arrKey]) || !holder[arrKey].length) continue;
            const kept = holder[arrKey].filter((m) => {
              if (!isObj(m)) return true;
              const code = String(m.moduleCode || m.bizCode || m.sectionBizCode || m.type || m.name || "");
              const title = String(m.title || m.moduleName || m.desc || "");
              if (/ad|banner|popup|recommend_mall|goods_feed|guess_like|welfare|game|orchard|farm/i.test(code)) return false;
              if (title && CN_CLUTTER_RE.test(title)) return false;
              return true;
            });
            if (kept.length && kept.length !== holder[arrKey].length) {
              holder[arrKey] = kept;
              changed = true;
            }
          }
        }
      }
    }

    // =========================================================================
    // 2.5 丰巢 (*.fcbox.com / *.fengchao.com)
    // =========================================================================
    if (/\.(?:fcbox|fengchao)\.com/i.test(url)) {
      if (blockAds) {
        for (const holder of [root, root.data, root.result, isObj(root.data) ? root.data.data : null]) {
          if (!isObj(holder)) continue;
          for (const k of [
            "adList",
            "ads",
            "advertList",
            "adverts",
            "bannerList",
            "banners",
            "popup",
            "popupList",
            "popList",
            "floatAd",
            "floatingAd",
            "splash",
            "splashAd",
            "openScreenAd",
            "activityList",
            "marketingList",
          ]) {
            clearSlot(holder, k);
          }
          for (const listKey of ["list", "items", "modules", "cards", "floorList", "records"]) {
            filterArray(holder, listKey, isShoppingAdItem, true);
          }
        }
        if (/\/(?:ad|ads|advert|banner|splash|popup|marketing)(?:\/|[?]|$)/i.test(url)) {
          if (Array.isArray(root.data) && root.data.length) {
            root.data = [];
            changed = true;
          }
        }
      }
    }

    // =========================================================================
    // 3. 拼多多 (*.pinduoduo.com / *.yangkeduo.com)
    // =========================================================================
    if (/\.(?:pinduoduo|yangkeduo)\.com/i.test(url)) {
      // (a) 首页框架 (/api/alexa/homepage/hub)
      if (/\/api\/alexa\/homepage\/hub\b/i.test(url) && isObj(root.result)) {
        if (blockAds) {
          dropKeys(root.result, ["search_bar_hot_query"]);
        }
        if (cleanUi) {
          dropKeys(root.result, ["icon_set"]);
          if (Array.isArray(root.result.bottom_tabs)) {
            const kept = root.result.bottom_tabs.filter(
              (t) => !isObj(t) || !/^(?:多多视频|大促会场|直播)$/.test(String(t.title || ""))
            );
            if (kept.length && kept.length !== root.result.bottom_tabs.length) {
              root.result.bottom_tabs = kept;
              changed = true;
            }
          }
        }
      }

      // (b) 个人中心 (/api/philo/personal/hub)
      if (/\/api\/philo\/personal\/hub\b/i.test(url) && cleanUi) {
        dropKeys(root, ["monthly_card_entrance", "personal_center_style_v2_vo"]);
        if (isObj(root.icon_set)) {
          dropKeys(root.icon_set, ["icons", "top_personal_icons"]);
        }
      }

      // (c) 商品/首页混合渲染 (/api/oak/integration/render)
      if (/\/api\/oak\/integration\/render\b/i.test(url) && blockAds) {
        if (isObj(root.ui)) {
          dropKeys(root.ui, ["bottom_section"]);
          if (isObj(root.ui.live_section)) {
            dropKeys(root.ui.live_section, ["float_info"]);
          }
        }
        dropKeys(root, ["bottom_section_list"]);
      }

      // (d) 通用弹窗与商品流竞价广告
      if (blockAds) {
        for (const holder of [root, root.result, root.data]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, [
            "popup",
            "popup_list",
            "activity_integration_popup",
            "float_window",
            "floating_window",
            "splash_ad",
            "ad_banner",
            "top_banner",
            "pendant",
          ]);
          for (const listKey of ["goods_list", "items", "list", "feeds", "org_list", "recommend_list"]) {
            filterArray(holder, listKey, isShoppingAdItem);
          }
        }
      }
      if (cleanUi) {
        for (const holder of [root, root.result, root.data]) {
          if (!isObj(holder)) continue;
          for (const tabKey of ["bottom_tabs", "tabs", "icon_set", "quick_entrance"]) {
            if (!Array.isArray(holder[tabKey])) continue;
            const kept = holder[tabKey].filter((t) => {
              if (!isObj(t)) return true;
              const title = String(t.title || t.tab_name || t.name || "");
              return !/多多视频|大转盘|领现金|多多果园|多多买菜|大促会场/.test(title);
            });
            if (kept.length && kept.length !== holder[tabKey].length) {
              holder[tabKey] = kept;
              changed = true;
            }
          }
        }
      }
    }

    // =========================================================================
    // 4. 美团 / 美团外卖 & 饿了么 (*.meituan.com / *.sankuai.com / *.dianping.com / *.ele.me)
    // =========================================================================
    if (/\.(?:meituan|sankuai|dianping)\.com/i.test(url)) {
      // 美团外卖微信小程序
      if (/\/api\/miniprogram/i.test(url) && root.data !== undefined) {
        if (cleanUi && Array.isArray(root.data)) {
          const kept = root.data.filter((i) => isObj(i) && /^(?:首页|神券|我的)$/.test(String(i.name || "")));
          if (kept.length && kept.length !== root.data.length) {
            root.data = kept;
            changed = true;
          }
        } else if (blockAds && isObj(root.data)) {
          dropKeys(root.data, ["oneCentBuy"]);
        }
      }

      const isSplashUrl = /\/(?:startpicture|loadInfo|openscreen|splash|adBoard|startup)(?:[/?]|$)/i.test(url);
      if (blockAds && isSplashUrl) {
        for (const holder of [root, root.data]) {
          if (!isObj(holder)) continue;
          for (const k of ["ad", "ads", "startup", "plat_ads", "splash_list", "ad_list", "start_picture", "openscreen"]) {
            if (Array.isArray(holder[k])) {
              for (const item of holder[k]) expireSplashItem(item);
            }
            clearSlot(holder, k);
          }
        }
      }

      if (blockAds) {
        for (const holder of [root, root.data, isObj(root.data) ? root.data.data : null]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, [
            "ad_banner",
            "adBanner",
            "activity_banner",
            "floating_layer",
            "float_layer",
            "popup_info",
            "popup_ad",
            "platinum_banner",
            "mid_ad_banner",
            "top_banner_ad",
            "marketing_banner",
          ]);
          for (const listKey of [
            "poilist",
            "poi_list",
            "poiList",
            "module_list",
            "moduleList",
            "card_list",
            "cardList",
            "items",
            "list",
            "feeds",
            "feed_list",
            "recommend_list",
          ]) {
            filterArray(holder, listKey, isShoppingAdItem);
            if (Array.isArray(holder[listKey])) {
              for (const mod of holder[listKey]) {
                if (!isObj(mod)) continue;
                filterArray(mod, "items", isShoppingAdItem);
                filterArray(mod, "poilist", isShoppingAdItem);
                filterArray(mod, "poi_list", isShoppingAdItem);
                if (isObj(mod.data)) {
                  filterArray(mod.data, "items", isShoppingAdItem);
                  filterArray(mod.data, "poilist", isShoppingAdItem);
                  filterArray(mod.data, "poi_list", isShoppingAdItem);
                  filterArray(mod.data, "list", isShoppingAdItem);
                }
                if (typeof mod.string_data === "string" && mod.string_data.charCodeAt(0) === 0x7b) {
                  try {
                    const sd = JSON.parse(mod.string_data);
                    if (isObj(sd)) {
                      let sdHit = false;
                      if (filterArray(sd, "poilist", isShoppingAdItem)) sdHit = true;
                      if (filterArray(sd, "items", isShoppingAdItem)) sdHit = true;
                      if (filterArray(sd, "list", isShoppingAdItem)) sdHit = true;
                      if (sdHit) mod.string_data = JSON.stringify(sd);
                    }
                  } catch (e) {}
                }
              }
            }
          }
        }
      }
    }

    if (/\.ele\.me/i.test(url)) {
      const d = isObj(root.data) ? root.data : root;
      if (blockAds) {
        if (/mtop\.alsc\.eleme\.miniapp\.homepage/i.test(url) && isObj(d.data)) {
          dropKeys(d.data, ["miniapp_suspension_template", "frontend_suspension_template"]);
        }
        for (const holder of [root, d, isObj(d.data) ? d.data : null, isObj(d.result) ? d.result : null]) {
          if (!isObj(holder)) continue;
          dropKeys(holder, ["float_ad", "popup_ad", "banner_ad", "ad_banners", "splash_ad", "top_ad", "bottom_ad", "floatLayer"]);
          for (const listKey of ["items", "list", "modules", "cards", "restaurants", "feeds", "recommend_list", "resultList"]) {
            filterArray(holder, listKey, isShoppingAdItem);
          }
        }
      }
    }
  } catch (e) {
    $done({});
    return;
  }

  if (!changed) {
    $done({});
    return;
  }

  let out = JSON.stringify(root);
  if (hasBigInt) {
    out = out.replace(new RegExp('"' + BIGINT_MARK + '(-?\\d+)"', "g"), "$1");
  }
  $done({ body: jsonPrefix + out + jsonSuffix });
})();

    } catch (e) {
      // 脚本抛错时按原样放行，和兼容模式下不调用 $done 的表现一致，但不拖到超时。
      finish(undefined);
    }
  });
}

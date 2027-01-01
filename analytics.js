/*
 * こげの学び図解 計測（Umami Cloud 無料枠前提）
 *
 * 有効化手順:
 *   1. Umami Cloud でウェブサイト（koge-manabi.github.io）を登録する
 *   2. 下の UMAMI_WEBSITE_ID 1箇所だけに、発行されたウェブサイトID（UUID）を入れる
 *   3. privacy.html の【要確認】を確定してから公開する
 *
 * ID未設定（空文字・プレースホルダ）の間は外部送信を一切行わない。
 * ページ表示・操作は計測の有無にかかわらず壊れない（全処理を例外から保護）。
 *
 * イベント（プロパティは付けない。Umami無料枠ではプロパティもイベント数を消費するため）:
 *   diagnosis_start_3kyu / diagnosis_start_2kyu   診断開始（級別）
 *   diagnosis_complete_3kyu / diagnosis_complete_2kyu 診断完了（級別）
 *   free_app_start   無料基礎編を開いた（1ページ表示につき1回）
 *   paid_page_view   販売ページ表示
 *   purchase_click   購入ボタン（Stripe決済ページへのリンク）クリック
 *   cta_<場所>       無料→有料の橋CTAクリック（data-cta属性。例 cta_diagnosis_plan）
 *   share_click_x / share_click_line 診断結果の共有クリック
 *
 * 重要: purchase_click は「決済ページへ進んだ」ことだけを示す。
 * 購入完了・売上は Stripe の実績が正であり、クリック数を購入数として扱わない。
 * 診断の回答・正答数・苦手分野・アクセスコード等の個人／学習情報は送信しない。
 */
(function () {
  "use strict";

  /* ===== 差し替えはこの1箇所だけ ===== */
  var UMAMI_WEBSITE_ID = "3ab3c198-452d-43d5-8f32-17857c017b6d"; /* Umami Cloud Hobby（USリージョン）2026-12-29登録 */
  var UMAMI_SCRIPT_SRC = "https://cloud.umami.is/script.js";
  var UMAMI_ALLOWED_DOMAINS = "koge-manabi.github.io";
  /* ================================= */

  var queue = [];
  var scriptRequested = false;
  var sentOnce = {};

  function isConfigured() {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(UMAMI_WEBSITE_ID || "").trim()
    );
  }

  function flushQueue() {
    if (!window.umami || typeof window.umami.track !== "function") return;
    while (queue.length) {
      var name = queue.shift();
      try { window.umami.track(name); } catch (e) { /* 計測失敗でページを壊さない */ }
    }
  }

  function ensureScript() {
    if (scriptRequested || !isConfigured()) return;
    scriptRequested = true;
    try {
      var s = document.createElement("script");
      s.defer = true;
      s.src = UMAMI_SCRIPT_SRC;
      s.setAttribute("data-website-id", String(UMAMI_WEBSITE_ID).trim());
      /* 本番ドメイン以外（ローカル確認等）では送信しない */
      s.setAttribute("data-domains", UMAMI_ALLOWED_DOMAINS);
      /* ブラウザの Do Not Track 設定を尊重する */
      s.setAttribute("data-do-not-track", "true");
      s.onload = flushQueue;
      s.onerror = function () { queue.length = 0; };
      (document.head || document.documentElement).appendChild(s);
    } catch (e) { /* noop */ }
  }

  function track(name) {
    try {
      if (!/^[a-z0-9_]+$/.test(name)) return;
      /* ローカル検証用フック（外部送信ではない。メモリ内のみ） */
      window.kogeAnalyticsEvents = window.kogeAnalyticsEvents || [];
      window.kogeAnalyticsEvents.push(name);
      document.dispatchEvent(new CustomEvent("koge:analytics", { detail: { event: name } }));

      if (window.umami && typeof window.umami.track === "function") {
        /* 実タグ読込済み、またはローカル検証時のモック */
        window.umami.track(name);
        return;
      }
      if (!isConfigured()) return; /* ID未設定: 外部送信なし */
      queue.push(name);
      ensureScript();
      /* 読込が遅い場合に備え、短時間だけ再試行する */
      var tries = 0;
      var timer = setInterval(function () {
        flushQueue();
        if (!queue.length || ++tries > 20) clearInterval(timer);
      }, 250);
    } catch (e) { /* noop */ }
  }

  function trackOnce(name) {
    if (sentOnce[name]) return;
    sentOnce[name] = true;
    track(name);
  }

  /* ---- UTM引き継ぎ（同一タブ内・メモリのみ。Cookie/localStorageは使わない） ---- */
  function currentUtm() {
    var utm = {};
    try {
      var params = new URLSearchParams(window.location.search);
      ["utm_source", "utm_medium", "utm_campaign", "utm_content"].forEach(function (k) {
        var v = params.get(k);
        if (v && /^[a-z0-9-]+$/.test(v)) utm[k] = v;
      });
    } catch (e) { /* noop */ }
    return utm;
  }

  function applyUtmCarryover() {
    try {
      var utm = currentUtm();
      var keys = Object.keys(utm);
      var links = document.querySelectorAll("a[href]");
      links.forEach(function (a) {
        var href = a.getAttribute("href") || "";
        if (!href || href.charAt(0) === "#" || /^(mailto:|tel:|javascript:)/i.test(href)) return;
        var url;
        try { url = new URL(href, window.location.href); } catch (e) { return; }

        if (url.hostname === "buy.stripe.com") {
          /*
           * 購入帰属用 client_reference_id（UTM値のみ。個人情報は入れない）。
           * Stripeダッシュボード／CSVで確認できるかは未確認のため、
           * 有効化時にテストモード等で実機確認すること（README参照）。
           * これは購入完了の記録ではない。購入完了はStripe実績が正。
           */
          if (!url.searchParams.get("client_reference_id")) {
            var ref = keys.length
              ? [utm.utm_source, utm.utm_medium, utm.utm_campaign, utm.utm_content]
                  .filter(Boolean).join("-").slice(0, 200)
              : "direct-unknown";
            url.searchParams.set("client_reference_id", ref);
            a.href = url.toString();
          }
          return;
        }

        var isSameSite =
          url.origin === window.location.origin ||
          url.hostname === "koge-manabi.github.io";
        if (!isSameSite || !keys.length) return;
        keys.forEach(function (k) {
          if (!url.searchParams.get(k)) url.searchParams.set(k, utm[k]);
        });
        a.href = url.toString();
      });
    } catch (e) { /* noop */ }
  }

  function pageName() {
    var path = window.location.pathname || "";
    if (/sales-page\.html$/.test(path)) return "sales";
    if (/diagnosis\.html$/.test(path)) return "diagnosis";
    if (/portal\.html$/.test(path)) return "portal";
    if (/tokushoho\.html$/.test(path)) return "tokushoho";
    if (/privacy\.html$/.test(path)) return "privacy";
    if (/index\.html$/.test(path) || /\/$/.test(path)) return "app";
    return "other";
  }

  function init() {
    try {
      ensureScript(); /* ID設定済みのときだけ実タグを読み込む（ページビュー自動計測） */
      applyUtmCarryover();

      var page = pageName();

      if (page === "sales") trackOnce("paid_page_view");

      if (page === "diagnosis") {
        /* 既存フック koge:diagnosis を購読。detail内の回答・スコア等は転送しない */
        document.addEventListener("koge:diagnosis", function (ev) {
          try {
            var d = (ev && ev.detail) || {};
            var level = d.level === "2kyu" ? "2kyu" : "3kyu";
            if (d.event === "diagnosis_start") track("diagnosis_start_" + level);
            else if (d.event === "diagnosis_complete") track("diagnosis_complete_" + level);
          } catch (e) { /* noop */ }
        });
      }

      if (page === "app") {
        /* 無料基礎編（chapter id = "basic"）を開いたら free_app_start（1回だけ） */
        ["openChapter", "startChapter", "startChapterAt"].forEach(function (fn) {
          var original = window[fn];
          if (typeof original !== "function" || original.__kogeAnalyticsWrapped) return;
          var wrapped = function (id) {
            if (id === "basic") trackOnce("free_app_start");
            return original.apply(this, arguments);
          };
          wrapped.__kogeAnalyticsWrapped = true;
          window[fn] = wrapped;
        });
      }

      /* 購入ボタンクリック（購入完了ではない。Stripe実績が正） */
      document.addEventListener("click", function (ev) {
        try {
          var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
          if (!a) return;
          if (/(^|\.)buy\.stripe\.com$/.test(new URL(a.href).hostname)) {
            track("purchase_click");
          }
          /* 無料→有料の橋CTA（場所だけ記録。回答・スコア等は送らない） */
          var cta = a.getAttribute("data-cta");
          if (cta && /^[a-z0-9_]+$/.test(cta)) track("cta_" + cta);
          var evName = a.getAttribute("data-event");
          if (evName === "share_click_x" || evName === "share_click_line") track(evName);
        } catch (e) { /* noop */ }
      }, true);
    } catch (e) { /* noop */ }
  }

  window.kogeAnalytics = {
    track: track,
    isConfigured: isConfigured,
    websiteIdConfigured: isConfigured()
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

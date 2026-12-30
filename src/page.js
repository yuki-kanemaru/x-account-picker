// Xのページ側（MAIN world）で動き、選択されたアカウントとして投稿を送る。
// 認証ヘッダーはX自身の通信からメモリ上で借りるだけで、保存もページ外への送信もしない。
(() => {
  "use strict";

  const Net = globalThis.XAccountPickerNet;
  delete globalThis.XAccountPickerNet;

  const PREFIX = "x-account-picker:";
  const AUTH_WAIT_MS = 8000;
  const CHECK_TIMEOUT_MS = 10000;
  const nativeFetch = window.fetch;
  const { open: nativeOpen, send: nativeSend, setRequestHeader: nativeSetHeader } = XMLHttpRequest.prototype;

  let enabled = null; // 有効化の合図を受け取るまではnull。通信への介入はtrueのときだけ行う。
  let authorization = null;
  let authWaiters = [];
  let viewerPath = null;
  const requests = new WeakMap();
  const mediaOwners = new Map();

  function emit(name, detail = {}) {
    document.dispatchEvent(new CustomEvent(PREFIX + name, { detail: JSON.stringify(detail) }));
  }

  function on(name, listener) {
    document.addEventListener(PREFIX + name, (event) => {
      let detail = {};
      try {
        detail = JSON.parse(event.detail || "{}");
      } catch {
        return;
      }
      listener(detail);
    });
  }

  // CustomEventは同期で届くため、送信の直前に隔離側の判断を受け取れる。
  let answer = null;
  on("answer", (detail) => { answer = detail; });
  function ask(name, detail) {
    answer = null;
    emit(name, detail);
    const result = answer;
    answer = null;
    return result;
  }

  function waitForAuthorization() {
    if (authorization) return Promise.resolve();
    return new Promise((resolve, reject) => {
      authWaiters.push(resolve);
      setTimeout(() => reject(new Error("Xの準備ができていません。少し待ってから再試行してください。")), AUTH_WAIT_MS);
    });
  }

  const viewingUserId = () => /(?:^|;\s*)twid=(?:"?)u%3D(\d+)/.exec(document.cookie)?.[1] ?? null;

  async function apiGet(path, userId = null) {
    await waitForAuthorization();
    const csrf = /(?:^|;\s*)ct0=([^;]+)/.exec(document.cookie)?.[1];
    if (!csrf) throw new Error("Xのログイン状態を確認できませんでした。");
    const headers = {
      authorization,
      "x-csrf-token": csrf,
      "x-twitter-auth-type": "OAuth2Session",
      "x-twitter-active-user": "no"
    };
    if (userId) headers[Net.MULTI_USER_HEADER] = userId;
    const response = await nativeFetch.call(window, `/i/api${path}`, {
      headers,
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(`Xから取得できませんでした（HTTP ${response.status}）。`);
    return response.json();
  }

  async function loadAccounts() {
    try {
      const accounts = Net.parseAccounts(await apiGet("/1.1/account/multi/list.json"));
      if (!accounts) throw new Error("アカウント一覧の形式が変わっています。");
      emit("accounts", { accounts });
    } catch (error) {
      emit("accounts", { error: error?.message || "アカウント一覧を取得できませんでした。" });
    }
  }

  // 本人確認用の問い合わせ（Viewer）のIDはXの更新で変わるため、読み込み済みのコードから得る。
  async function getViewerPath() {
    if (viewerPath) return viewerPath;
    const script = [...document.scripts].find((node) => /\/client-web\/main\.[^/]+\.js$/.test(node.src));
    if (script) {
      const response = await nativeFetch.call(window, script.src, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
      viewerPath = Net.parseViewerPath(await response.text());
    }
    return viewerPath;
  }

  // 指定したアカウントとしてXが扱うかを、読み取りだけの問い合わせで調べる。
  async function readActingUserId(userId) {
    const path = await getViewerPath();
    if (path) return Net.viewerUserId(await apiGet(path, userId));
    // 新しいUIのコードにはViewerがない。source_idを省くと、扱われたアカウント自身が返る。
    const query = new URLSearchParams({ target_id: viewingUserId() });
    return Net.actingUserId(await apiGet(`/1.1/friendships/show.json?${query}`, userId));
  }

  // ヘッダーが無視されて元のアカウントで投稿される事態を防ぐ、送信直前の確認。
  // 閲覧中のアカウント自身や未ログインのIDを指定すると403になり、ログインが外れるおそれがあるため、
  // 指定なしで取得した最新の一覧で、別アカウントとしてログイン中だと確かめてから指定する。
  async function verifyAccount(userId, screenName) {
    const accounts = Net.parseAccounts(await apiGet("/1.1/account/multi/list.json"));
    if (!accounts?.some((account) => account.userId === userId)) {
      throw new Error(`@${screenName} のログインを確認できませんでした。Xのアカウントメニューを確認してください。`);
    }
    const viewing = viewingUserId();
    if (!viewing || viewing === userId) {
      throw new Error("閲覧中のアカウントが変わっています。ページを再読み込みしてください。");
    }
    if (await readActingUserId(userId) !== userId) {
      throw new Error(`@${screenName} として投稿できることを確認できませんでした。`);
    }
  }

  // 送信していないXHRを、通信失敗としてXへ伝える。
  function failRequest(xhr) {
    Object.defineProperty(xhr, "readyState", { configurable: true, get: () => 4 });
    for (const type of ["readystatechange", "error", "loadend"]) xhr.dispatchEvent(new ProgressEvent(type));
  }

  function reportBlocked(reason, post, decision) {
    emit("result", {
      status: "blocked",
      reason,
      text: post.text,
      intentId: decision?.intentId ?? null,
      screenName: decision?.screenName ?? null
    });
  }

  function block(xhr, reason, post, decision) {
    reportBlocked(reason, post, decision);
    // Xが送信直後の状態を整えてから失敗を受け取れるよう、同期では知らせない。
    setTimeout(() => failRequest(xhr), 0);
  }

  function toResult(json, status) {
    const result = Net.parsePostResult(json);
    if (result.status === "unknown" && status >= 400 && status < 500) result.status = "failed";
    return result;
  }

  function readResult(xhr) {
    let json = null;
    try {
      json = xhr.responseType === "json" ? xhr.response : JSON.parse(xhr.responseText);
    } catch {
      // 読み取れない応答は結果不明として扱う。
    }
    return toResult(json, xhr.status);
  }

  // 通信せずに分かる、選択先では投稿できない理由。
  function refusalReason(post, headers, userId) {
    if (post.unsupported) return post.unsupported;
    if (headers.has("x-act-as-user-id")) return "権限を委任されたアカウントの使用中は選べません。";
    if (post.media.some((id) => mediaOwners.get(id) !== userId)) {
      return "画像・動画は、投稿先を選んだ後に付け直してください。";
    }
    return null;
  }

  // アップロードは閲覧中のアカウントで行い、投稿先にも使用を許可する。
  function uploadUrlFor(url, userId) {
    const target = new URL(url, location.href);
    target.searchParams.set("additional_owners", userId);
    return target.href;
  }

  function rememberMedia(json, userId) {
    // 対応付けられなかった画像は、投稿時に止める。
    if (json?.media_id_string) mediaOwners.set(String(json.media_id_string), userId);
  }

  async function sendAs(xhr, body, post, decision, request) {
    const { userId, screenName, intentId } = decision;
    const stop = (reason) => block(xhr, reason, post, decision);
    const refusal = refusalReason(post, request.headers, userId);
    if (refusal) return stop(refusal);

    // 確認を待つ間はまだ送信前なので、abort()の標準動作では中断を検知できない。
    let aborted = false;
    xhr.abort = () => { aborted = true; };
    try {
      await verifyAccount(userId, screenName);
    } catch (error) {
      return stop(error?.message || "投稿先を確認できませんでした。");
    } finally {
      delete xhr.abort;
    }
    if (aborted || !enabled) return stop("投稿が中断されました。");

    xhr.addEventListener("loadend", () => {
      emit("result", { ...readResult(xhr), intentId, userId, screenName, text: post.text });
    }, { once: true });
    nativeSetHeader.call(xhr, Net.MULTI_USER_HEADER, userId);
    return nativeSend.call(xhr, body);
  }

  XMLHttpRequest.prototype.open = function open(method, url, ...rest) {
    const request = { method: String(method).toUpperCase(), url: String(url), headers: new Map() };
    requests.set(this, request);
    if (enabled && request.method === "POST" && Net.isMediaInit(request.url)) {
      const userId = ask("upload-target")?.userId;
      if (userId) {
        this.addEventListener("load", () => {
          try {
            rememberMedia(JSON.parse(this.responseText), userId);
          } catch {
            // 読み取れない応答は対応付けない。
          }
        }, { once: true });
        return nativeOpen.call(this, method, uploadUrlFor(request.url, userId), ...rest);
      }
    }
    return nativeOpen.call(this, method, url, ...rest);
  };

  function learnAuthorization(headers) {
    const bearer = headers.get("authorization");
    if (authorization || enabled === false || !bearer?.startsWith("Bearer ") || !headers.has("x-csrf-token")) return;
    authorization = bearer;
    authWaiters.forEach((resolve) => resolve());
    authWaiters = [];
  }

  XMLHttpRequest.prototype.setRequestHeader = function setRequestHeader(name, value) {
    const headers = requests.get(this)?.headers;
    if (headers && enabled !== false) {
      headers.set(String(name).toLowerCase(), String(value));
      learnAuthorization(headers);
    }
    return nativeSetHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function send(body) {
    const request = requests.get(this);
    const post = enabled && request?.method === "POST" ? Net.inspectPost(request.url, body) : null;
    if (post) {
      const decision = ask("decide", { text: post.text });
      if (decision?.action === "block") return block(this, decision.reason, post, decision);
      if (decision?.action === "send") {
        void sendAs(this, body, post, decision, request);
        return undefined;
      }
    }
    return nativeSend.apply(this, arguments);
  };

  // 以前からのUIは投稿にXHR、新しいUIはfetchを使う。
  async function fetchAs(input, init, post, decision) {
    const { userId, screenName, intentId } = decision;
    const stop = (reason) => {
      reportBlocked(reason, post, decision);
      throw new TypeError("Failed to fetch");
    };
    const headers = new Headers(init.headers);
    const refusal = refusalReason(post, headers, userId);
    if (refusal) return stop(refusal);
    let problem = null;
    try {
      await verifyAccount(userId, screenName);
    } catch (error) {
      problem = error?.message || "投稿先を確認できませんでした。";
    }
    if (problem) return stop(problem);
    if (init.signal?.aborted || !enabled) return stop("投稿が中断されました。");

    const report = (result) => emit("result", { ...result, intentId, userId, screenName, text: post.text });
    headers.set(Net.MULTI_USER_HEADER, userId);
    let response;
    try {
      response = await nativeFetch.call(window, input, { ...init, headers });
    } catch (error) {
      report({ status: "unknown" });
      throw error;
    }
    void response.clone().json().catch(() => null).then((json) => report(toResult(json, response.status)));
    return response;
  }

  const isXApi = (url) => /^https:\/\/(?:api\.)?x\.com\//.test(new URL(url, location.href).href);

  window.fetch = function fetch(input, init) {
    const isRequest = input instanceof Request;
    const url = isRequest ? input.url : String(input);
    try {
      if (!authorization && enabled !== false && isXApi(url)) {
        learnAuthorization(new Headers(init?.headers ?? (isRequest ? input.headers : undefined)));
      }
    } catch {
      // 不正な指定は、本来のfetchに判断させる。
    }
    if (enabled) {
      const post = Net.inspectPost(url, init?.body);
      if (post) {
        const decision = ask("decide", { text: post.text });
        if (decision?.action === "send") return fetchAs(input, init, post, decision);
        if (decision && decision.action !== "pass") {
          reportBlocked(decision.reason, post, decision);
          return Promise.reject(new TypeError("Failed to fetch"));
        }
      } else if (!isRequest && Net.isMediaInit(url)) {
        const userId = ask("upload-target")?.userId;
        if (userId) {
          return nativeFetch.call(window, uploadUrlFor(url, userId), init).then((response) => {
            // 投稿より先に対応付けが終わるよう、読み取りを待ってから返す。
            return response.clone().json().catch(() => null).then((json) => {
              rememberMedia(json, userId);
              return response;
            });
          });
        }
      }
    }
    return nativeFetch.apply(this, arguments);
  };

  // 新しいUIはサーバーで作った画面をReactが引き継ぐ。その前に部品を足すと表示が作り直されるため、完了を調べる。
  on("hydration-check", () => {
    const nodes = [...document.querySelectorAll("main textarea, main button[data-slot]")];
    const taken = nodes.length > 0 && nodes.every((node) => Object.keys(node).some((key) => key.startsWith("__react")));
    emit("hydration", { ready: taken || performance.now() > 10000 });
  });
  on("enable", (detail) => {
    enabled = detail.enabled === true;
    if (!enabled) {
      authorization = null;
      mediaOwners.clear();
    }
  });
  on("load-accounts", () => { void loadAccounts(); });
  // どちらのスクリプトが先に読み込まれても有効になるよう、準備ができたことを知らせる。
  emit("ready");
})();

<div align="center">

<img src="src/icons/icon-128.png" width="112" alt="X Account Pickerのアイコン">

# X Account Picker

**Xのアカウントを切り替えずに、投稿するアカウントだけを選べるChrome拡張機能**

![Version](https://img.shields.io/badge/version-1.0.1-1d9bf0)
![Chrome 114+](https://img.shields.io/badge/Chrome-114%2B-1d9bf0)
[![License: MIT](https://img.shields.io/badge/license-MIT-1d9bf0)](LICENSE)

<img src="docs/demo.gif" width="800" alt="投稿欄で / を打ち、サブアカウントを選んで投稿するデモ。投稿後も閲覧中のアカウントは変わらない">

</div>

サブアカウントで投稿するたびに、アカウントを切り替えて、また戻す。その手間をなくします。
投稿欄で `/` を打って選ぶだけで、見ているアカウントはそのままです。

## できること

- **`/` かアイコンで選ぶ**：投稿欄の先頭で `/` を打つか、自分のアイコンを押します
- **返信・引用・画像付きにも対応**：普段の投稿と同じように使えます
- **誤爆を防ぐ**：投稿先を確認できないときは、送信せずに理由を表示します
- **1回ごとに解除**：投稿すると、選択は元のアカウントに戻ります

## インストール

1. [ZIPをダウンロード](https://github.com/yuki-kanemaru/x-account-picker/archive/refs/heads/main.zip)して展開する
2. Chromeで `chrome://extensions/` を開き、右上の「デベロッパー モード」をオンにする
3. 「パッケージ化されていない拡張機能を読み込む」から、`manifest.json` があるフォルダーを選ぶ
4. 開いているXのタブを再読み込みする

読み込んだ後は、フォルダーを移動・削除しないでください。拡張機能が動かなくなります。

## 使い方

使いたいアカウントは、先にXのアカウントメニューの「既存のアカウントを追加」で追加しておきます。

1. 投稿欄の先頭で `/`（全角の `／` も可）を打つか、投稿欄の左にある自分のアイコンを押す
2. 投稿するアカウントを選ぶ
3. アイコンが選んだアカウントに替わり、青い枠が付いたら投稿する

| 操作 | 動き |
|---|---|
| `/名前` | アカウントを絞り込む |
| `↑` `↓` | 選択を移動する |
| `Enter` / `Tab` | 決定する |
| `Esc` | 一覧を閉じる |
| アイコンに重ねて出る × | 選択を解除する |

> [!TIP]
> 画像や動画は、**アカウントを選んだ後に**付けてください。先に付けると、投稿時に付け直しが必要です。

### 対応していないもの

予約投稿・投票・編集・コミュニティへの投稿には対応していません。

## 注意

> [!WARNING]
> 非公式の拡張機能で、X社とは関係ありません。Xの非公開の仕組みを使うため、Xの変更で動かなくなることがあります。アカウントへの影響がないことは保証できないので、自己責任で使ってください。

[Shirafuka Extensions](https://github.com/yuki-kanemaru/Shirafuka-Extensions) にも同じ機能が入っています。両方を入れる場合は、Shirafuka Extensions側の「Xの投稿アカウント選択」をオフにしてください。

## プライバシー

- 動くのは `https://x.com/` のページだけです。
- Xの認証情報は、X自身の通信からメモリ上で借りるだけです。保存も、X以外への送信もしません。
- 解析やトラッキングはありません。

## 困ったとき

| 症状 | 試すこと |
|---|---|
| アイコンに青い印が出ない | Xのタブを再読み込みする |
| 一覧に使いたいアカウントがない | Xのアカウントメニューで追加してから、タブを再読み込みする |
| 投稿が止まる | 画面下に出る理由を確認する。自動での再送はしません |

直らないときは、表示されたメッセージを添えて[Issue](https://github.com/yuki-kanemaru/x-account-picker/issues)で教えてください。

<details>
<summary><b>開発者向け</b></summary>

```sh
npm install
npm test                # 単体テスト
npm run check           # 構文チェック
npm run test:browser    # 模擬のx.comでの動作確認（実際のXへは通信しない）
```

`npm run test:browser` にはPlaywrightのChromiumが必要です。なければ `npx playwright install chromium` で入れてください。

| ファイル | 役割 |
|---|---|
| `src/core.js` | `/` の判定、絞り込み、投稿内容の照合 |
| `src/content.js` / `src/content.css` | 投稿欄に出す選択画面と通知 |
| `src/net.js` | Xの通信の解析 |
| `src/page.js` | 選んだアカウントとしての送信 |

</details>

## ライセンス

[MIT](LICENSE)

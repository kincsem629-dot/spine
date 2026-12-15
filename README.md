# spine

自分の本棚を、いろいろな見かたで眺めるためのページ。GitHub Pages で動く。サーバー、データベース、ビルドは使わない。

- 画面: このリポジトリ（`index.html`、`js/`、`css/`）
- 本のデータ: 別のリポジトリ（既定の名前は `spine-data`）の `books.json`。1冊が1行で、変更のたびに履歴が残る
- 書誌: 国会図書館サーチと openBD
- `vendor/`: バーコード読み取りの部品（barcode-detector 3.2.5、zxing-wasm。どちらも MIT）

## 手元で動かす

```bash
python3 -m http.server 5200
```

http://localhost:5200/?demo で見本の本棚が開く。

## 見かたを足す

`js/views.js` に `(books, ctx) => 要素` の関数を書き、末尾の `VIEWS` に加える。

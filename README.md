# busnavi2

主要駅・ターミナルから中心街へ向かう直通バスの案内です。乗りたい便を見つけるときに、のりばと車両の行き先表示を並べて確認できます。広島駅南口の「迷わないバスナビ」の考え方を他地域にも適用しています。

## 開き方

このフォルダで次を実行し、ブラウザで [http://127.0.0.1:8000/](http://127.0.0.1:8000/) を開きます。GitHub Pages の公開元は `main` ブランチの `/docs` です。

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

19エリアの主要地点間を直通バスで検索できます。エリアは広島・熊本・山形・帯広・高知・沖縄本島・八戸・仙台・徳島・鳥取・松江・呉・尾道・名古屋・松本・長野・白浜・長崎・前橋です。時刻は静的ダイヤの予定情報です。選択中のエリアの事業者、利用条件、収録期間は画面下部の「対象データ・ライセンス」に表示します。

広島駅南口から紙屋町・八丁堀を検索すると、乗車後4つ目の停留所までに降りられる便を案内します。

発車案内の上部には、次の発車から3分以内ののりばを並べます。番号や便を選ぶと、地図上の乗降位置が切り替わります。

## 複数ののりばが候補になる区間

各区間の予定ダイヤ1日分を集計し、目的地が途中停留所で、のりば番号と行き先表示が収録されている便を抽出しています。集計値は調査対象の事業者と日付に依存します。高知の「はりまや橋周辺」や帯広の「帯広市役所」は複数の降車停留所をまとめた名称です。各便の実際の降車停留所は地図とその下のリンクに表示します。

| 区間 | 集計日 | のりば | 出典 |
| --- | --- | --- | --- |
| 広島駅南口 → 八丁堀 | 2026-12-01 | 2・3・6・7・8・17・21・23 | [資料](https://github.com/reigreen016/busnavi) |
| 熊本駅前 → 桜町バスターミナル | 2026-11-30 | 1・2・7 | [資料](https://www.city.kumamoto.jp/kiji0031950/3_1950_394502_up_sz1nioku.pdf) |
| 山形駅前 → 七日町 | 2026-11-30 | 2・3・4 | [資料](https://www.city.yamagata-yamagata.lg.jp/_res/projects/default_project/_page_/001/002/645/2026omote.pdf) |
| 帯広駅バスターミナル → 帯広市役所 | 2026-11-30 | 1・8・9・10・12 | [資料](https://www.tokachibus.jp/rosenbus/unkoukeitou/) |
| 高知駅バスターミナル → はりまや橋周辺 | 2026-11-28 | 1・2・5 | [資料](https://www.jr-shikoku.co.jp/renraku-bus/bus-sta-map/kochi.html) |
| 仙台駅前 → 県庁市役所前 | 2026-11-30 | 6・9・14・15・17・18・19・27・28・60 | [資料](https://www.kotsu.city.sendai.jp/shibus/noriba/sendai/) |
| 徳島駅前 → 徳島市役所周辺 | 2026-11-30 | 1・3・4・5・6・7・12・14・16 | [資料](https://opendata.pref.tokushima.lg.jp/dataset/2646.html) |
| 鳥取駅 → 鳥取県庁周辺 | 2026-11-30 | 0・3・4・5・8・9 | [資料](https://odp-pref-tottori.tori-info.co.jp/bus.html) |
| 呉駅前 → 四道路 | 2026-11-30 | 2・3・8 | [資料](https://www.hiroden.co.jp/stop/kure-st.html) |
| 尾道駅前 → 長江口 | 2026-11-30 | 1・5・7 | [資料](https://www.bus-kyo.or.jp/gtfs-open-data) |
| 名古屋駅 → 伏見周辺 | 2026-12-01 | 9・10・11 | [資料](https://www.kotsu.city.nagoya.jp/rp/bus/TRP0005461.htm) |
| 松本駅周辺 → 大名町 | 2026-11-28 | 3・5・22・23 | [資料](https://www.city.matsumoto.nagano.jp/soshiki/222/3237.html) |
| 長野駅 → 権堂 | 2026-11-30 | 5・6 | [資料](https://gtfs-data.jp/search?target_feed=nagadenbus%2Anagadenbus-nagano) |
| 白浜駅 → とれとれ市場前 | 2026-11-28 | 1・3 | [資料](https://meikobus.jp/scheduled/shirahama/?ac=1) |
| 長崎駅前周辺 → 長崎市役所 | 2026-12-01 | A・B・E・F | [資料](https://www.keneibus.jp/local/OpenData/) |

「全国ののりば事例」を開くと、上の各区間を集計日に指定して検索できます。県庁、駅前、市役所などを「周辺」としてまとめたケースでは、各便で停車する実際の停留所を地図で確認できます。

候補は [GTFSデータリポジトリ](https://gtfs-data.jp/)、[公共交通オープンデータセンター](https://ckan.odpt.org/)、自治体や事業者の公開ページから調査しました。八戸・松江・前橋・沖縄本島も検索できます。八戸駅から中心街は収録ダイヤで1番のりばに集まり、松江ではGTFSののりば番号欄が空欄です。前橋と沖縄本島は収録事業者が限定されています。青森市営バス・京福バスなど、カタログのライセンス表示とフィード内の旅客案内利用に関する記載が異なるものは、追加収録を保留しました。

## 地図とデータの追加

- [Leaflet](https://leafletjs.com/) と [Leaflet.VectorGrid](https://leaflet.github.io/Leaflet.VectorGrid/vectorgrid-api-docs.html) で、[OpenFreeMap](https://openfreemap.org/) の OpenStreetMap 由来ベクトルタイルを描画します。道路・線路・水域・公園・建物を淡く表示します。
- 「乗車位置」「降車位置」から、それぞれのGTFS停留所に拡大できます。拡大時には、選んだ便の乗降地点の近くにある収録事業者ののりばを薄く表示します。「現在地」はブラウザで位置情報を許可した場合に地図上に表示します。
- 選択便の走行経路は `shapes.txt` を乗車停留所から降車停留所まで切り出して表示します。停留所との対応には `shape_dist_traveled` または停車順を使います。収録形状を停留所と対応付けられない場合は、停車順の目安を破線で表示します。仙台・熊本などではフィードに走行形状が含まれていません。
- `docs/data/stops.geojson` はQGISで読み込めます。停留所・のりば番号・配信元を属性に持ち、同じ番号の座標が事業者間で離れていないかの確認に使えます。確認用の地図を公開する場合は、QGISからの公開には [Kumoy](https://www.kumoy.io/) を、GeoJSONの可視化には [Re:Earth Visualizer](https://docs.reearth.io/ja/developer/cms/guides/geojson-map/) を使えます。
- `regions.json` に、エリアの主要地点とGTFS上の停留所名、フィードのURL・出典・利用条件を登録し、以下を実行します。既にZIPがある場合は `--download` の代わりに `--feeds /path/to/feeds` で指定します。固定のZIPを使う配信元では、ダイヤ改正時に更新先を指定してください。連続するダイヤを収録する場合は、同じ事業者の配信に共通の `series` を設定すると、期間が重なった日に新しいダイヤが優先されます。仙台・長崎を含む各配信の収録期間は画面上で確認できます。

```sh
python3 scripts/build.py --download
node scripts/cases.mjs
node --test scripts/*.test.mjs
```

データ更新スクリプトは手動実行です。案内は同一便の停車順、乗降可否、運行カレンダー、例外日、24時超の時刻を使います。のりば番号は `platform_code` から取得します。定時刻の直通便を対象とし、頻度ベースの便や予約制の乗降は対象外です。

GitHub Actionsが毎日早朝（日本時間）に配信元を確認します。新しいダイヤは適用開始日から使い、時刻表の有効期間を過ぎた便は表示しません。取得できない配信元は既存データを保持し、他の配信元の更新を続けます。 配信元が版ごとのZIP URLを公開する場合は、改正時に `regions.json` のURLを更新します。

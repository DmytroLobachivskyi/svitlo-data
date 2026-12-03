# svitlo-data

Збирач графіків відключень ДТЕК Київські електромережі для апки «Світло» (`svitloua.pages.dev`).

- `collect.mjs` — відкриває сторінку ДТЕК, бере графік усіх груп; групи й відключення за адресами — для адрес із секрету `ADDRESSES` (у репозиторії адрес немає).
- `data/kyiv.json` — графіки всіх груп і оголошення ДТЕК (без адрес).
- `.github/workflows/collect.yml` — запуск у GitHub Actions.

Нову адресу додають у секрет `ADDRESSES` (Settings → Secrets and variables → Actions), JSON-масив `[{"id","city","street","house"}]`; назва вулиці — як на сайті ДТЕК.

© 2026 D.L. Elail

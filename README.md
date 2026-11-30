# 근로소득세 계산기: 세 가구 비교 (PBL)

A Korean wage-and-salary income tax calculator for in-class PBL. Students compare three hypothetical households step by step: 총급여 → 근로소득금액 → 과세표준 → 산출세액 → 결정세액.

- Static site: `index.html`, `style.css`, `app.js` (no build step, no external libraries)
- Tax year: 2025년 귀속, filed in 2026 (educational, simplified model)
- Source: NTS *Individual Income Tax and Benefit Guide for Foreigners 2026*. Page numbers (p.xxx) in the app refer to this guide.
- Tax constants live in the `LAW` block at the top of `app.js`. The three scenarios are in `PRESETS`.
- Bilingual: a 한국어 / English switch sits in the header. Give each class its own link: `…/?lang=ko` for the Korean class, `…/?lang=en` for the English class. The choice is remembered in the browser. All interface text lives as `[ko, en]` pairs in `app.js` and as `data-lang="ko"` / `data-lang="en"` blocks in `index.html`.

## Publish on GitHub Pages

1. Create a new public repository on GitHub, e.g. `income-tax-pbl`.
2. Upload `index.html`, `style.css`, `app.js` and `README.md` (Add file → Upload files), or push them with git.
3. Go to **Settings → Pages → Build and deployment**, set Source to **Deploy from a branch**, Branch to `main` and folder `/ (root)`, then save.
4. After a minute the site is live at `https://<your-username>.github.io/income-tax-pbl/`.

Do not upload the NTS guide PDF unless you mean to publish it.

## Run locally

```
python -m http.server 8765
```
Then open http://localhost:8765.

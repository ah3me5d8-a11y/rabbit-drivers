# بطاقة مندوب ← فورم Rabbit

صفحة موبايل (عربي RTL) تقرأ وش البطاقة على التليفون نفسه، وتطلّع الاسم والرقم القومي، وتفك الرقم لتاريخ الميلاد والمحافظة والنوع، وتقرأ العنوان من ظهر البطاقة، والرخصة (رقمها وتاريخ انتهائها)، وكل خانة جنبها زر نسخ للزق في فورم Rabbit.

**الرابط:** https://ah3me5d8-a11y.github.io/rabbit-drivers/

## الملفات
- `index.html` — الصفحة.
- `style.css` — الشكل (داكن، نفس ستايل صفحاته التانية).
- `app.js` — واجهة الاستخدام: الصور، الخانات، النسخ، اللستة، تصدير CSV.
- `nid.js` — قارئ الرقم القومي: تقسيم سطر الأرقام لـ14 خانة + تصنيفها بالشبكة العصبية.
- `digitnet.js` — أوزان الشبكة (79 كيلوبايت، أرقام بس، مفيش صور).
- `translit.js` — تحويل الاسم العربي لإنجليزي (قاموس أسماء + خريطة حروف).
- `training/build_digit_model.py` — السكربت اللي بيبني `digitnet.js` من الصفر.

## كيف بتشتغل
- كل حاجة على الجهاز: الصور ما بتطلعش من المتصفح ولا بتترفع لأي سيرفر.
- الاسم والعنوان: Tesseract.js بالعربي (بيتحمّل من jsdelivr أول مرة، حوالي 2 ميجا، وبعدها بيتحفظ في الكاش).
- الرقم القومي: Tesseract ما بيقراش الأرقام الهندية المطبوعة على البطاقة، فمكتوب قارئ مخصص (تحت).
- الخانات اللي القارئ مش واثق فيها بتظهر أصفر، واللي بتكسر القواعد بتظهر أحمر. عدّل رقم أو اتنين بدل ما تكتب 14.

---

# Handover: the digit reader (for whoever tunes it next)

This section is for the next engineer, not for the user.

## Why a custom reader exists
Tesseract cannot read the Arabic-Indic digits printed on an Egyptian ID. Measured on a clean
rendered card, `ara` from both `tessdata_fast` and `tessdata_best`, every PSM from 6 to 13, with
and without `tessedit_char_whitelist` (Latin *and* Arabic-Indic whitelists), returned garbage:
`600171170` for `29005122112315`. Cropping tighter, upscaling 2-3x, binarising and
autocontrasting changed nothing. This is not a settings problem, so `nid.js` does the digits itself.

## Pipeline (`nid.js`)
1. Grayscale, downscale so width ≤ 1500, Otsu threshold, 8-connected components.
2. Group components into text rows by vertical overlap.
3. Split each row into chains at gaps that break the local spacing median (1.75x) — the chain that
   is the ID line has 10-18 evenly spaced components, everything else is rejected.
4. Two segmentation hypotheses per chain, both scored and both kept:
   - `range`: take the chain's x-range and cut it into 14 equal cells, snapping each interior
     boundary to the darkest column of the ink profile within ±0.30 pitch.
   - `comps`: use the component bounds directly when the chain yields exactly 14 cells
     (wide components are split when `w > 1.45 * pitch`).
5. Each cell is cropped to its ink bbox, resized preserving aspect into 16x22, ink = 255-gray,
   mean-subtracted and L2-normalised — exactly the transform used for training.
   Each cell is also retried at x-shifts of ±2 and ±4 px; the shift with the best score wins, which
   absorbs boundary error. Cells whose ink height is far from the row median are re-thresholded.
6. The 14 glyph vectors are clustered (cosine > 0.90). Per-cluster scores are averaged over the
   cluster's members, so one blurred instance of a digit cannot outvote its clean twins.
7. A small DFS over cluster labels enforces the structure of a real national ID: first digit 2 or 3,
   a real YYMMDD birth date, and a governorate code in the known set. Candidates are the top 4
   digits per cluster. If nothing satisfies the constraints, the argmax per position is used and the
   result is shown as unreliable rather than hidden.
8. `recognize()` runs the whole thing at scale 1 and scale 2 and keeps the best hypothesis, ranked by
   mean per-digit confidence, then margin, then a small bonus for a decodable number.

## The model (`digitnet.js`)
- Input 16x22 = 352 floats, one hidden layer of 160 ReLU units, 10-way softmax.
- Weights exported as int8 + per-matrix scale, base64. Whole file is 79 KB, no dependencies.
- Inference is ~56k multiply-adds per glyph; the browser does a full card in 200-400 ms.

## Training (`training/build_digit_model.py`)
- **Fonts:** 20 Google Fonts families (Cairo, Almarai, Tajawal, IBM Plex Sans Arabic, Readex Pro,
  Changa, El Messiri, Lalezar, Markazi Text, Alexandria, Amiri, Scheherazade New, Noto Kufi, Rubik,
  Baloo Bhaijaan 2, Mada) plus 8 Noto faces copied from the system — 24 training faces after the
  hold-out.
- **Held out for measurement:** Amiri, Scheherazade New, Lalezar, Changa — never seen in training.
- **Augmentation, chosen to look like a phone photo:** scale jitter 0.8-1.25, rotation ±4°, Gaussian
  blur 0-1.4 px, contrast/brightness jitter, Gaussian noise, a random 1-3 px crop from a random side
  (this mimics a cell boundary cutting a glyph, the most common real failure), and a
  downscale-then-upscale pass for small text.
- ~140 samples per digit per font (~33k total), 120 epochs, SGD with cosine decay.
- Run `python3 build_digit_model.py` for the full pipeline, `--eval` to retrain from `data.npz`.
  It downloads the fonts into `training/fonts/` and writes `../digitnet.js`.
- Gotcha worth keeping: the ink bbox must be taken on a *thresholded* image. `ImageOps.invert(img)
  .getbbox()` returns the whole canvas once noise is added, and that silently trains a model that
  cannot tell digits apart (it scored 26% on held-out fonts before this was fixed).

## Honest accuracy
- **Held-out fonts, per digit: 76%** (73-80% across the four unseen families). This is the number
  that says something about unseen typography.
- **End to end on 6 synthetic cards x 3 conditions (flat render, phone photo, small photo):** the
  full 14-digit number came out exactly right 1/18 times. On the flat renders the error was 0-4
  digits out of 14; on the small and blurry phone-photo variants it was much worse.
- **The name reads well** (Tesseract, Arabic) on every test card.
- **The address reads well but its house number is unreliable** — Tesseract reads the Arabic-Indic
  digits in it, so the leading number can be off by a digit. It is editable for that reason.
- **No real filled Egyptian ID was available** for testing: the public samples are blurred. Every
  number above comes from synthetic cards, so it measures the pipeline, not real-card accuracy.

## Failure modes seen
1. **Cell segmentation on small or blurry photos.** At digit heights under ~25 px, adjacent digits
   merge into one component and the 14-cell grid drifts by half a cell. This is the dominant error,
   and it produces confidently wrong digits rather than low confidence.
2. **٠ vs ٥.** A zero is a small dot; once normalised to fill the 16x22 box it looks like a ring.
3. **٢ vs ٣ and ٩ vs ٤** in fonts whose shapes are close at low resolution.
4. **Cluster averaging can amplify an error**: if the same digit appears twice and both crops are
   misaligned the same way, the cluster reinforces the wrong label. The constraint solver is what
   catches most of these.
5. **The structure constraints are permissive.** Many wrong strings still decode (any 14 digits with
   a plausible date and governorate). Do not treat `ok: true` as proof of a correct read; the
   per-digit confidence is the real signal.

## The most promising next step
Fine-tune the classifier on glyph crops cut from **real** card photos — a few hundred labelled cells
is enough — and add a proper line detector (or a CTC model over the whole digit line) to replace the
hand-tuned cell grid. Synthetic-only training plus grid segmentation is the accuracy ceiling; the
classifier itself is already good enough that segmentation is where the losses are.

## Transliteration (`translit.js`)
- `D` is a plain object: Arabic word → Latin spelling. Add a name by adding one line
  (`'مصطفى': 'Mostafa',`). Words not in `D` fall through to `CH`, a per-letter map.
- `translit()` handles the joins Egyptians use: `عبد` + `الرحمن` → `Abdelrahman`, `عبد` + `الله` →
  `Abdullah`, `أبو` + `الحسن` → `Abuelhassan`, `سيف الدين` → `Seif Eldin`. Adding a joined form to
  `D` (e.g. `'عبدالرحيم': 'Abdelrahim'`) is the quickest fix for a name that comes out wrong.
- The field is editable in the UI and stops auto-updating once the user types in it.

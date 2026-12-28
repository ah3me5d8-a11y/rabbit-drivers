/* app.js — بطاقة مندوب ← فورم Rabbit. كل الحساب على الجهاز. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var state = { idCanvas: null, backCanvas: null, licF: null, licB: null, nid: [], conf: [] };
  var FORM_URL = 'https://rider-performance.rabbitmart.com/riders/new';

  /* ---------- أدوات ---------- */
  function setMsg(el, html, cls) {
    el.innerHTML = '<div class="msg ' + (cls || '') + '">' + html + '</div>';
  }
  function toast(btn, ok) {
    var old = btn.textContent;
    btn.textContent = ok ? '✓ اتنسخ' : '✗ فشل';
    btn.classList.add('done');
    setTimeout(function () { btn.textContent = old; btn.classList.remove('done'); }, 1400);
  }
  function copyText(text) {
    if (!text) return Promise.reject(new Error('فاضي'));
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? res() : rej(new Error('copy')); } catch (e) { rej(e); }
      document.body.removeChild(ta);
    });
  }
  function loadImage(file, maxW) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, (maxW || 1600) / Math.max(img.width, img.height));
        var cv = document.createElement('canvas');
        cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
        var ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        res({ canvas: cv, url: URL.createObjectURL(file) });
      };
      img.onerror = function () { rej(new Error('الصورة مش مقروءة')); };
      img.src = URL.createObjectURL(file);
    });
  }
  function upscale(canvas, factor) {
    var cv = document.createElement('canvas');
    cv.width = Math.round(canvas.width * factor); cv.height = Math.round(canvas.height * factor);
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, cv.width, cv.height);
    return cv;
  }

  /* ---------- Tesseract ---------- */
  var TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var worker = null, workerPromise = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if ([].some.call(document.scripts, function (s) { return s.src === src; })) return res();
      var s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = function () { rej(new Error('تعذّر تحميل مكتبة القراءة — اتأكد من النت')); };
      document.head.appendChild(s);
    });
  }
  function getWorker(onProgress) {
    if (workerPromise) return workerPromise;
    workerPromise = (async function () {
      await loadScript(TESS_URL);
      var w = await Tesseract.createWorker('ara', 1, {
        logger: function (m) {
          if (onProgress && m.status === 'recognizing text') onProgress(m.progress);
        }
      });
      worker = w;
      return w;
    })();
    return workerPromise;
  }
  async function ocr(canvas, psm) {
    var w = await getWorker();
    await w.setParameters({ tessedit_pageseg_mode: String(psm || 6), preserve_interword_spaces: '1' });
    var r = await w.recognize(canvas);
    return { text: r.data.text || '', lines: (r.data.lines || []).map(function (l) {
      return { text: l.text || '', conf: l.confidence || 0 };
    }) };
  }

  /* ---------- قراءة الاسم ---------- */
  var LABELS = /الاسم|الإسم|اسم|محل الميلاد|محل الإقامة|العنوان|الرقم القومي|تاريخ|الديانة|المهنة|الحالة الاجتماعية|الحالة الاجتماعيه|بطاقة|جمهورية|مصر العربية|تحقيق الشخصية|النوع|الجنسية|رقم المصنع/;
  var PLACES = /^(القاهرة|القاهره|الجيزة|الجيزه|الإسكندرية|الاسكندرية|المنصورة|المنصوره|طنطا|أسيوط|اسيوط|المنيا|الفيوم|بنها|شبين|دمنهور|الزقازيق|بورسعيد|السويس|الإسماعيلية|الاسماعيلية|أسوان|اسوان|الأقصر|الاقصر|قنا|سوهاج|دمياط|كفر الشيخ|مرسى مطروح|مطروح|العريش|الغردقة|الاقصر|الاسماعيلية|مصر)$/;
  function cleanName(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[^\u0621-\u064A\u0660-\u0669\u06F0-\u06F9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function goodName(t) {
    if (!t) return false;
    var words = t.split(' ').filter(Boolean);
    if (!words.length || words.length > 5) return false;
    if (LABELS.test(t)) return false;
    if (/[0-9٠-٩]/.test(t)) return false;
    if (t.replace(/\s/g, '').length < 6) return false;
    if (PLACES.test(t)) return false;
    return true;
  }
  function pickName(lines) {
    var cands = [];
    var labelAt = -1;
    for (var i = 0; i < lines.length; i++) {
      var raw = cleanName(lines[i].text);
      if (!raw) continue;
      if (labelAt < 0 && /^(الاسم|الإسم|الاسم الأول|باقي الاسم|باقى الاسم)$/.test(raw)) labelAt = i;
      if (!goodName(raw)) continue;
      cands.push({ text: raw, conf: lines[i].conf, i: i, words: raw.split(' ').filter(Boolean).length });
    }
    if (!cands.length) return '';
    // الاسم غالبًا السطر اللي بعد كلمة «الاسم»
    if (labelAt >= 0) {
      var after = cands.filter(function (c) { return c.i > labelAt && c.i <= labelAt + 3; });
      if (after.length) {
        var best = after.sort(function (a, b) { return (b.words * 10 + b.conf) - (a.words * 10 + a.conf); })[0];
        return best.text;
      }
    }
    cands.sort(function (a, b) {
      var sa = a.conf + a.words * 14 - a.i * 1.5;
      var sb = b.conf + b.words * 14 - b.i * 1.5;
      return sb - sa;
    });
    return cands[0].text;
  }

  /* ---------- الرقم القومي: الشبكة ---------- */
  var grid = $('nidGrid');
  for (var i = 0; i < 14; i++) {
    var inp = document.createElement('input');
    inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 1;
    inp.autocomplete = 'off'; inp.dataset.i = i;
    inp.addEventListener('input', onDigitInput);
    inp.addEventListener('keydown', onDigitKey);
    inp.addEventListener('focus', function () { this.select(); });
    grid.appendChild(inp);
  }
  function onDigitInput(e) {
    var el = e.target, v = NID.normDigits(el.value).replace(/[^0-9]/g, '');
    el.value = v.slice(0, 1);
    if (el.value) {
      var next = el.nextElementSibling;
      if (next) next.focus();
    }
    readGrid();
  }
  function onDigitKey(e) {
    if (e.key === 'Backspace' && !e.target.value) {
      var prev = e.target.previousElementSibling;
      if (prev) { prev.focus(); prev.value = ''; readGrid(); }
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      var sib = e.key === 'ArrowLeft' ? e.target.nextElementSibling : e.target.previousElementSibling;
      if (sib) { sib.focus(); e.preventDefault(); }
    }
  }
  function readGrid() {
    var v = '';
    for (var k = 0; k < 14; k++) v += grid.children[k].value || '';
    state.nid = v;
    renderDecode();
  }
  function setGrid(digits, conf) {
    state.conf = conf || [];
    for (var k = 0; k < 14; k++) {
      var el = grid.children[k];
      el.value = digits[k] || '';
      el.className = '';
      var c = state.conf[k];
      if (typeof c === 'number' && c < 45) el.classList.add('low');
    }
    readGrid();
  }

  /* ---------- فك الرقم وعرضه ---------- */
  function renderDecode() {
    var v = state.nid;
    var d = NID.decode(v);
    $('dBirth').textContent = d.birth ? (String(d.day).padStart(2, '0') + '/' + String(d.month).padStart(2, '0') + '/' + d.year) : '—';
    $('dAge').textContent = d.birth ? (NID.age(d.birth) + ' سنة') : '—';
    $('dGov').textContent = d.govName || '—';
    $('dSex').textContent = (v.length === 14) ? d.gender : '—';
    var chips = $('chips');
    chips.innerHTML = '';
    function chip(txt, ok) {
      var s = document.createElement('span');
      s.className = 'chip ' + (ok ? 'ok' : 'no');
      s.textContent = (ok ? '✓ ' : '✗ ') + txt;
      chips.appendChild(s);
    }
    if (v.length === 14) {
      chip('١٤ رقم', true);
      chip('القرن ' + (d.century === 2 ? '١٩٠٠' : '٢٠٠٠'), d.century === 2 || d.century === 3);
      chip('تاريخ ميلاد صحيح', !!d.birth);
      chip('محافظة معروفة', !!d.govName);
      var invalid = {};
      if (d.century !== 2 && d.century !== 3) invalid[0] = 1;
      if (!d.birth) { invalid[3] = 1; invalid[4] = 1; invalid[5] = 1; invalid[6] = 1; }
      if (!d.govName) { invalid[7] = 1; invalid[8] = 1; }
      for (var k = 0; k < 14; k++) {
        if (invalid[k]) grid.children[k].classList.add('bad');
      }
    } else if (v.length) {
      chip('ناقص ' + (14 - v.length) + ' رقم', false);
    }
    for (var j = 0; j < 14; j++) {
      if (!grid.children[j].value) grid.children[j].classList.remove('low', 'bad');
    }
  }

  /* ---------- نسخ ---------- */
  function copyValue(what) {
    if (what === 'name') return $('name').value.trim();
    if (what === 'nameEn') return $('nameEn').value.trim();
    if (what === 'addr') return $('addr').value.trim();
    if (what === 'nid') return (state.nid || '').replace(/[^0-9]/g, '');
    if (what === 'licNo') return $('licNo').value.trim();
    if (what === 'licExp') return isoFromAny($('licExp').value) || $('licExp').value.trim();
    return '';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.copy');
    if (!b) return;
    var val = copyValue(b.dataset.copy);
    copyText(val).then(function () { toast(b, true); }, function () { toast(b, false); });
  });

  /* ---------- الاسم بالإنجليزي ---------- */
  var enTouched = false;
  function syncEnglish() {
    var ar = $('name').value.trim();
    if (enTouched) return;
    $('nameEn').value = ar && window.TRANSLIT ? window.TRANSLIT.name(ar) : '';
  }
  $('name').addEventListener('input', syncEnglish);
  $('nameEn').addEventListener('input', function () { enTouched = true; });

  /* ---------- تواريخ ---------- */
  function normDigits(s) { return NID.normDigits(s); }
  function isoFromAny(s) {
    var t = normDigits(String(s || '')).replace(/[^\d\/\-\.\s]/g, ' ').trim();
    var m = /(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/.exec(t);
    if (m) {
      var y = +m[1], mo = +m[2], d = +m[3];
      if (mo > 12 && d <= 12) { var tmp = mo; mo = d; d = tmp; }
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    }
    m = /(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/.exec(t);
    if (m) {
      var d2 = +m[1], m2 = +m[2], y2 = +m[3];
      if (m2 > 12 && d2 <= 12) { var tm = m2; m2 = d2; d2 = tm; }
      if (m2 >= 1 && m2 <= 12 && d2 >= 1 && d2 <= 31) return y2 + '-' + String(m2).padStart(2, '0') + '-' + String(d2).padStart(2, '0');
    }
    return '';
  }
  function readable(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }
  function renderExpiry() {
    var iso = isoFromAny($('licExp').value);
    var line = $('licExpLine'), warn = $('licExpWarn');
    if (!iso) {
      line.textContent = $('licExp').value ? 'الصيغة مش مفهومة — اكتبها زي 2028/05/11' : '';
      line.className = 'msg w';
      warn.innerHTML = '';
      return;
    }
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var dt = new Date(iso + 'T00:00:00');
    var days = Math.round((dt - today) / 86400000);
    line.className = 'msg o';
    line.textContent = '📅 ' + readable(iso) + '  (' + iso + ')';
    if (days < 0) {
      warn.innerHTML = '<div class="warn e"><b>⚠ الرخصة منتهية!</b> تاريخ الانتهاء ' + readable(iso) + ' عدّى بـ ' + Math.abs(days) + ' يوم. راجع الرخصة قبل ما تسجّل المندوب.</div>';
      line.className = 'msg e';
    } else if (days < 60) {
      warn.innerHTML = '<div class="warn"><b>قربت تنتهي:</b> فاضل ' + days + ' يوم على انتهاء الرخصة.</div>';
    } else {
      warn.innerHTML = '<div class="msg mu">فاضل ' + days + ' يوم على الانتهاء.</div>';
    }
  }
  $('licExp').addEventListener('input', renderExpiry);

  /* ---------- اختيار الصور: كاميرا + معرض + سحب وإفلات + لصق ---------- */
  function wireSlot(cfg) {
    var drop = $(cfg.drop), file = $(cfg.file), prev = $(cfg.prev);
    var cam = cfg.cam ? $(cfg.cam) : null, pick = cfg.pick ? $(cfg.pick) : null;

    function take(f) {
      if (!f) return;
      if (!/^image\//.test(f.type || '')) {
        setMsg($(cfg.statusEl), 'الملف ده مش صورة.', 'e');
        return;
      }
      loadImage(f, 1800).then(function (r) {
        prev.src = r.url; prev.classList.remove('hidden');
        drop.classList.add('on');
        cfg.onPick(r.canvas);
      }, function (e) {
        setMsg($(cfg.statusEl), 'مش عارف أقرأ الصورة: ' + e.message, 'e');
      });
    }

    if (cam) cam.addEventListener('click', function (e) {
      e.stopPropagation();
      file.setAttribute('capture', 'environment');
      file.click();
    });
    if (pick) pick.addEventListener('click', function (e) {
      e.stopPropagation();
      file.removeAttribute('capture');
      file.click();
    });
    drop.addEventListener('click', function (e) {
      if (e.target === file) return;
      file.removeAttribute('capture');
      file.click();
    });
    file.addEventListener('change', function () {
      if (file.files && file.files[0]) take(file.files[0]);
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault(); e.stopPropagation();
        drop.classList.add('drag');
      });
    });
    ['dragleave', 'dragend'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('drag'); });
    });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); e.stopPropagation();
      drop.classList.remove('drag');
      var dt = e.dataTransfer;
      if (!dt) return;
      var f = dt.files && dt.files[0];
      if (!f) {
        setMsg($(cfg.statusEl), 'اسحب صورة من الجهاز، مش رابط.', 'w');
        return;
      }
      take(f);
    });
    return take;
  }

  var slotId = wireSlot({
    drop: 'dropId', file: 'fileId', prev: 'prevId', cam: 'camId', pick: 'pickId', statusEl: 'stId',
    onPick: function (canvas) { state.idCanvas = canvas; $('readId').disabled = false; readIdCard(); }
  });
  var slotBack = wireSlot({
    drop: 'dropBack', file: 'fileBack', prev: 'prevBack', cam: 'camBack', pick: 'pickBack', statusEl: 'stId',
    onPick: function (canvas) { state.backCanvas = canvas; readBack(); }
  });

  // لصق صورة من الكليبورد (سطح المكتب)
  document.addEventListener('paste', function (e) {
    if (!e.clipboardData) return;
    var items = e.clipboardData.items || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image') === 0) {
        var blob = items[i].getAsFile();
        if (blob) {
          e.preventDefault();
          slotId(blob);
          return;
        }
      }
    }
  });

  /* ---------- قراءة ظهر البطاقة: العنوان + مطابقة الرقم ---------- */
  var ADDRW = /شارع|عمارة|عماره|شقة|شقه|مدينة|مدينه|قسم|مركز|قرية|قريه|بلوك|برج|فيلا|ميدان|طريق|بجوار|امام|أمام|خلف|حي |حى |المعادي|المعادى|الهرم|زايد|اكتوبر|أكتوبر|التجمع|الرحاب|مدينتي|العبور|الشروق/;
  function cleanAddr(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[^\u0621-\u064A\u0660-\u0669\u06F0-\u06F9\s\-\/،,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function pickAddress(lines) {
    var cands = [];
    for (var i = 0; i < lines.length; i++) {
      var t = cleanAddr(lines[i].text);
      if (!t) continue;
      var words = t.split(' ').filter(Boolean);
      if (words.length < 2) continue;
      if (LABELS.test(t) && !ADDRW.test(t)) continue;
      var score = lines[i].conf * 0.4 + words.length * 6 + (ADDRW.test(t) ? 30 : 0) + (t.length > 20 ? 10 : 0);
      cands.push({ t: t, score: score, i: i });
    }
    if (!cands.length) return '';
    cands.sort(function (a, b) { return b.score - a.score; });
    var best = cands[0];
    var next = lines[best.i + 1] ? cleanAddr(lines[best.i + 1].text) : '';
    if (next && next.split(' ').length <= 4 && !LABELS.test(next) && ADDRW.test(next)) {
      return (best.t + ' ' + next).trim();
    }
    return best.t;
  }
  function readBack() {
    if (!state.backCanvas) return;
    var st = $('stId');
    setMsg(st, '<span class="spin"></span> بقرأ ظهر البطاقة (العنوان)…');
    (async function () {
      try {
        var big = upscale(state.backCanvas, Math.min(2, 1600 / Math.max(state.backCanvas.width, 1)));
        var out = await ocr(big, 6);
        var addr = pickAddress(out.lines);
        if (addr && !$('addr').value.trim()) {
          $('addr').value = addr;
          setMsg(st, 'العنوان من الظهر: <b>' + addr + '</b> — راجعه، ولو غلط صحّحه في خانة العنوان.', 'o');
        } else if (!addr) {
          setMsg(st, 'ما قدرتش أطلع العنوان من صورة الظهر — اكتبه بإيدك في خانة العنوان.', 'w');
        }
        var flat = NID.digitsOnly(out.text || '');
        var m = flat.match(/\d{14}/g) || [];
        // الأرقام الهندية على الظهر ما بتتقراش بـ Tesseract: نجرّب قارئ الأرقام بتاعنا
        var backNid = '';
        try {
          var rb = NID.recognize(state.backCanvas, { scales: [1, 2] });
          if (rb && rb.digits && rb.digits.length === 14 && rb.ok) backNid = rb.digits;
        } catch (e2) {}
        var same = 0;
        if (backNid && state.nid && state.nid.length === 14) {
          for (var k = 0; k < 14; k++) if (backNid[k] === state.nid[k]) same++;
        }

        if (backNid && state.nid && state.nid.length === 14 && same === 14) {
          setMsg(st, st.innerHTML + '<div class="msg o">رقم الظهر مطابق للوش ✓</div>');
        } else if (backNid && state.nid && state.nid.length === 14 && same >= 11) {
          // قراءتان متقاربتان = غالبًا نفس البطاقة، وواحدة منهم غلطت في كام رقم
          setMsg(st, st.innerHTML + '<div class="warn"><b>⚠ رقم الظهر مش مطابق تمامًا:</b> الظهر بيقول ' + backNid + ' والوش بيقول ' + state.nid + '. راجع الأرقام المختلفة من البطاقة. الرقم اللي في الخانات فوق جاي من الوش.</div>');
        } else if (!state.nid && backNid) {
          setMsg(st, st.innerHTML + '<div class="warn">الظهر فيه رقم مقروء: <b>' + backNid + '</b> — الوش هو اللي بيملا الخانات، فلو عايزه اكتبه فيها بنفسك.</div>');
        }
      } catch (e) {
        setMsg(st, 'قراءة الظهر ما اشتغلتش: ' + e.message, 'w');
      }
    })();
  }

  /* ---------- قراءة وش البطاقة ---------- */
  async function readIdCard() {
    if (!state.idCanvas) return;
    var st = $('stId');
    setMsg(st, '<span class="spin"></span> بقرأ الصورة على الجهاز… (أول مرة بيحمّل ملفات اللغة)');
    $('readId').disabled = true;

    // 1) الرقم القومي بالقارئ المخصص
    var res = null;
    try {
      res = NID.recognize(state.idCanvas, { scales: [1, 2] });
    } catch (e) { res = { ok: false, reason: 'خطأ: ' + e.message }; }

    if (res && res.digits) {
      var confs = (res.perDigit || []).map(function (p) { return p.conf; });
      setGrid(res.digits, confs);
      var weak = confs.filter(function (c) { return c < 45; }).length;
      setMsg(st, 'الرقم القومي اتقرأ: <b>' + res.digits + '</b>' +
        (res.ok ? ' ✓' : ' — فيه أرقام محتاجة مراجعة') +
        (weak ? ' <span class="w">(' + weak + ' خانة مش واثق فيها، معلّمة أصفر)</span>' : ''),
        res.ok && !weak ? 'o' : 'w');
    } else {
      setMsg(st, 'ما قدرتش أطلع الرقم القومي من الصورة' + (res && res.reason ? ' — ' + res.reason : '') + '. اكتبه في الخانات تحت، أو صوّر تاني من قريب وفي إضاءة أحسن.', 'w');
      setGrid('', []);
    }

    // 2) الاسم بـ Tesseract
    try {
      var big = upscale(state.idCanvas, Math.min(2, 1600 / Math.max(state.idCanvas.width, 1)));
      var out = await ocr(big, 6);
      $('raw').textContent = (out.text || '').slice(0, 1200);
      var nm = pickName(out.lines);
      if (nm && !$('name').value.trim()) {
        $('name').value = nm;
        syncEnglish();
        setMsg(st, st.innerHTML + '<div class="msg o">الاسم: <b>' + nm + '</b> — راجعه، ولو غلط صحّحه في الخانة.</div>');
      } else if (!nm) {
        setMsg(st, st.innerHTML + '<div class="msg w">الاسم ما اتقرأش بوضوح — اكتبه بإيدك.</div>');
      }
    } catch (e) {
      setMsg(st, st.innerHTML + '<div class="msg w">قراءة الاسم بالـ OCR ما اشتغلتش (' + e.message + '). اكتب الاسم بإيدك.</div>');
    }
    $('readId').disabled = false;
  }
  $('readId').addEventListener('click', readIdCard);

  /* ---------- قراءة الرخصة ---------- */
  function wireLic() {
    var setLic = function (which) {
      return function (canvas) {
        if (which === 'f') state.licF = canvas; else state.licB = canvas;
        $('readLic').disabled = !(state.licF || state.licB);
      };
    };
    wireSlot({ drop: 'dropLicF', file: 'fileLicF', prev: 'prevLicF', statusEl: 'stLic', onPick: setLic('f') });
    wireSlot({ drop: 'dropLicB', file: 'fileLicB', prev: 'prevLicB', statusEl: 'stLic', onPick: setLic('b') });
  }
  wireLic();

  $('readLic').addEventListener('click', async function () {
    var st = $('stLic');
    setMsg(st, '<span class="spin"></span> بقرأ الرخصة…');
    var texts = [];
    try {
      var srcs = [];
      if (state.licF) srcs.push(state.licF);
      if (state.licB) srcs.push(state.licB);
      for (var i = 0; i < srcs.length; i++) {
        var big = upscale(srcs[i], Math.min(2, 1600 / Math.max(srcs[i].width, 1)));
        var out = await ocr(big, 6);
        texts.push(out.text || '');
      }
    } catch (e) {
      setMsg(st, 'قراءة الرخصة ما اشتغلتش: ' + e.message, 'e');
      return;
    }
    var all = texts.join('\n');
    var flat = normDigits(all);

    // رقم الرخصة: أطول سلسلة أرقام معقولة (٥-١٢ رقم)
    var nums = flat.match(/\d{5,12}/g) || [];
    var licNo = '';
    if (nums.length) {
      var freq = {};
      nums.forEach(function (n) { freq[n] = (freq[n] || 0) + 1; });
      licNo = Object.keys(freq).sort(function (a, b) { return (freq[b] - freq[a]) || (b.length - a.length); })[0];
    }
    if (licNo && !$('licNo').value) $('licNo').value = licNo;

    // تاريخ الانتهاء: أقرب تاريخ في المستقبل، وإلا أكبر تاريخ
    var dates = [], m;
    var re = /(\d{1,4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,4})/g;
    while ((m = re.exec(flat))) {
      var iso = isoFromAny(m[0]);
      if (iso) dates.push(iso);
    }
    var today = new Date().toISOString().slice(0, 10);
    var future = dates.filter(function (d) { return d > today; }).sort();
    var pick = future[0] || dates.sort().reverse()[0] || '';
    if (pick && !$('licExp').value) { $('licExp').value = pick; renderExpiry(); }

    setMsg(st, (licNo ? 'رقم الرخصة: <b>' + licNo + '</b><br>' : 'رقم الرخصة ما اتقرأش.<br>') +
      (pick ? 'تاريخ الانتهاء: <b>' + readable(pick) + '</b>' : 'تاريخ الانتهاء ما اتقرأش.') +
      '<br><span class="mu">راجع الاتنين من الرخصة نفسها — الأرقام المطبوعة صغيرة.</span>', licNo || pick ? 'w' : 'e');
  });

  /* ---------- اللستة المحلية ---------- */
  var KEY = 'rabbit_drivers_v1';
  function getList() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function setList(a) { localStorage.setItem(KEY, JSON.stringify(a)); renderList(); }
  function renderList() {
    var list = getList(), box = $('list');
    box.innerHTML = '';
    if (!list.length) { box.innerHTML = '<div class="msg mu">لسه مفيش مناديب محفوظين.</div>'; return; }
    list.slice().reverse().forEach(function (d) {
      var el = document.createElement('div');
      el.className = 'item';
      var info = document.createElement('div');
      info.innerHTML = '<div class="n">' + (d.name || '(بدون اسم)') + '</div>' +
        (d.nameEn ? '<div class="s" style="direction:ltr;text-align:right">' + d.nameEn + '</div>' : '') +
        '<div class="s">' + (d.nid || '') + '</div>' +
        '<div class="s">' + (d.birth || '') + ' · ' + (d.gov || '') + (d.phone ? ' · ' + d.phone : '') + '</div>' +
        '<div class="s">' + new Date(d.at).toLocaleDateString('ar-EG') + '</div>';
      var del = document.createElement('button');
      del.textContent = 'حذف';
      del.onclick = function () {
        setList(getList().filter(function (x) { return x.id !== d.id; }));
      };
      el.appendChild(info); el.appendChild(del);
      box.appendChild(el);
    });
  }
  $('saveDriver').addEventListener('click', function () {
    var name = $('name').value.trim(), nid = state.nid || '';
    var d = NID.decode(nid);
    if (!name || nid.length !== 14) {
      setMsg($('listMsg'), 'محتاج الاسم و١٤ رقم قبل الحفظ.', 'e');
      return;
    }
    var list = getList();
    if (list.some(function (x) { return x.nid === nid; })) {
      setMsg($('listMsg'), 'المندوب ده محفوظ قبل كده.', 'w');
      return;
    }
    list.push({ id: Date.now() + '' + Math.random().toString(36).slice(2, 6), name: name, nameEn: $('nameEn').value.trim(), nid: nid,
      addr: $('addr').value.trim(),
      birth: d.birth || '', gov: d.govName || '', sex: d.gender || '', phone: $('phone').value.trim(),
      licNo: $('licNo').value.trim(), licExp: isoFromAny($('licExp').value) || '', at: new Date().toISOString() });
    setList(list);
    setMsg($('listMsg'), 'اتحفظ ✓', 'o');
  });
  $('exportCsv').addEventListener('click', function () {
    var list = getList();
    if (!list.length) { setMsg($('listMsg'), 'مفيش حاجة تتصدّر.', 'w'); return; }
    var head = ['الاسم', 'الاسم بالإنجليزي', 'الرقم القومي', 'العنوان', 'تاريخ الميلاد', 'المحافظة', 'النوع', 'الموبايل', 'رقم الرخصة', 'انتهاء الرخصة', 'تاريخ الإضافة'];
    var rows = list.map(function (d) {
      return [d.name, d.nameEn, d.nid, d.addr, d.birth, d.gov, d.sex, d.phone, d.licNo, d.licExp, (d.at || '').slice(0, 10)]
        .map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(',');
    });
    var csv = '\uFEFF' + head.join(',') + '\n' + rows.join('\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rabbit-drivers-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  });
  $('clearList').addEventListener('click', function () {
    if (!getList().length) return;
    if (confirm('متأكد تمسح كل اللستة؟')) { setList([]); setMsg($('listMsg'), 'اتمسحت.', 'o'); }
  });

  /* ---------- فورم Rabbit ---------- */
  function openForm() { window.open(FORM_URL, '_blank', 'noopener'); }
  $('openForm').addEventListener('click', openForm);
  $('barOpen').addEventListener('click', openForm);
  $('barCopy').addEventListener('click', function () {
    copyText((state.nid || '').replace(/[^0-9]/g, '')).then(function () { toast(this, true); }.bind(this), function () { toast(this, false); }.bind(this));
  });

  /* ---------- بداية ---------- */
  renderDecode();
  renderList();
  renderExpiry();
  $('resCard').classList.remove('hidden');
})();

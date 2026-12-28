/* nid.js — قراءة الرقم القومي (١٤ رقمًا هنديًا) من صورة بطاقة مصرية داخل المتصفح.
   الطريقة: مكوّنات متصلة ← سلسلة حروف متساوية المسافات ← ١٤ خانة ← مطابقة قوالب أرقام
   مرسومة بخطوط عربية ← حلّ نهائي بقواعد الرقم القومي (قرن + تاريخ صحيح + كود محافظة).
   NID.recognize(canvas|imageData) -> {ok, digits, decoded, perDigit, row, cells, ...} */
(function (global) {
  'use strict';

  var TW = 16, TH = 22;
  var TEMPLATES = (global.NID_TEMPLATES && global.NID_TEMPLATES.t) || [];

  var GOV = {
    '01': 'القاهرة', '02': 'الإسكندرية', '03': 'بورسعيد', '04': 'السويس',
    '11': 'دمياط', '12': 'الدقهلية', '13': 'الشرقية', '14': 'القليوبية',
    '15': 'كفر الشيخ', '16': 'الغربية', '17': 'المنوفية', '18': 'البحيرة',
    '19': 'الإسماعيلية', '21': 'الجيزة', '22': 'بني سويف', '23': 'الفيوم',
    '24': 'المنيا', '25': 'أسيوط', '26': 'سوهاج', '27': 'قنا', '28': 'أسوان',
    '29': 'الأقصر', '31': 'البحر الأحمر', '32': 'الوادي الجديد', '33': 'مطروح',
    '34': 'شمال سيناء', '35': 'جنوب سيناء', '88': 'خارج الجمهورية'
  };

  /* ---------- تطبيع ---------- */
  function normDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); });
  }
  function digitsOnly(s) { return normDigits(s).replace(/[^0-9]/g, ''); }
  function daysInMonth(y, m) {
    return [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] || 0;
  }
  function validDate(y, m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m); }

  function decode(nid) {
    var s = digitsOnly(nid);
    var out = { raw: s, ok: false, errors: [] };
    if (s.length !== 14) { out.errors.push('الرقم لازم يكون ١٤ رقمًا'); return out; }
    var c = +s[0], yy = +s.substr(1, 2), mm = +s.substr(3, 2), dd = +s.substr(5, 2);
    if (c !== 2 && c !== 3) out.errors.push('أول رقم (القرن) لازم ٢ أو ٣');
    var year = (c === 2 ? 1900 : 2000) + yy;
    var dateOk = validDate(year, mm, dd);
    if (!dateOk) out.errors.push('تاريخ الميلاد داخل الرقم غير صحيح');
    var gov = s.substr(7, 2), govName = GOV[gov] || '';
    if (!govName) out.errors.push('كود المحافظة غير معروف');
    out.century = c; out.year = year; out.month = mm; out.day = dd;
    out.birth = dateOk ? year + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0') : '';
    out.birthAr = dateOk ? String(dd) + '/' + String(mm) + '/' + String(year) : '';
    out.gov = gov; out.govName = govName;
    out.gender = (+s[12]) % 2 === 1 ? 'ذكر' : 'أنثى';
    out.ok = out.errors.length === 0;
    return out;
  }
  function age(birth) {
    if (!birth) return null;
    var b = new Date(birth + 'T00:00:00'), n = new Date();
    var a = n.getFullYear() - b.getFullYear(), m = n.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && n.getDate() < b.getDate())) a--;
    return a;
  }

  /* ---------- صورة ---------- */
  function toGray(src) {
    var w, h, data;
    if (src && src.data && src.width) { w = src.width; h = src.height; data = src.data; }
    else if (src && src.getContext) {
      w = src.width; h = src.height;
      data = src.getContext('2d').getImageData(0, 0, w, h).data;
    } else return null;
    var g = new Uint8Array(w * h);
    for (var i = 0, p = 0; i < g.length; i++, p += 4) {
      g[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) | 0;
    }
    return { g: g, w: w, h: h };
  }
  function otsu(g) {
    var hist = new Uint32Array(256), i, t;
    for (i = 0; i < g.length; i++) hist[g[i]]++;
    var total = g.length, sum = 0;
    for (t = 0; t < 256; t++) sum += t * hist[t];
    var sumB = 0, wB = 0, best = 128, bestVar = -1;
    for (t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      var wF = total - wB; if (!wF) break;
      sumB += t * hist[t];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var v = wB * wF * (mB - mF) * (mB - mF);
      if (v > bestVar) { bestVar = v; best = t; }
    }
    return best;
  }
  function components(g, w, h, thr) {
    var bin = new Uint8Array(w * h), i;
    for (i = 0; i < w * h; i++) bin[i] = g[i] < thr ? 1 : 0;
    var seen = new Uint8Array(w * h), stack = new Int32Array(w * h), comps = [];
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = y * w + x;
        if (!bin[idx] || seen[idx]) continue;
        var sp = 0, x0 = x, x1 = x, y0 = y, y1 = y, area = 0;
        stack[sp++] = idx; seen[idx] = 1;
        while (sp) {
          var p = stack[--sp], px = p % w, py = (p - px) / w;
          area++;
          if (px < x0) x0 = px; if (px > x1) x1 = px;
          if (py < y0) y0 = py; if (py > y1) y1 = py;
          for (var dy = -1; dy <= 1; dy++) {
            var ny = py + dy; if (ny < 0 || ny >= h) continue;
            for (var dx = -1; dx <= 1; dx++) {
              var nx = px + dx; if (nx < 0 || nx >= w) continue;
              var ni = ny * w + nx;
              if (bin[ni] && !seen[ni]) { seen[ni] = 1; stack[sp++] = ni; }
            }
          }
        }
        comps.push({ x0: x0, y0: y0, x1: x1, y1: y1, w: x1 - x0 + 1, h: y1 - y0 + 1, area: area, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
      }
    }
    return comps;
  }
  function median(a) {
    if (!a.length) return 0;
    var b = a.slice().sort(function (p, q) { return p - q; });
    return b[b.length >> 1];
  }

  /* ---------- سطور ---------- */
  function textRows(comps, w, h) {
    var cand = comps.filter(function (c) {
      return c.h >= Math.max(5, h * 0.008) && c.h <= h * 0.35 && c.w >= 2 && c.w <= c.h * 4.5 && c.area >= 8;
    });
    cand.sort(function (a, b) { return a.cy - b.cy; });
    var rows = [];
    cand.forEach(function (c) {
      for (var i = 0; i < rows.length; i++) {
        var b = rows[i];
        var ov = Math.min(b.y1, c.y1) - Math.max(b.y0, c.y0);
        if (ov > 0.5 * Math.min(b.y1 - b.y0, c.h)) {
          b.items.push(c);
          b.y0 = Math.min(b.y0, c.y0); b.y1 = Math.max(b.y1, c.y1);
          return;
        }
      }
      rows.push({ items: [c], y0: c.y0, y1: c.y1 });
    });
    return rows;
  }
  /* يقسّم عناصر السطر إلى سلاسل متساوية المسافات */
  function chains(items) {
    items = items.slice().sort(function (a, b) { return a.cx - b.cx; });
    if (items.length < 6) return [];
    var gaps = [];
    for (var i = 1; i < items.length; i++) gaps.push(items[i].cx - items[i - 1].cx);
    var med = median(gaps) || 1;
    var out = [], cur = [items[0]];
    for (i = 1; i < items.length; i++) {
      var g = items[i].cx - items[i - 1].cx;
      if (g > med * 1.75 || g < med * 0.4) { out.push(cur); cur = [items[i]]; }
      else cur.push(items[i]);
    }
    out.push(cur);
    return out.filter(function (s) { return s.length >= 8; });
  }

  /* سلسلة ← خانات (بعد تقسيم الحروف الملتصقة) */
  function cellsOf(chain, row) {
    var cs = chain.slice().sort(function (a, b) { return a.cx - b.cx; });
    var gaps = [];
    for (var i = 1; i < cs.length; i++) gaps.push(cs[i].cx - cs[i - 1].cx);
    var pitch = median(gaps);
    if (!pitch) pitch = median(cs.map(function (c) { return c.w; })) * 1.3;
    if (!pitch) return null;
    var cells = [];
    cs.forEach(function (c) {
      var k = Math.max(1, Math.round(c.w / pitch));
      if (k >= 2 && c.w > pitch * 1.45) {
        var step = c.w / k;
        for (var j = 0; j < k; j++) {
          var x0 = Math.round(c.x0 + j * step), x1 = Math.round(c.x0 + (j + 1) * step) - 1;
          cells.push({ x0: x0, x1: x1, cx: (x0 + x1) / 2, w: x1 - x0 + 1, h: c.h });
        }
      } else {
        cells.push({ x0: c.x0, x1: c.x1, cx: c.cx, w: c.w, h: c.h });
      }
    });
    return { cells: cells, pitch: pitch, row: row };
  }
  /* كثافة الحبر أفقيًا لشريط */
  function profileOf(g, w, x0, x1, y0, y1) {
    var p = new Float32Array(x1 - x0 + 1);
    for (var x = x0; x <= x1; x++) {
      var s = 0;
      for (var y = y0; y <= y1; y++) s += 255 - g[y * w + x];
      p[x - x0] = s;
    }
    return p;
  }
  /* تقسيم نطاق السلسلة إلى ١٤ خانة، مع ضبط الحدود على أقل نقطة حبر */
  function cellsFromRange(g, w, x0, x1, y0, y1, n) {
    n = n || 14;
    var p = profileOf(g, w, x0, x1, y0, y1);
    var W = x1 - x0 + 1;
    var pitch = W / (n - 0.22);
    var b = [x0];
    for (var i = 1; i < n; i++) {
      var ideal = x0 + i * pitch - pitch * 0.11;
      var lo = Math.max(b[b.length - 1] + 1, Math.round(ideal - pitch * 0.30));
      var hi = Math.min(x1 - 1, Math.round(ideal + pitch * 0.30));
      var bestX = Math.round(ideal), bestV = Infinity;
      for (var x = lo; x <= hi; x++) {
        var v = p[x - x0];
        if (v < bestV) { bestV = v; bestX = x; }
      }
      b.push(bestX);
    }
    b.push(x1 + 1);
    var cells = [];
    for (i = 0; i < n; i++) {
      var cx0 = b[i], cx1 = b[i + 1] - 1;
      if (cx1 <= cx0) return null;
      cells.push({ x0: cx0, x1: cx1, cx: (cx0 + cx1) / 2, w: cx1 - cx0 + 1 });
    }
    return { cells: cells, pitch: pitch };
  }
  /* اختيار ١٤ خانة متساوية المسافات */
  function pick14(cells, pitch) {
    if (cells.length < 12) return null;
    if (cells.length === 14) return cells;
    var best = null;
    for (var s = 0; s + 14 <= cells.length; s++) {
      var win = cells.slice(s, s + 14);
      var res = 0;
      for (var i = 1; i < 14; i++) {
        var g = win[i].cx - win[i - 1].cx;
        res += Math.abs(g - pitch) / pitch;
      }
      if (!best || res < best.res) best = { win: win, res: res };
    }
    if (!best) return null;
    if (best.res / 13 > 0.30) return null;   // غير منتظم: ليس سطر أرقام
    return best.win;
  }

  /* ---------- شعاع الخانة ---------- */
  function cellVector(g, w, x0, x1, y0, y1, thr, strict) {
    // حد الحبر: أوتسو على الخانة نفسها (أدق من العتبة العامة في الصور)
    if (!strict) {
      var lt = localThreshold(g, w, x0, x1, y0, y1);
      if (lt && lt > 20 && lt < 240) thr = Math.min(thr, lt);
    } else {
      // عتبة متشددة: بين أحلك نقطة ووسيط الخانة
      var vals = [];
      for (var yy = y0; yy <= y1; yy += 1) for (var xx = x0; xx <= x1; xx += 1) vals.push(g[yy * w + xx]);
      vals.sort(function (a, b) { return a - b; });
      var p10 = vals[Math.floor(vals.length * 0.02)] || 0, p50 = vals[Math.floor(vals.length * 0.5)] || 255;
      thr = p10 + (p50 - p10) * 0.45;
    }
    var minX = x1, maxX = x0, minY = y1, maxY = y0, any = false;
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        if (g[y * w + x] < thr) {
          any = true;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (!any) return null;
    var bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (bw < 2 || bh < 3) return null;
    var scale = Math.min((TW - 2) / bw, (TH - 2) / bh);
    var nw = Math.max(1, Math.round(bw * scale)), nh = Math.max(1, Math.round(bh * scale));
    var ox = Math.floor((TW - nw) / 2), oy = Math.floor((TH - nh) / 2);
    var v = new Float32Array(TW * TH);
    for (var ty = 0; ty < nh; ty++) {
      var sy0 = minY + Math.floor(ty * bh / nh), sy1 = Math.max(sy0 + 1, minY + Math.floor((ty + 1) * bh / nh));
      for (var tx = 0; tx < nw; tx++) {
        var sx0 = minX + Math.floor(tx * bw / nw), sx1 = Math.max(sx0 + 1, minX + Math.floor((tx + 1) * bw / nw));
        var sum = 0, n = 0;
        for (var sy = sy0; sy < sy1; sy++) for (var sx = sx0; sx < sx1; sx++) { sum += 255 - g[sy * w + sx]; n++; }
        v[(oy + ty) * TW + ox + tx] = n ? sum / n : 0;
      }
    }
    var mean = 0, i;
    for (i = 0; i < v.length; i++) mean += v[i];
    mean /= v.length;
    var nrm = 0;
    for (i = 0; i < v.length; i++) { v[i] -= mean; nrm += v[i] * v[i]; }
    nrm = Math.sqrt(nrm) || 1;
    for (i = 0; i < v.length; i++) v[i] /= nrm;
    return { v: v, ar: bw / bh, w: bw, h: bh, box: { x: minX, y: minY, w: bw, h: bh } };
  }

  var NET = null;
  function net() {
    if (NET) return NET;
    var raw = global.NID_NET;
    if (!raw) return null;
    function dec(b64) {
      var bin = atob(b64), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Int8Array(u.buffer);
    }
    NET = {
      w: raw.w, h: raw.h, dh: raw.dh,
      W1: dec(raw.W1), s1: raw.s1,
      b1: raw.b1,
      W2: dec(raw.W2), s2: raw.s2,
      b2: raw.b2
    };
    return NET;
  }
  /* درجات الأرقام من الشبكة العصبية الصغيرة */
  function scoresOf(vec) {
    var n = net(), out = new Float32Array(10);
    if (!n) return out;
    var din = n.w * n.h, dh = n.dh, j, i, s;
    var h = new Float32Array(dh);
    for (j = 0; j < dh; j++) {
      s = n.b1[j];
      for (i = 0; i < din; i++) s += vec[i] * n.W1[i * dh + j] * n.s1;
      h[j] = s > 0 ? s : 0;
    }
    var max = -1e9;
    for (j = 0; j < 10; j++) {
      s = n.b2[j];
      for (i = 0; i < dh; i++) s += h[i] * n.W2[i * 10 + j] * n.s2;
      out[j] = s;
      if (s > max) max = s;
    }
    var sum = 0;
    for (j = 0; j < 10; j++) { out[j] = Math.exp(out[j] - max); sum += out[j]; }
    for (j = 0; j < 10; j++) out[j] /= sum;
    return out;
  }

  /* ---------- حلّ القيود ---------- */
  function solve(scoresByCluster, clusterOfPos) {
    var order = [];
    for (var i = 0; i < 14; i++) if (order.indexOf(clusterOfPos[i]) < 0) order.push(clusterOfPos[i]);
    var assign = {}, best = null;
    function prefixOk(len) {
      var s = '';
      for (var i = 0; i < len; i++) {
        var d = assign[clusterOfPos[i]];
        if (d === undefined) return true;
        s += d;
      }
      if (len >= 1 && s[0] !== '2' && s[0] !== '3') return false;
      if (len >= 3) {
        var cc = +s[0], yy = +s.substr(1, 2);
        var yr = (cc === 2 ? 1900 : 2000) + yy;
        if (yr < 1900 || yr > 2035) return false;
      }
      if (len >= 5) { var mm = +s.substr(3, 2); if (mm < 1 || mm > 12) return false; }
      if (len >= 7) {
        var c2 = +s[0], y2 = (c2 === 2 ? 1900 : 2000) + +s.substr(1, 2);
        if (!validDate(y2, +s.substr(3, 2), +s.substr(5, 2))) return false;
      }
      if (len >= 9 && !GOV[s.substr(7, 2)]) return false;
      return true;
    }
    function dfs(oi, total) {
      if (oi === order.length) {
        var arr = [];
        for (var i = 0; i < 14; i++) arr.push(assign[clusterOfPos[i]]);
        if (!best || total > best.total) best = { total: total, digits: arr.join('') };
        return;
      }
      var c = order[oi], sc = scoresByCluster[c];
      var cands = [];
      for (var d = 0; d < 10; d++) cands.push({ d: String(d), s: sc[d] });
      cands.sort(function (a, b) { return b.s - a.s; });
      cands = cands.slice(0, 4);
      for (var k = 0; k < cands.length; k++) {
        assign[c] = cands[k].d;
        var done = 0;
        for (var i = 0; i < 14; i++) { if (assign[clusterOfPos[i]] === undefined) break; done++; }
        if (prefixOk(done)) dfs(oi + 1, total + cands[k].s);
        delete assign[c];
      }
    }
    dfs(0, 0);
    return best;
  }

  /* ---------- تقييم فرضية واحدة ---------- */
  function localThreshold(g, w, x0, x1, y0, y1) {
    var hist = new Uint32Array(256), n = 0;
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) { hist[g[y * w + x]]++; n++; }
    var total = n, sum = 0, t;
    for (t = 0; t < 256; t++) sum += t * hist[t];
    var sumB = 0, wB = 0, best = 128, bestVar = -1;
    for (t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      var wF = total - wB; if (!wF) break;
      sumB += t * hist[t];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var v = wB * wF * (mB - mF) * (mB - mF);
      if (v > bestVar) { bestVar = v; best = t; }
    }
    return best;
  }
  function evalHypothesis(g, w, h, cells, y0, y1, thr) {
    thr = localThreshold(g, w, cells[0].x0, cells[13].x1, y0, y1) || thr;
    var vecs = [], scores = [];
    var SHIFTS = [0, -2, 2, -4, 4];
    var boxes = [];
    for (var i = 0; i < 14; i++) {
      var bestV = null, bestS = null, bestTop = -9, bestBox = null;
      for (var si = 0; si < SHIFTS.length; si++) {
        var d = SHIFTS[si];
        var x0 = Math.max(0, cells[i].x0 + d), x1 = Math.min(w - 1, cells[i].x1 + d);
        if (x1 <= x0) continue;
        var cv = cellVector(g, w, x0, x1, y0, y1, thr);
        if (!cv) continue;
        var sc = scoresOf(cv.v);
        var top = -9;
        for (var k = 0; k < 10; k++) if (sc[k] > top) top = sc[k];
        if (top > bestTop) { bestTop = top; bestV = cv; bestS = sc; bestBox = cv.box; }
      }
      if (!bestV) return null;
      vecs.push(bestV);
      scores.push(bestS);
      boxes.push(bestBox);
    }
    // تصحيح الخانات اللي التقطت حبرًا زايد (خلفية/ظل)
    var hs = boxes.map(function (b) { return b.h; });
    var medH = median(hs);
    for (i = 0; i < 14; i++) {
      if (boxes[i].h > medH * 1.6 || boxes[i].h < medH * 0.45) {
        var cv2 = cellVector(g, w, Math.max(0, cells[i].x0), Math.min(w - 1, cells[i].x1), y0, y1, thr, true);
        if (cv2) {
          var sc2 = scoresOf(cv2.v);
          var top2 = -9;
          for (var k2 = 0; k2 < 10; k2++) if (sc2[k2] > top2) top2 = sc2[k2];
          var curTop = -9;
          for (k2 = 0; k2 < 10; k2++) if (scores[i][k2] > curTop) curTop = scores[i][k2];
          if (top2 > curTop) { vecs[i] = cv2; scores[i] = sc2; boxes[i] = cv2.box; }
        }
      }
    }
    var parent = vecs.map(function (_, k) { return k; });
    function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
    for (var a = 0; a < 14; a++) {
      for (var b = a + 1; b < 14; b++) {
        var dot = 0;
        for (var k = 0; k < vecs[a].v.length; k++) dot += vecs[a].v[k] * vecs[b].v[k];
        if (dot > 0.90) { var ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }
      }
    }
    var ids = {}, clusterOfPos = [], nC = 0;
    for (a = 0; a < 14; a++) {
      var r = find(a);
      if (ids[r] === undefined) ids[r] = nC++;
      clusterOfPos.push(ids[r]);
    }
    var counts = new Array(nC).fill(0);
    clusterOfPos.forEach(function (c) { counts[c]++; });
    var sc = [];
    for (var c = 0; c < nC; c++) sc.push(new Float32Array(10));
    for (a = 0; a < 14; a++) for (var d = 0; d < 10; d++) sc[clusterOfPos[a]][d] += scores[a][d] / counts[clusterOfPos[a]];
    var sol = solve(sc, clusterOfPos);
    if (!sol) {
      // لا يوجد تعيين يحقق القواعد: خذ الأفضل لكل خانة واتركه للمستخدم يصححه
      var arr = [];
      for (a = 0; a < 14; a++) {
        var bi = 0, bv = -9;
        for (var dd = 0; dd < 10; dd++) if (scores[a][dd] > bv) { bv = scores[a][dd]; bi = dd; }
        arr.push(bi);
      }
      sol = { total: -99, digits: arr.join('') };
    }
    var dec = decode(sol.digits);
    var raw = 0, margin = 0;
    for (a = 0; a < 14; a++) {
      var sv = Array.from(scores[a]).sort(function (x, y) { return y - x; });
      raw += sv[0];
      margin += (sv[0] - sv[1]);
    }
    return { digits: sol.digits, decoded: dec, score: sol.total, rawScore: raw / 14, margin: margin / 14,
      clusterOfPos: clusterOfPos, scores: scores, cells: cells, y0: y0, y1: y1, ok: !!dec.ok };
  }

  /* ---------- القراءة ---------- */
  function rescale(gray, factor) {
    if (factor === 1) return gray;
    var g = gray.g, w = gray.w, h = gray.h;
    var nw = Math.round(w * factor), nh = Math.round(h * factor);
    var ng = new Uint8Array(nw * nh);
    for (var y = 0; y < nh; y++) {
      var sy = Math.min(h - 1, Math.floor(y / factor));
      for (var x = 0; x < nw; x++) {
        ng[y * nw + x] = g[sy * w + Math.min(w - 1, Math.floor(x / factor))];
      }
    }
    return { g: ng, w: nw, h: nh };
  }

  function recognize(src, opts) {
    opts = opts || {};
    var img = toGray(src);
    if (!img) return { ok: false, reason: 'لا صورة' };
    // حجم معقول للتحليل
    var base = img;
    if (base.w > 1500) base = rescale(base, 1500 / base.w);
    var scales = opts.scales || [1, 2];
    var all = [];
    var reasons = [];
    scales.forEach(function (sc) {
      var gray = rescale(base, sc);
      if (gray.w > 3000) return;
      var res = analyze(gray);
      if (res.error) { reasons.push(res.error); return; }
      res.results.forEach(function (r) { r.scale = sc; });
      all = all.concat(res.results);
    });
    if (!all.length) return { ok: false, reason: reasons[0] || 'لم أجد سطر الرقم القومي في الصورة' };

    all.sort(function (a, b) {
      var pa = a.rawScore + (a.ok ? 0.02 : 0) + 0.06 * Math.min(1, a.pitch / (0.03 * a.imgH));
      var pb = b.rawScore + (b.ok ? 0.02 : 0) + 0.06 * Math.min(1, b.pitch / (0.03 * b.imgH));
      if (Math.abs(pa - pb) > 0.005) return pb - pa;
      if (Math.abs(a.margin - b.margin) > 0.01) return b.margin - a.margin;
      return b.score - a.score;
    });
    var R = all[0];
    var perDigit = [];
    for (var i = 0; i < 14; i++) {
      var sv = Array.from(R.scores[i]).map(function (v, k) { return { d: k, v: v }; }).sort(function (a, b) { return b.v - a.v; });
      perDigit.push({
        digit: +R.digits[i],
        conf: Math.round(Math.max(0, Math.min(1, (sv[0].v - sv[1].v) / 0.30)) * 100),
        top: sv.slice(0, 3).map(function (x) { return x.d; })
      });
    }
    var k = R.scale;
    return {
      ok: R.ok, digits: R.digits, decoded: R.decoded, perDigit: perDigit,
      row: { y0: R.y0 / k, y1: R.y1 / k, x0: R.cells[0].x0 / k, x1: R.cells[13].x1 / k },
      cells: R.cells.map(function (c) { return { x0: c.x0 / k, x1: c.x1 / k }; }),
      image: { w: base.w, h: base.h }, rawScore: R.rawScore, margin: R.margin, scale: k,
      alternatives: all.slice(1, 4).map(function (r) { return r.digits; })
    };
  }

  /* تحليل على صورة رمادية واحدة */
  function analyze(gray) {
    var g = gray.g, w = gray.w, h = gray.h;
    var thr = otsu(g);
    var comps = components(g, w, h, thr);
    if (!comps.length) return { error: 'لم أجد أي حروف في الصورة' };
    var rows = textRows(comps, w, h);

    var hyps = [];
    rows.forEach(function (row) {
      var chs = chains(row.items);
      chs.forEach(function (ch) {
        // سطر الرقم القومي = ١٤ حرفًا متجاورًا (١٠–١٨ يسمح بحرف ملتصق أو منقسم)
        if (ch.length < 10 || ch.length > 18) return;
        var pad = 2;
        var cy0 = Math.min.apply(null, ch.map(function (c) { return c.y0; }));
        var cy1 = Math.max.apply(null, ch.map(function (c) { return c.y1; }));
        var y0 = Math.max(0, cy0 - pad), y1 = Math.min(h - 1, cy1 + pad);
        if (y1 - y0 < 8) return;
        var rx0 = Math.min.apply(null, ch.map(function (c) { return c.x0; }));
        var rx1 = Math.max.apply(null, ch.map(function (c) { return c.x1; }));
        var cr = cellsFromRange(g, w, rx0, rx1, y0, y1, 14);
        if (cr && cr.pitch >= Math.max(5, h * 0.006)) hyps.push({ cells: cr.cells, y0: y0, y1: y1, pitch: cr.pitch, row: row, kind: 'range' });
        var ci = cellsOf(ch, row);
        if (ci && ci.pitch >= Math.max(5, h * 0.006)) {
          var win = pick14(ci.cells, ci.pitch);
          if (win && win.length === 14) hyps.push({ cells: win, y0: y0, y1: y1, pitch: ci.pitch, row: row, kind: 'comps' });
        }
      });
    });
    if (!hyps.length) return { error: 'لم أجد سطر الرقم القومي في الصورة' };

    hyps.forEach(function (hh) {
      hh.pri = hh.pitch / h + (hh.y0 / h) * 0.35 + (hh.kind === 'comps' ? 0.04 : 0);
    });
    hyps.sort(function (a, b) { return b.pri - a.pri; });
    if (hyps.length > 6) hyps = hyps.slice(0, 6);

    var results = [];
    hyps.forEach(function (hh) {
      var r = evalHypothesis(g, w, h, hh.cells, hh.y0, hh.y1, thr);
      if (r) { r.imgH = h; results.push(r); }
    });
    return { results: results };
  }

  function cropCanvas(src, box, pad) {
    pad = pad == null ? 6 : pad;
    var img = toGray(src), g = img.g, w = img.w, h = img.h;
    var x0 = Math.max(0, Math.round(box.x0 - pad)), y0 = Math.max(0, Math.round(box.y0 - pad));
    var x1 = Math.min(w - 1, Math.round(box.x1 + pad)), y1 = Math.min(h - 1, Math.round(box.y1 + pad));
    var cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    var cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    var ctx = cv.getContext('2d'), id = ctx.createImageData(cw, ch);
    for (var y = 0; y < ch; y++) {
      for (var x = 0; x < cw; x++) {
        var v = g[(y0 + y) * w + (x0 + x)], q = (y * cw + x) * 4;
        id.data[q] = id.data[q + 1] = id.data[q + 2] = v; id.data[q + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
    return cv;
  }

  global.NID = {
    recognize: recognize, decode: decode, normDigits: normDigits, digitsOnly: digitsOnly,
    age: age, GOV: GOV, cropCanvas: cropCanvas,
    _internal: { toGray: toGray, otsu: otsu, components: components, textRows: textRows, chains: chains, cellsOf: cellsOf, pick14: pick14, cellVector: cellVector, scoresOf: scoresOf }
  };
})(typeof window !== 'undefined' ? window : globalThis);

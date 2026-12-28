/* translit.js — تحويل الاسم العربي لاسم لاتيني (بأسلوب المصريين) لكلمة كلمة،
   بقاموس للأسماء الشائعة + خريطة حروف لما مش في القاموس. النتيجة قابلة للتعديل. */
(function (global) {
  'use strict';

  var D = {
    // أسماء رجال
    'محمد': 'Mohamed', 'أحمد': 'Ahmed', 'احمد': 'Ahmed', 'محمود': 'Mahmoud', 'مصطفى': 'Mostafa', 'مصطفي': 'Mostafa',
    'علي': 'Ali', 'على': 'Ali', 'حسن': 'Hassan', 'حسين': 'Hussein', 'إبراهيم': 'Ibrahim', 'ابراهيم': 'Ibrahim',
    'يوسف': 'Youssef', 'سيد': 'Sayed', 'سعيد': 'Saeed', 'طارق': 'Tarek', 'خالد': 'Khaled', 'وليد': 'Walid',
    'أشرف': 'Ashraf', 'هشام': 'Hesham', 'ياسر': 'Yasser', 'عمرو': 'Amr', 'عمر': 'Omar', 'كريم': 'Karim',
    'سامي': 'Samy', 'سمير': 'Samir', 'ناصر': 'Nasser', 'فتحي': 'Fathy', 'رضا': 'Reda', 'شريف': 'Sherif',
    'عادل': 'Adel', 'عاطف': 'Atef', 'مجدي': 'Magdy', 'رمضان': 'Ramadan', 'صلاح': 'Salah', 'سالم': 'Salem',
    'جمال': 'Gamal', 'كمال': 'Kamal', 'أنور': 'Anwar', 'أيمن': 'Ayman', 'إيهاب': 'Ehab', 'تامر': 'Tamer',
    'ثروت': 'Tharwat', 'جابر': 'Gaber', 'حاتم': 'Hatem', 'حمدي': 'Hamdy', 'رأفت': 'Raafat', 'سعد': 'Saad',
    'شعبان': 'Shaaban', 'صابر': 'Saber', 'عصام': 'Essam', 'علاء': 'Alaa', 'عماد': 'Emad', 'فؤاد': 'Fouad',
    'ماهر': 'Maher', 'مختار': 'Mokhtar', 'منصور': 'Mansour', 'نبيل': 'Nabil', 'نصر': 'Nassar', 'هاني': 'Hany',
    'يحيى': 'Yahia', 'يسري': 'Yousry', 'أسامة': 'Osama', 'إسماعيل': 'Ismail', 'بدر': 'Badr', 'بشير': 'Bashir',
    'جلال': 'Galal', 'حمزة': 'Hamza', 'رامي': 'Rami', 'زياد': 'Ziad', 'سليم': 'Selim', 'سيف': 'Seif',
    'شادي': 'Shady', 'صبري': 'Sabry', 'طلعت': 'Talaat', 'فادي': 'Fady', 'كامل': 'Kamel', 'لطفي': 'Lotfy',
    'مؤمن': 'Momen', 'ماجد': 'Maged', 'محسن': 'Mohsen', 'مراد': 'Morad', 'مسعود': 'Masoud', 'نادر': 'Nader',
    'وسام': 'Wessam', 'أمين': 'Amin', 'امين': 'Amin', 'عثمان': 'Osman', 'سليمان': 'Soliman', 'رضوان': 'Radwan',
    'عبدالله': 'Abdullah', 'عبدالرحمن': 'Abdelrahman', 'عبدالعظيم': 'Abdelazim', 'عبدالعزيز': 'Abdelaziz',
    'عبدالفتاح': 'Abdelfattah', 'عبدالمنعم': 'Abdelmoneim', 'عبدالسلام': 'Abdelsalam', 'عبدالغني': 'Abdelghany',
    'عبدالهادي': 'Abdelhady', 'عبدالمجيد': 'Abdelmaged', 'عبدالستار': 'Abdelstar',
    // أسماء نساء
    'فاطمة': 'Fatma', 'فاطمه': 'Fatma', 'هدى': 'Hoda', 'ياسمين': 'Yasmine', 'منى': 'Mona', 'سارة': 'Sara',
    'نور': 'Noor', 'إيمان': 'Eman', 'أمل': 'Amal', 'هالة': 'Hala', 'دينا': 'Dina', 'رانيا': 'Rania',
    'شيماء': 'Shaimaa', 'عبير': 'Abeer', 'نادية': 'Nadia', 'سعاد': 'Soad', 'ليلى': 'Layla', 'مريم': 'Mariam',
    'آية': 'Aya', 'إسراء': 'Israa', 'هبة': 'Heba', 'سلمى': 'Salma', 'مي': 'Mai', 'نهى': 'Noha', 'رشا': 'Rasha',
    'غادة': 'Ghada', 'وفاء': 'Wafaa', 'زينب': 'Zeinab', 'سمر': 'Samar', 'رحاب': 'Rehab', 'أميرة': 'Amira',
    'شيرين': 'Shereen', 'نرمين': 'Nermin', 'هند': 'Hend', 'عزة': 'Azza', 'سناء': 'Sanaa', 'نجلاء': 'Naglaa',
    'سلوى': 'Salwa', 'سماح': 'Samah', 'إلهام': 'Elham', 'ابتسام': 'Ebtesam', 'حنان': 'Hanan', 'سمية': 'Somaya',
    // عائلات وألقاب شائعة
    'السيد': 'Elsayed', 'الديب': 'Eldeeb', 'الشريف': 'Elsharif', 'الشرقاوي': 'Elsharkawy', 'الجندي': 'Elgundy',
    'المصري': 'Elmasry', 'النجار': 'Elnaggar', 'الحداد': 'Elhaddad', 'الطحاوي': 'Eltahawy', 'عبد': 'Abdel',
    'الرحمن': 'Rahman', 'الرحيم': 'Raheem', 'العظيم': 'Azim', 'الله': 'Allah', 'الدين': 'Eldin',
    'عرابي': 'Orabi', 'عبدالعال': 'Abdelal', 'فرج': 'Farag', 'شلبي': 'Shalaby', 'سويلم': 'Swelam',
    'غانم': 'Ghanem', 'عوض': 'Awad', 'بركات': 'Barakat', 'زكي': 'Zaki', 'شاكر': 'Shaker', 'بدوي': 'Badawy'
  };

  var CH = {
    'ا': 'a', 'أ': 'a', 'إ': 'e', 'آ': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'g', 'ح': 'h', 'خ': 'kh',
    'د': 'd', 'ذ': 'z', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z',
    'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w',
    'ي': 'y', 'ى': 'a', 'ة': 'a', 'ء': '', 'ئ': 'e', 'ؤ': 'o'
  };

  function strip(s) {
    return String(s || '').replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/\s+/g, ' ').trim();
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  function fallbackWord(w) {
    var out = '', i;
    var s = w.replace(/^ال/, 'el');
    for (i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === 'و' && i === s.length - 1) { out += 'o'; continue; }
      if (ch === 'ي' && i === s.length - 1) { out += 'i'; continue; }
      if (CH[ch] !== undefined) out += CH[ch];
      else out += ch;
    }
    out = out.replace(/([a-z])\1+/g, '$1$1');
    return cap(out);
  }

  function word(w) {
    if (D[w]) return D[w];
    var bare = w.replace(/^ال/, '');
    if (D[bare]) return 'El' + D[bare];
    return fallbackWord(w);
  }

  function translit(arabicName) {
    var s = strip(arabicName);
    if (!s) return '';
    var parts = s.split(' ').filter(Boolean);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i], next = parts[i + 1] || '';
      // عبد + الاسم التالي
      if ((w === 'عبد' || w === 'عبدال') && next) {
        var nx = next.replace(/^ال/, '');
        var t = D[next] || D[nx] || fallbackWord(nx);
        if (next === 'الله') out.push('Abdullah');
        else out.push('Abdel' + t.toLowerCase());
        i++;
        continue;
      }
      // عبدالله ونحوها مكتوبة موصولة
      if (/^عبدال/.test(w) && !D[w]) {
        var rest = w.slice(5);
        var tt = D[rest] || D['ال' + rest] || fallbackWord(rest);
        out.push(rest === 'له' || w === 'عبدالله' ? 'Abdullah' : 'Abdel' + tt.toLowerCase());
        continue;
      }
      // أبو + الاسم التالي
      if ((w === 'أبو' || w === 'ابو' || w === 'أب') && next) {
        var nx2 = next.replace(/^ال/, '');
        var t2 = D[nx2] || fallbackWord(nx2);
        out.push('Abu' + (next !== nx2 ? 'el' : '') + t2.toLowerCase());
        i++;
        continue;
      }
      // سيف الدين / نور الدين
      if (next === 'الدين') {
        out.push(D[w] || word(w));
        out.push('Eldin');
        i++;
        continue;
      }
      out.push(word(w));
    }
    return out.join(' ').replace(/\s+/g, ' ').trim();
  }

  global.TRANSLIT = { name: translit, dict: D };
})(typeof window !== 'undefined' ? window : globalThis);

// Shared by the speech renderer and the local command router. Hindi recognition
// tokens never reach the captions directly. Keep English words and punctuation.
(function (root) {
  'use strict';
  const vocab = new Map();
  const pairs = {
    वाला: 'wala',
    वाली: 'wali',
    बस: 'bas',
    सुबह: 'subah',
    शाम: 'shaam',
    बना: 'bana',
    मीटिंग: 'meeting',
    दिलाना: 'dilana',
    दिलाओ: 'dilao',
    दोबारा: 'dobara',
    प्रॉब्लम: 'problem',
    पसंद: 'pasand',
    इसमें: 'ismein',
    इसे: 'ise',
    इसको: 'isko',
    पास: 'paas',
    बैटरी: 'battery',
    खत्म: 'khatam',
    ख़त्म: 'khatam',
    बची: 'bachi',
    चार्जर: 'charger',
    लैपटॉप: 'laptop',
    सेटिंग्स: 'settings',
    वॉल्युम: 'volume',
    लिखो: 'likho',
    फोल्डर: 'folder',
    कंप्यूटर: 'computer',
    रखो: 'rakho',
    रखना: 'rakhna',
    बाद: 'baad',
    धन्यवाद: 'dhanyavaad',
    फिर: 'phir',
    चाहता: 'chahta',
    चाहती: 'chahti',
    रहा: 'raha',
    पूछो: 'poochho',
    चाहते: 'chahte',
    सुन: 'sun',
    अगला: 'agla',
    पहला: 'pehla',
    दूसरा: 'doosra',
    तीसरा: 'teesra',
    यूट्यूब: 'YouTube',
    युटुब: 'YouTube',
    यूट्यूब्: 'YouTube',
    यूट्युब: 'YouTube',
    यूटूब: 'YouTube',
    यूटुब: 'YouTube',
    गूगल: 'Google',
    क्रोम: 'Chrome',
    जार्विस: 'Jarvis',
    जारविस: 'Jarvis',
    जॉर्विस: 'Jarvis',
    गाना: 'gaana',
    गाने: 'gaane',
    गानों: 'gaanon',
    गण: 'gan',
    संगीत: 'sangeet',
    बजाओ: 'bajao',
    बजा: 'baja',
    चलाओ: 'chalao',
    चला: 'chala',
    सुनाओ: 'sunao',
    याद: 'yaad',
    ठीक: 'theek',
    खोलो: 'kholo',
    खोल: 'khol',
    वक्त: 'waqt',
    वीडियो: 'video',
    टाइमर: 'timer',
    टाईमर: 'timer',
    मिनट: 'minute',
    सेकंड: 'second',
    सेकेंड: 'second',
    घंटे: 'ghante',
    अलार्म: 'alarm',
    फाइल: 'file',
    फ़ाइल: 'file',
    कोड: 'code',
    प्रोजेक्ट: 'project',
    नोट: 'note',
    नोटपैड: 'Notepad',
    नोटपेड: 'Notepad',
    कैलकुलेटर: 'calculator',
    स्क्रीन: 'screen',
    स्क्रीनशॉट: 'screenshot',
    विंडो: 'window',
    वॉल्यूम: 'volume',
    आवाज़: 'awaaz',
    आवाज: 'awaaz',
    फीसदी: 'feesadi',
    प्रतिशत: 'pratishat',
    प्ले: 'play',
    पॉज: 'pause',
    पॉज़: 'pause',
    सर्च: 'search',
    म्यूजिक: 'music',
    सॉन्ग: 'song',
    ब्राउज़र: 'browser',
    पेज: 'page',
    टैब: 'tab',
    व्हाट्सएप: 'WhatsApp',
    मैप्स: 'Maps',
    ईमेल: 'email',
    जीमेल: 'Gmail',
    हिंदी: 'Hindi',
    हिन्दी: 'Hindi',
    इंग्लिश: 'English',
    पर: 'par',
    पे: 'pe',
    में: 'mein',
    मैं: 'main',
    मुझे: 'mujhe',
    कृपया: 'please',
    थोड़ा: 'thoda',
    कोई: 'koi',
    एक: 'ek',
    दो: 'do',
    तीन: 'teen',
    चार: 'chaar',
    पांच: 'paanch',
    पाँच: 'paanch',
    छह: 'chhe',
    सात: 'saat',
    आठ: 'aath',
    नौ: 'nau',
    दस: 'das',
    पंद्रह: 'pandrah',
    बीस: 'bees',
    तीस: 'tees',
    पचास: 'pachaas',
    है: 'hai',
    हैं: 'hain',
    हूँ: 'hoon',
    हूं: 'hoon',
    आप: 'aap',
    कैसे: 'kaise',
    नहीं: 'nahi',
    क्या: 'kya',
    क्यों: 'kyun',
    हो: 'ho',
    बंद: 'band',
    करो: 'karo',
    कर: 'kar',
    की: 'ki',
    भी: 'bhi',
    का: 'ka',
    कहा: 'kaha',
    कहाँ: 'kahaan',
    मेरा: 'mera',
    मेरी: 'meri',
    मेरे: 'mere',
    और: 'aur',
    तो: 'to',
    से: 'se',
    के: 'ke',
    लिए: 'liye',
    कुछ: 'kuch',
    पढ़ो: 'padho',
    पढ़ो: 'padho',
    रोको: 'roko',
    रुको: 'ruko',
    लगाओ: 'lagao',
    लगा: 'laga',
    समय: 'samay',
    बताओ: 'batao',
    अभी: 'abhi',
    बजे: 'baje',
    कितने: 'kitne',
    बढ़ाओ: 'badhao',
    कम: 'kam',
    हटाओ: 'hatao',
    बनाओ: 'banao',
    दिखाओ: 'dikhao',
    जवाब: 'jawaab',
    अच्छा: 'achha',
    आज: 'aaj',
    कल: 'kal',
    नाम: 'naam',
    काम: 'kaam',
    नमस्ते: 'namaste',
    बचाओ: 'bachao',
    टाइम: 'time',
    टाईम: 'time',
    मौसम: 'mausam',
    अरिजीत: 'Arijit',
    सिंह: 'Singh',
    कुमार: 'Kumar',
    खान: 'Khan',
    बताइए: 'bataiye',
    चाहिए: 'chahiye',
  };
  for (const [k, v] of Object.entries(pairs)) vocab.set(k.normalize('NFC'), v);
  const vowels = {
    अ: 'a',
    आ: 'aa',
    इ: 'i',
    ई: 'ee',
    उ: 'u',
    ऊ: 'oo',
    ऋ: 'ri',
    ए: 'e',
    ऐ: 'ai',
    ओ: 'o',
    औ: 'au',
    ऑ: 'o',
    ॐ: 'om',
  };
  const marks = {
    'ा': 'a',
    'ि': 'i',
    'ी': 'i',
    'ु': 'u',
    'ू': 'oo',
    'ृ': 'ri',
    'े': 'e',
    'ै': 'ai',
    'ो': 'o',
    'ौ': 'au',
    'ॉ': 'o',
    'ॅ': 'e',
    '्': '',
  };
  const cons =
    'क:k ख:kh ग:g घ:gh ङ:ng च:ch छ:chh ज:j झ:jh ञ:n ट:t ठ:th ड:d ढ:dh ण:n त:t थ:th द:d ध:dh न:n प:p फ:ph ब:b भ:bh म:m य:y र:r ल:l व:v श:sh ष:sh स:s ह:h ळ:l'.split(
      ' ',
    );
  const letters = Object.fromEntries(cons.map((v) => v.split(':')));
  function word(token) {
    token = token.normalize('NFC');
    if (vocab.has(token)) return vocab.get(token);
    let s = '';
    for (let i = 0; i < token.length; i++) {
      let c = token[i];
      if (letters[c]) {
        let sound = letters[c];
        if (token[i + 1] === '़') {
          i++;
          sound = { क: 'q', फ: 'f', ज: 'z', ड: 'r', ढ: 'rh', ख: 'kh' }[c] || sound;
        }
        const next = token[i + 1];
        s += sound;
        if (Object.hasOwn(marks, next)) s += marks[token[++i]];
        else if (next && !/[।॥०-९]/.test(next)) s += 'a';
      } else if (/[०-९]/.test(c)) s += String(c.charCodeAt(0) - 0x966);
      else s += vowels[c] ?? { 'ं': 'n', 'ँ': 'n', 'ः': 'h', '।': '.', '॥': '.' }[c] ?? '';
    }
    return s;
  }
  function roman(value) {
    return String(value ?? '')
      .replace(/[\u0900-\u0963\u0966-\u097f]+/gu, word)
      .replace(/[।॥]/g, '.')
      .replace(/\b(?:yoo?|yu)\s*(?:ty?oo?b|tube|ty?ub|tyub|tyoob|toob)\b/gi, 'YouTube');
  }
  function spoken(text) {
    return roman(text)
      .replace(/^(?:hey )?jarvis\b[ ,]*/i, '')
      .replace(/\b(gaan[ae]|gan[ae]|music|song) (?:bachao|baja)$/i, '$1 bajao')
      .replace(/\b(minute|second|ghante) (ka )?time (laga\w*)/i, '$1 $2timer $3')
      .replace(/^(meri |ye )?screen par ho$/i, '$1screen padho');
  }
  const api = { roman, spoken };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Hinglish = api;
})(globalThis);

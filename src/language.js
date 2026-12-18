'use strict';
const { spoken, roman } = require('../ui/hinglish');
const numerals =
  'shunya ek do teen chaar paanch chhe saat aath nau das gyarah barah terah chaudah pandrah solah satrah atharah unnis bees'.split(
    ' ',
  );
const more = {
  char: 4,
  panch: 5,
  chhah: 6,
  chhe: 6,
  sat: 7,
  bees: 20,
  tees: 30,
  chaalis: 40,
  pachaas: 50,
  pachas: 50,
  saath: 60,
  sau: 100,
};
function number(value) {
  const k = value.toLowerCase();
  if (/^\d+$/.test(k)) return k;
  const n = Object.hasOwn(more, k) ? more[k] : numerals.indexOf(k);
  return n === -1 ? k : n;
}
function command(raw) {
  const q = spoken(raw)
    .trim()
    .replace(/^(?:please |zara |jara |mujhe |mere liye )+/i, '')
    .replace(/[?.!]+$/, '')
    .trim();
  const key = q.toLowerCase();
  let extra;
  if (/^(?:ruko|bas|bas karo|ruk jao|chup ho jao|cancel karo)$/.test(key)) return 'cancel';
  if (/^(?:phir se|fir se|dobara|wapas) (?:chalao|chala do|bajao)$/.test(key)) return 'resume YouTube';
  if (/^(?:thoda |thodi |zara )?(?:volume|awaaz|awaz) (?:kam|dheemi|dhimi) (?:kar do|kardo|karo)$/.test(key))
    return 'volume down';
  if (/^(?:thoda |thodi )?(?:volume|awaaz|awaz) (?:badha do|bada do|badhao|tez kar do)$/.test(key))
    return 'volume up';
  if (
    /^(?:meri |is |ye |iss )?screen (?:pe|par|mein) (?:kya (?:problem|error|dikkat) hai|kya hai|kya ho raha hai)$/.test(
      key,
    )
  )
    return 'look at my screen and explain ' + q;
  if (
    (extra = q.match(
      /^(?:aaj|kal) (subah|shaam|sham|raat|dopahar) (\S+) baje (?:mujhe )?(.+?) (?:ki )?yaad (?:dilana|dilao|dila dena)$/i,
    ))
  ) {
    const hour = Number(number(extra[2]));
    if (hour >= 1 && hour <= 12)
      return (
        'remind me ' +
        (key.startsWith('kal') ? 'tomorrow' : 'today') +
        ' at ' +
        hour +
        (/subah/i.test(extra[1]) ? ' am' : ' pm') +
        ' to ' +
        extra[3]
      );
  }
  if ((extra = q.match(/^(.+?) (?:ka |ki |ko )?note (?:bana do|banao|likh lo|save karo|likh do)$/i)))
    return 'take a note ' + extra[1];
  if ((extra = q.match(/^yaad rakho (?:ki )?mujhe (.+) pasand (?:hai|hain)$/i)))
    return 'remember my preference ' + extra[1];
  if (
    (extra = q.match(
      /^(?:isko|ise|ye|is summary ko) (.+\.\w+) (?:mein |mein as |ke naam se )?save (?:karo|kar do)$/i,
    ))
  )
    return 'save the last answer as ' + extra[1];
  if (/^(?:isko|ise|ye) (?:mere )?notes? (?:mein|me) (?:save|likh) (?:karo|kar do|lo|do)$/.test(key))
    return 'save that as a note';
  if (
    /^(?:abhi |aaj )?(?:kitne baje (?:hai|hain)|(?:kya )?(?:time|samay|waqt)(?: kya)? hai|time batao)$/.test(
      key,
    )
  )
    return 'what time is it';
  if (/^(?:aaj ki )?(?:date|tareekh|tarikh) (?:kya hai|batao)$/.test(key)) return 'what is the date';
  if (
    /^(?:(?:mera|meri|ye|is) )?(screen|window|page) (?:ko )?(?:padho|padh do|padh ke sunao|sunao|batao|samjhao|dekho)$/.test(
      key,
    )
  ) {
    const noun = key.match(/screen|window|page/)[0];
    if (key.endsWith('screen dekho')) return 'look at my screen';
    return (/samjhao|batao/.test(key) ? 'explain ' : 'read ') + (noun === 'page' ? 'this ' : 'my ') + noun;
  }
  if (/^(?:ek )?screenshot (?:lo|le lo)$/.test(key)) return 'take a screenshot';
  if (/^(?:youtube |gaana |gana |video |music )?(?:roko|rok do|pause karo|band kar do)$/.test(key))
    return 'pause YouTube';
  if (
    /^(?:gaana |gana |video |music )?(?:phir se |dobara |wapas )?(?:chalu karo|resume karo|play karo)$/.test(
      key,
    )
  )
    return 'resume YouTube';
  if (/^(?:agla|next) (?:gaana|gana|video)(?: bajao| chalao)?$/.test(key)) return 'next video';
  if (/^(?:meri )?(?:awaaz|awaz|volume) (?:badhao|badha do|tez karo)$/.test(key)) return 'volume up';
  if (/^(?:meri )?(?:awaaz|awaz|volume) (?:kam karo|ghatao|kam kar do)$/.test(key)) return 'volume down';
  if (/^(?:sunna band karo|mic band karo)$/.test(key)) return 'stop listening';
  if (/^(?:mere |mera )?(?:project|workspace|projects) (?:dikhao|kholo)$/.test(key)) return 'open workspace';
  if (/^(?:mere |meri )?(?:files|file) dikhao$/.test(key)) return 'list project files';
  if (/^(?:mere |meri )?(?:memories|memory) dikhao$/.test(key)) return 'show my memories';
  if (/^(?:sare |mere )?notes? (?:dikhao|padho)$/.test(key)) return 'show my notes';
  let m;
  if ((m = q.match(/^(?:is )?project (?:ke liye|mein) yaad rakho (.+)$/i)))
    return 'remember for this project ' + m[1];
  if ((m = q.match(/^yaad rakho (?:ki )?(.+)$/i))) return 'remember globally ' + m[1];
  if ((m = q.match(/^(?:awaaz|awaz|volume) (\S+)(?: percent| pratishat| feesadi)? (?:karo|kar do|rakho)$/i)))
    return 'set volume to ' + number(m[1]) + ' percent';
  if (
    (m = q.match(
      /^(\S+) (minute?s?|minat|seconds?|ghant[ae]) (?:ka |ke liye )?(?:timer |time |alarm )?(?:lagao|laga do|set karo|shuru karo)$/i,
    ))
  )
    return (
      'set a timer for ' +
      number(m[1]) +
      ' ' +
      (/ghant/i.test(m[2]) ? 'hours' : /^s/i.test(m[2]) ? 'seconds' : 'minutes')
    );
  if (
    (m = q.match(
      /^(\S+) (minute?s?|seconds?|ghant[ae]) (?:mein|baad) (?:mujhe )?(.+?) (?:yaad dilana|yaad dilao)$/i,
    ))
  )
    return (
      'remind me in ' +
      number(m[1]) +
      ' ' +
      (/ghant/i.test(m[2]) ? 'hours' : /^s/i.test(m[2]) ? 'seconds' : 'minutes') +
      ' to ' +
      m[3]
    );
  if ((m = q.match(/^(?:note (?:banao|karo|likho)|likh lo) (.+)$/i))) return 'take a note ' + m[1];
  if ((m = q.match(/^(.+?) (?:ko )?(?:kholo|khol do|open karo)$/i))) return 'open ' + m[1];
  if ((m = q.match(/^(?:project )?(.+?) (?:naam ka )?project banao$/i))) return 'create project ' + m[1];
  if ((m = q.match(/^(?:google|youtube|wikipedia) (?:par|pe) (.+?) (?:dhundo|dhoondo|search karo)$/i)))
    return 'search ' + q.split(' ')[0] + ' for ' + m[1];
  if ((m = q.match(/^(.+?) (?:par|pe)?\s*(?:bajao|baja do|chalao|chala do|sunao|play karo)$/i))) {
    const title = m[1]
      .replace(/\byou\s*tube\b(?:\s+(?:par|pe))?/gi, ' ')
      .trim()
      .replace(/^(?:koi |ek |accha |achha |sa )+/i, '')
      .replace(/\b(?:ka |ke |ki )?(?:gaan[ae]|gan[ae]|song|music|video)$/i, '')
      .trim();
    return 'play ' + (title || 'Hindi songs') + ' on YouTube';
  }
  return raw;
}
function reply(line, title) {
  const t = roman(line);
  if (title === 'Time') return 'Abhi ' + t + ' ho rahe hain.';
  if (title === 'Date') return 'Aaj ' + t + ' hai.';
  if (/^Note saved/.test(t)) return 'Note save kar diya.';
  if (/^Reminder set for /.test(t)) return 'Reminder set kar diya, ' + t.slice(17);
  if (/^Time’s up!/.test(t)) return 'Timer poora ho gaya!';
  if (/^Saved .+ in .+\.$/.test(t)) return 'File save kar di. ' + t.slice(6);
  if (/^Memory saved/.test(t)) return 'Theek hai, yaad rakhunga.';
  if (/^Opening /.test(t)) return t.slice(8).replace(/\.$/, '') + ' khol raha hoon.';

  if (/^Playing .+ on YouTube\.$/i.test(t)) return 'YouTube par ' + t.slice(8, -12) + ' chal raha hai.';
  if (/^Timer set for /i.test(t)) return t.slice(14).replace(/\.$/, '') + ' ka timer laga diya.';
  if (/^I opened the search results/.test(t)) return 'Search ke results khol diye hain.';
  if (/^I left the YouTube results/.test(t))
    return 'YouTube ke results khol diye hain. Video chalaane ke liye ek result chuniye.';
  if (/^YouTube needs your attention/.test(t))
    return 'YouTube par sign-in ya permission check kijiye. Phir se try karenge.';
  if (/^I opened the video/.test(t)) return 'Video khol diya hai. YouTube par Play button check kijiye.';
  if (/^YouTube is playing an ad/.test(t)) return 'YouTube par pehle ek ad chal raha hai.';
  if (/^Playback resumed/.test(t)) return 'Video phir se chala diya.';
  if (/^Playback paused|^Video paused|^Paused/.test(t)) return 'Video rok diya.';
  if (/^Hello! What/.test(t)) return 'Namaste! Bataiye, main kya kar sakta hoon?';
  if (/^Cancelled\./.test(t)) return 'Theek hai, cancel kar diya.';
  return t;
}
module.exports = { number, command, reply, roman };

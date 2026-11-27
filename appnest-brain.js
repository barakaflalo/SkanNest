/* ═══════════════════════════════════════════════════════════════════════
   AppNest Brain — local "understanding" for the AppNest Assistant (same file in every app)
   ─────────────────────────────────────────────────────────────────────
   Turns a free-form question into one of the app's topics, with no AI key and no internet.
   • Uses MiniSearch (MIT, 18 KB) for ranked, typo-tolerant matching.
   • Hebrew-aware: niqqud, final letters and geresh are ignored, and the one-letter prefixes
     ו/ה/ב/ל/מ/ש/כ are peeled off ("והמסמכים" also counts as "מסמכים").
   • Each app gives its own topics: { topicId: ["example phrase", "another way to say it", …] }
     in any of the 5 languages. More example phrases = better understanding.
   Usage (in the app's map):
     const brain = AppNestBrain.create(TOPICS);
     const m = brain.match("מחקתי משהו בטעות");   // → {topic:"trash", score:…, sure:true} or null
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  // words that carry no meaning for choosing a topic (he / en / ru / es / ar)
  var STOP = ('איכ אני אנחנו את אתה זה זאת זו של על עמ אל לי לנו לכ יש אינ אפשר רוצה רוצים צריכ צריכה מה מי מתי איפה למה כמה גמ רק עוד כל הכל ' +
    'שלי שלכ שלו שלה הזה הזאת הזו אותו אותה אותי משהו פה כאנ כבר בבקשה תודה היי שלומ ' +
    'how do i the a an to my me is it can you what where why when please this that of in on for with ' +
    'как я мне мой это что где можно пожалуйста ' +
    'como yo mi el la los las de que donde puedo por favor es un una ' +
    'كيف انا أنا لي هذا هذه من في على ما اين أين هل').split(' ');
  var STOPSET = {}; STOP.forEach(function (w) { STOPSET[norm(w)] = 1; });
  function norm(s) {
    s = String(s || '').toLowerCase().replace(/[֑-ׇً-ٰٟـ‎‏‪-‮⁦-⁩"'״׳`]/g, '');   // Hebrew niqqud, Arabic harakat/tatweel, bidi marks, quotes
    return s.replace(/[ךםןףץ]/g, function (c) { return FINALS[c]; });
  }
  function tokens(s) { return norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean); }
  // Hebrew: also index the word without its one- or two-letter prefix
  function variants(t) {
    if (STOPSET[t]) return null;
    var out = [t];
    if (/^[א-ת]/.test(t)) {
      if (t.length >= 4 && /^[והבלמשכ]/.test(t)) out.push(t.slice(1));
      if (t.length >= 5 && /^(וה|שה|מה|בה|לה|כש|וב|ול|שב|של|ומ|וש|כה)/.test(t)) out.push(t.slice(2));
      // plural / feminine endings: "מצלמים" → "מצלמ", "תעודות" → "תעוד"
      out.slice().forEach(function (w) { if (w.length >= 5 && /(ימ|ות)$/.test(w)) out.push(w.slice(0, -2)); });
    }
    return out.filter(function (x) { return x.length >= 2 && !STOPSET[x]; });
  }
  function create(topics, opts) {
    opts = opts || {};
    var docs = [], id = 0;
    Object.keys(topics).forEach(function (topic) { (topics[topic] || []).forEach(function (p) { docs.push({ id: ++id, topic: topic, text: p }); }); });
    var byId = {}; docs.forEach(function (d) { byId[d.id] = d; d._t = [].concat.apply([], tokens(d.text).map(function (t) { return variants(t) || []; })); });
    var MS = window.MiniSearch;
    var ms = null;
    if (MS) {
      ms = new MS({
        fields: ['text'], storeFields: ['topic'],
        tokenize: tokens,
        processTerm: function (t) { var v = variants(t); return v && v.length ? v : null; },
        searchOptions: {
          tokenize: tokens,
          processTerm: function (t) { var v = variants(t); return v && v.length ? v : null; },
          prefix: function (t) { return t.length >= 3; },
          fuzzy: function (t) { return t.length >= 5 ? 0.2 : 0; },
          combineWith: 'OR'
        }
      });
      ms.addAll(docs);
    }
    var minScore = opts.minScore != null ? opts.minScore : 4;   // tuned on the AppNest test set
    var ratio = opts.ratio != null ? opts.ratio : 1.1;           // the winner must beat the runner-up by this much
    function match(text) {
      var q = String(text || '').trim(); if (!q) return null;
      var toks = tokens(q).map(variants).filter(function (v) { return v && v.length; });   // each question word → its variants
      if (!toks.length) return null;
      var topicScore = {}, topicWords = {};
      toks.forEach(function (vars, wi) {
        var best = {};   // per phrase: the best score of ANY variant of this word (a word counts once, not once per variant)
        vars.forEach(function (v) {
          if (ms) ms.search(v, { tokenize: function (x) { return [x]; }, processTerm: function (x) { return x; } })
            .forEach(function (r) { if (!(r.id in best) || r.score > best[r.id]) best[r.id] = r.score; });
          else docs.forEach(function (d) { if (d._t.indexOf(v) >= 0 && !(d.id in best)) best[d.id] = v.length > 3 ? 2 : 1; });
        });
        var perTopic = {};   // this word's best phrase in each topic (a topic with many phrases doesn't win just by repeating a common word)
        var extra = opts.extra != null ? opts.extra : 0.25;   // other phrases of the same topic add a little, not fully
        Object.keys(best).forEach(function (id) { var tp = byId[id].topic, p = perTopic[tp] || (perTopic[tp] = { max: 0, sum: 0 }); p.sum += best[id]; if (best[id] > p.max) p.max = best[id]; });
        Object.keys(perTopic).forEach(function (tp) { var p = perTopic[tp]; perTopic[tp] = p.max + extra * (p.sum - p.max); });
        Object.keys(perTopic).forEach(function (tp) {
          topicScore[tp] = (topicScore[tp] || 0) + perTopic[tp];
          (topicWords[tp] = topicWords[tp] || {})[wi] = vars.reduce(function (a, b) { return b.length < a.length ? b : a; });   // the word's core
        });
      });
      var list = Object.keys(topicScore).map(function (k) { return [k, topicScore[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
      if (!list.length) return null;
      var top = list[0], second = list[1] ? list[1][1] : 0;
      // one short shared word ("מסך", "pdf") is not enough to be sure — it needs two words, one long specific word, or a one-word question
      var mt = Object.keys(topicWords[top[0]]).map(function (k) { return topicWords[top[0]][k]; });
      var strong = mt.length >= 2 || (mt.length === 1 && (mt[0].length >= 4 || toks.length === 1));
      return { topic: top[0], score: +top[1].toFixed(2), second: list[1] ? list[1][0] : null, margin: +(top[1] - second).toFixed(2),
               sure: strong && top[1] >= minScore && top[1] >= second * ratio, words: mt, ranked: list.slice(0, 3) };
    }
    return { match: match, size: docs.length, engine: ms ? 'minisearch' : 'basic' };
  }
  window.AppNestBrain = { create: create, normalize: norm, tokens: tokens, version: 1 };
})();

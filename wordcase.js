// wordcase.js: how a saved word is written on its card.
// Loaded by the side panel (<script>) and the background worker (importScripts).
//
// Words are shown in small letters, the way a dictionary lists them, even when
// they were selected from a headline in capitals or from the start of a
// sentence ("REGERINGSBILDNINGEN", "Regeringen"). Abbreviations keep their
// capitals: a part of 2–4 letters that is all capitals (EU, SVT, NATO), also
// inside a compound (EU-kommissionen). In a headline set in capitals, nothing
// can be told apart, so everything goes to small letters.

(function (root) {
  var UPPER = /^[A-ZÅÄÖÉÜ0-9]+$/;
  var LETTER = /[A-Za-zÅÄÖåäöÉéÜü]/g;
  var UPPER_LETTER = /[A-ZÅÄÖÉÜ]/g;

  // True when most letters in the sentence are capitals (a headline in caps).
  function isShouting(sentence) {
    if (!sentence) return false;
    var letters = (sentence.match(LETTER) || []).length;
    if (letters < 8) return false;
    return (sentence.match(UPPER_LETTER) || []).length / letters > 0.6;
  }

  function isAbbreviation(part) {
    return part.length >= 2 && part.length <= 4 && UPPER.test(part) && /[A-ZÅÄÖÉÜ]/.test(part);
  }

  // text: the selected word or phrase; sentence: where it was selected, if known.
  function wordCase(text, sentence) {
    text = String(text || '').trim();
    if (!text) return text;
    var shouting = isShouting(sentence) || (text.length > 4 && UPPER.test(text.replace(/[\s-]/g, '')));
    return text.split(/(\s+|-)/).map(function (part) {
      if (/^(\s+|-)$/.test(part)) return part;
      if (!shouting && isAbbreviation(part)) return part;
      return part.toLocaleLowerCase('sv');
    }).join('');
  }

  root.ssWordCase = wordCase;
})(typeof self !== 'undefined' ? self : this);

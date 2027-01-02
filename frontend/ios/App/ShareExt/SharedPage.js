// Safari runs this in the page being read when the person taps Share, then Life Is (named in this folder's Info.plist). It gives
// the share extension the page's address and, when the page publishes its recipe for search engines, that recipe as the site wrote
// it, with the page's title and site name. Nothing else on the page is taken, nothing on it is changed, and nothing is sent.
// core/src/recipeWeb.ts (recipeFromPage) reads what this hands over. Other browsers don't run it: they share only the address.
var LifeIsPage = function () {};

LifeIsPage.prototype = {
  // The most letters kept. Up to 20 shared recipes can wait in the App Group, which has to stay small.
  most: 150000,

  // What makes a recipe's own data long and is no part of the recipe.
  extras: ['review', 'comment', 'video', 'image', 'aggregateRating'],

  safe: function (text) {
    return String(text || '').slice(0, 300).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  },

  without: function (value, extras) {
    if (Array.isArray(value)) return value.map(function (one) { return this.without(one, extras); }, this);
    if (!value || typeof value !== 'object') return value;
    var kept = {};
    Object.keys(value).forEach(function (key) { if (extras.indexOf(key) < 0) kept[key] = this.without(value[key], extras); }, this);
    return kept;
  },

  page: function () {
    var found = [];
    var blocks = document.querySelectorAll('script[type*="ld+json"]');
    var size = 0;
    for (var i = 0; i < blocks.length; i += 1) {
      var text = blocks[i].textContent || '';
      if (text.indexOf('"Recipe"') < 0) continue;
      // A page can carry hundreds of readers' comments in with the recipe.
      if (size + text.length > this.most) { try { text = JSON.stringify(this.without(JSON.parse(text), this.extras)).replace(/</g, '\\u003c'); } catch (e) { continue; } }
      if (size + text.length > this.most) continue;
      size += text.length;
      found.push('<script type="application/ld+json">' + text + '<' + '/script>');
    }
    if (!found.length) return '';
    var head = '<title>' + this.safe(document.title) + '</title>';
    ['og:title', 'og:site_name', 'application-name'].forEach(function (name) {
      var tag = document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]');
      if (tag) head += '<meta property="' + name + '" content="' + this.safe(tag.getAttribute('content')) + '">';
    }, this);
    return head + found.join('');
  },

  run: function (given) {
    var page = '';
    try { page = this.page(); } catch (e) { /* the address alone still works */ }
    given.completionFunction({ url: document.URL, page: page });
  },
};

var ExtensionPreprocessingJS = new LifeIsPage();

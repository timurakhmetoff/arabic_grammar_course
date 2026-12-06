/**
 * markdown.js — a deliberately tiny Markdown subset for lesson prose.
 *
 * Blocks : paragraphs, "- " lists, "1. " lists, "> " callouts, "### " headings,
 *          pipe tables (| a | b | with a |---| separator row).
 * Inline : **bold**, *italic*, `transliteration`, [text](url),
 *          [text](lesson:a1-05-definite-article)  → resolved by the app.
 * Every Arabic run in the text is rendered through ArabicText so inline
 * Arabic gets the same red-diacritic treatment as example sentences.
 * No raw HTML is accepted: input is escaped first.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./arabic.js'));
  else root.MiniMarkdown = factory(root.ArabicText);
})(typeof self !== 'undefined' ? self : this, function (AT) {
  'use strict';

  function inline(text, opts) {
    opts = opts || {};
    var s = AT.escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, '<i class="tl">$1</i>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, href) {
      var url = href;
      if (/^lesson:/.test(href)) url = opts.resolveLesson ? opts.resolveLesson(href.slice(7)) : '#';
      else if (!/^(https?:|#|mailto:)/.test(href)) url = '#';
      return '<a href="' + url + '"' + (/^https?:/.test(url) ? ' rel="noopener" target="_blank"' : '') + '>' + label + '</a>';
    });
    return AT.wrapArabicRunsInHtml(s, opts.mode);
  }

  function splitRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
  }

  function render(src, opts) {
    if (!src) return '';
    var lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) { i++; continue; }

      if (/^#{3,4} /.test(line)) {
        var lvl = line.match(/^#+/)[0].length;
        out.push('<h' + lvl + '>' + inline(line.replace(/^#+ /, ''), opts) + '</h' + lvl + '>');
        i++; continue;
      }

      if (/^\s*[-*] /.test(line)) {
        var items = [];
        while (i < lines.length && /^\s*[-*] /.test(lines[i])) {
          items.push('<li>' + inline(lines[i].replace(/^\s*[-*] /, ''), opts) + '</li>');
          i++;
        }
        out.push('<ul>' + items.join('') + '</ul>');
        continue;
      }

      if (/^\s*\d+\. /.test(line)) {
        var oitems = [];
        while (i < lines.length && /^\s*\d+\. /.test(lines[i])) {
          oitems.push('<li>' + inline(lines[i].replace(/^\s*\d+\. /, ''), opts) + '</li>');
          i++;
        }
        out.push('<ol>' + oitems.join('') + '</ol>');
        continue;
      }

      if (/^> ?/.test(line)) {
        var q = [];
        while (i < lines.length && /^> ?/.test(lines[i])) { q.push(lines[i].replace(/^> ?/, '')); i++; }
        out.push('<blockquote>' + render(q.join('\n'), opts) + '</blockquote>');
        continue;
      }

      if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        var head = splitRow(line);
        i += 2;
        var rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
        var html = '<div class="table-wrap"><table class="grid"><thead><tr>' +
          head.map(function (h) { return '<th>' + inline(h, opts) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) {
            return '<tr>' + r.map(function (c) {
              var isAr = AT.hasArabic(c) && !/[A-Za-z]/.test(c);
              return '<td' + (isAr ? ' class="cell-ar"' : '') + '>' + inline(c, opts) + '</td>';
            }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>';
        out.push(html);
        continue;
      }

      var para = [];
      while (i < lines.length && lines[i].trim() && !/^(#{3,4} |\s*[-*] |\s*\d+\. |> ?|\s*\|)/.test(lines[i])) {
        para.push(lines[i]); i++;
      }
      out.push('<p>' + inline(para.join(' '), opts) + '</p>');
    }
    return out.join('\n');
  }

  return { render: render, inline: inline };
});

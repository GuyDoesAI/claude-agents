// A small, safe markdown renderer: everything is escaped first, only known shapes become tags.
(function () {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function inline(text) {
    const codes = [];
    text = text.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    text = esc(text);
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" data-ext="1">${t}</a>`);
    text = text.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_, p, u) => `${p}<a href="${u}" data-ext="1">${u}</a>`);
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    return text.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
  }

  // ```lang path/to/file.ext   |   ```lang:path   |   ```path.ext   |   ```lang title="path"
  function parseInfo(raw) {
    let lang = '', name = '';
    raw = String(raw || '').trim();
    const q = /(?:title|file|filename|path)\s*=\s*["']?([^"'\s]+)["']?/i.exec(raw); if (q) { name = q[1]; raw = raw.replace(q[0], ' ').trim(); }
    const toks = raw.split(/[\s:]+/).filter(Boolean);
    for (const t of toks) {
      if (/[\/.]/.test(t) && /\.[A-Za-z0-9]{1,8}$|\//.test(t) && t.length < 120) { if (!name) name = t; }
      else if (!lang && /^[\w+#-]{1,20}$/.test(t)) lang = t.toLowerCase();
    }
    if (!lang && name) lang = (/\.([A-Za-z0-9]+)$/.exec(name) || [])[1] || '';
    return { lang: lang.toLowerCase(), name: name.replace(/^\.?\//, '').replace(/^["'`]|["'`]$/g, '') };
  }

  // a small, language-agnostic colouring: comments, strings, numbers, keywords. Everything is escaped.
  const KW = new Set(('abstract as async await break case catch class const continue def default defer del do elif else enum except export extends false final finally fn for from func function go if impl import in interface is lambda let loop match mod mut new nil none None not null of or override package pass private protected pub public raise readonly return select self static struct super switch this throw trait true True try type typeof use val var void when where while with yield and not print echo fi then done esac local').split(/\s+/));
  function highlight(code, lang) {
    if (code.length > 30000) return esc(code);
    if (lang === 'diff' || lang === 'patch') return code.split('\n').map((l) => { const e = esc(l); return /^\+(?!\+\+)/.test(l) ? `<span class="t-add">${e}</span>` : /^-(?!--)/.test(l) ? `<span class="t-del">${e}</span>` : /^@@/.test(l) ? `<span class="t-kw">${e}</span>` : e; }).join('\n');
    if (/^(text|txt|output|console|log|markdown|md|plaintext)$/.test(lang)) return esc(code);
    const hash = /^(py|python|sh|bash|zsh|shell|yaml|yml|toml|rb|ruby|r|perl|ini|makefile|dockerfile|conf)$/.test(lang);
    const sl = hash ? '#[^\\n]*' : lang === 'sql' || lang === 'lua' || lang === 'hs' ? '--[^\\n]*' : '\\/\\/[^\\n]*';
    const re = new RegExp(`(${sl}|\\/\\*[\\s\\S]*?(?:\\*\\/|$))|("(?:[^"\\\\\\n]|\\\\.)*"?|'(?:[^'\\\\\\n]|\\\\.)*'?|` + '`(?:[^`\\\\]|\\\\.)*`?' + `)|(\\b\\d[\\w.]*\\b)|([A-Za-z_$][\\w$]*)`, 'g');
    let out = '', last = 0, m;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index)); last = m.index + m[0].length;
      const t = esc(m[0]);
      if (m[1] !== undefined) out += `<span class="t-c">${t}</span>`;
      else if (m[2] !== undefined) out += `<span class="t-s">${t}</span>`;
      else if (m[3] !== undefined) out += `<span class="t-n">${t}</span>`;
      else out += KW.has(m[4]) ? `<span class="t-kw">${t}</span>` : t;
      if (m[0].length === 0) re.lastIndex++;
    }
    return out + esc(code.slice(last));
  }

  function render(src) {
    const lines = String(src).replace(/\r/g, '').split('\n');
    const out = [];
    let i = 0;
    const para = [];
    const flush = () => { if (para.length) { out.push('<p>' + inline(para.join('\n')).replace(/\n/g, '<br>') + '</p>'); para.length = 0; } };
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if ((m = /^```\s*(.*?)\s*$/.exec(line)) && !/`/.test(m[1])) {
        flush();
        const info = parseInfo(m[1]);
        const body = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
        i++; // closing fence (a reply still streaming has none yet)
        let name = info.name;
        if (!name && body.length) { const f = /^\s*(?:\/\/|#|<!--|\/\*|--)\s*(?:file(?:name)?:\s*)?([\w@.\/-]+\.[A-Za-z0-9]{1,8})\s*(?:-->|\*\/)?\s*$/i.exec(body[0]); if (f && f[1].length < 90) name = f[1]; }
        const code = body.join('\n');
        out.push(`<div class="code" data-name="${esc(name)}" data-lang="${esc(info.lang)}"><div class="chead">${name ? `<span class="fname">${esc(name)}</span>` : ''}${info.lang ? `<span class="lang">${esc(info.lang)}</span>` : ''}<span class="sp"></span><button class="cbtn copy">Copy</button>${name || (info.lang && !/^(bash|sh|zsh|shell|console|terminal|cmd|powershell|output|log|text|txt)$/.test(info.lang)) ? '<button class="cbtn save">Save</button>' : ''}</div><pre><code>${highlight(code, info.lang)}</code></pre></div>`);
        continue;
      }
      if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); i++; continue; }
      if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { flush(); out.push('<hr>'); i++; continue; }
      if (/^\s*>/.test(line)) {
        flush();
        const q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push('<blockquote>' + inline(q.join('\n')).replace(/\n/g, '<br>') + '</blockquote>');
        continue;
      }
      if (/^\s*(\d+[.)]|[-*+])\s+/.test(line)) {
        flush();
        const ordered = /^\s*\d/.test(line);
        const items = [];
        while (i < lines.length && /^\s*(\d+[.)]|[-*+])\s+/.test(lines[i])) {
          items.push(lines[i++].replace(/^\s*(\d+[.)]|[-*+])\s+/, ''));
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(\d+[.)]|[-*+])\s+/.test(lines[i])) items[items.length - 1] += '\n' + lines[i++].trim();
        }
        out.push(`<${ordered ? 'ol' : 'ul'}>` + items.map((t) => '<li>' + inline(t).replace(/\n/g, '<br>') + '</li>').join('') + `</${ordered ? 'ol' : 'ul'}>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        flush();
        const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const head = cells(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
        out.push('<table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>'
          + rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
        continue;
      }
      if (!line.trim()) { flush(); i++; continue; }
      para.push(line);
      i++;
    }
    flush();
    return out.join('');
  }
  window.renderMarkdown = render;
  window.escHtml = esc;
})();

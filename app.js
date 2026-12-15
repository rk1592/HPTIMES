/* Harvest Park Press — static edition
   A tiny hash router + full inline editing, saved to localStorage. */
(function () {
  'use strict';

  var LS_KEY = 'hp-press-content-v1';
  var embedded = null;
  var content = null;
  var editing = false;
  var saveTimer = null;

  /* ---------- small helpers ---------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function readEmbedded() {
    var el = document.getElementById('hp-fallback');
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch (e) { return null; }
  }

  function getPath(obj, path) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return '';
      cur = cur[parts[i]];
    }
    return cur == null ? '' : cur;
  }

  function setPath(obj, path, value) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function uid() {
    var s = 'story-' + Date.now().toString(36);
    return s;
  }

  function todayLabel() {
    var d = new Date();
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function isoToday() {
    var d = new Date();
    return d.toISOString().slice(0, 10);
  }

  function initial(name) {
    var clean = String(name || '?').replace(/^(Mr|Mrs|Ms|Dr)\.?\s+/i, '');
    var bits = clean.trim().split(/\s+/);
    var a = (bits[0] || '?').charAt(0);
    var b = bits.length > 1 ? bits[bits.length - 1].charAt(0) : '';
    return (a + b).toUpperCase();
  }

  function sectionById(id) {
    var list = content.sections || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function sectionLabel(id) {
    var s = sectionById(id);
    if (s && s.label) return s.label;
    return String(id || '').replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }

  function storiesIn(section, limit) {
    var list = (content.stories || []).filter(function (s) { return s.section === section; });
    list.sort(function (a, b) { return String(b.sortDate || '').localeCompare(String(a.sortDate || '')); });
    return limit ? list.slice(0, limit) : list;
  }

  function storyById(id) {
    var list = content.stories || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------- storage ---------- */

  function saveNow() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(content));
      setStatus('Saved in this browser');
    } catch (e) {
      setStatus('Could not save — browser storage is full. Export your file.', true);
    }
  }

  function scheduleSave() {
    setStatus('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 350);
  }

  function loadSaved() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.site || !Array.isArray(parsed.stories)) return null;
      return parsed;
    } catch (e) { return null; }
  }

  function setStatus(msg, bad) {
    var el = document.getElementById('hp-status');
    if (!el) return;
    el.textContent = msg;
    el.className = 'hp-status' + (bad ? ' hp-status-bad' : '');
  }

  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'hp-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add('hp-toast-out'); }, 2600);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3200);
  }

  /* ---------- editing fields ---------- */

  function field(path, value, opts) {
    opts = opts || {};
    if (!editing) return esc(value);
    var tag = opts.tag || 'input';
    var attrs = 'data-edit="' + path + '" class="fld ' + (opts.cls || '') + '"';
    if (opts.ph) attrs += ' placeholder="' + esc(opts.ph) + '"';
    if (tag === 'textarea') {
      attrs += ' rows="' + (opts.rows || 2) + '"';
      return '<textarea ' + attrs + '>' + esc(value) + '</textarea>';
    }
    if (tag === 'select') {
      attrs += ' data-kind="select"';
      var optsHtml = (opts.options || []).map(function (o) {
        return '<option value="' + esc(o.value) + '"' + (o.value === value ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');
      return '<select ' + attrs + '>' + optsHtml + '</select>';
    }
    attrs += ' type="text" value="' + esc(value) + '"';
    return '<input ' + attrs + '>';
  }

  function inlineField(path, value, cls) {
    if (!editing) return esc(value);
    var wide = Math.max(4, String(value).length + 2);
    return '<input class="fld fld-inline ' + (cls || '') + '" style="width:calc(' + wide + ' * 0.78em + 16px)" data-edit="' +
      path + '" value="' + esc(value) + '">';
  }

  function editBtn(label, action, data, cls) {
    if (!editing) return '';
    var attrs = 'data-action="' + action + '"';
    if (data) {
      Object.keys(data).forEach(function (k) { attrs += ' data-' + k + '="' + esc(data[k]) + '"'; });
    }
    return '<button type="button" class="edit-chip ' + (cls || '') + '" ' + attrs + '>' + label + '</button>';
  }

  function imageField(story, path) {
    if (!editing) return '';
    return '<div class="img-tools">' +
      '<label class="img-tools-label">Image URL</label>' +
      '<input type="text" class="fld fld-url" data-edit="' + path + '" value="' + esc(story.heroImage || '') + '" placeholder="https://…">' +
      '<label class="img-upload">Upload a photo<input type="file" accept="image/*" data-upload="' + path + '"></label>' +
      '</div>';
  }

  /* ---------- shared view pieces ---------- */

  function metaLine(story, withAuthor) {
    var bits = [];
    if (withAuthor) {
      bits.push('<span class="meta-item byline-name">By ' + esc(story.author) + '</span>');
      if (story.authorGrade) bits.push('<span class="meta-item"><span class="byline-grade">' + esc(story.authorGrade) + '</span></span>');
    }
    if (story.date) bits.push('<span class="meta-item"><time>' + esc(story.date) + '</time></span>');
    if (story.readTime) bits.push('<span class="meta-item">' + esc(story.readTime) + '</span>');
    return bits.join('');
  }

  function sectionIndex(id) {
    var list = content.sections || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }

  function allLink(path, label, href) {
    if (editing) {
      return '<span class="all-link all-link-edit">' + field(path, label, { cls: 'fld-link' }) + ' <span aria-hidden="true">→</span></span>';
    }
    return '<a class="all-link" href="' + esc(href) + '">' + esc(label) + ' →</a>';
  }

  function readMore(path, label, href) {
    if (editing) {
      return '<span class="read-more read-more-edit">' + field(path, label, { cls: 'fld-link' }) + ' <span aria-hidden="true">→</span></span>';
    }
    return '<a class="read-more" href="' + esc(href) + '">' + esc(label) + ' <span aria-hidden="true">→</span></a>';
  }

  function kickerRow(story) {
    var idx = content.stories.indexOf(story);
    var sIdx = sectionIndex(story.section);
    var label = (editing && sIdx >= 0)
      ? field('sections.' + sIdx + '.label', sectionLabel(story.section), { cls: 'fld-kicker' })
      : esc(sectionLabel(story.section));
    var kick = editing
      ? '<span class="kicker">' + label + '</span>'
      : '<a class="kicker" href="#/' + esc(story.section) + '">' + label + '</a>';
    var date = editing
      ? field('stories.' + idx + '.date', story.date, { cls: 'fld-kicker fld-kicker-date', ph: 'Nov 24, 2026' })
      : esc(story.date);
    return '<div class="kicker-row">' + kick +
      '<span class="dot">·</span>' +
      '<time class="kicker-date">' + date + '</time>' +
      '</div>';
  }

  function card(story) {
    var img = story.heroImage
      ? '<img src="' + esc(story.heroImage) + '" alt="' + esc(story.heroAlt || '') + '" loading="lazy">'
      : '<div class="img-blank"></div>';
    return '<article class="card">' +
      '<a class="card-img" href="#/stories/' + esc(story.id) + '">' + img + '</a>' +
      '<div class="card-body">' +
      kickerRow(story) +
      '<h3 class="card-title">' + (editing ? '' : '<a href="#/stories/' + esc(story.id) + '">') +
      field('stories.' + (content.stories.indexOf(story)) + '.title', story.title, { tag: 'textarea', rows: 2, cls: 'fld-title' }) +
      (editing ? '' : '</a>') + '</h3>' +
      '<p class="card-dek">' + field('stories.' + (content.stories.indexOf(story)) + '.dek', story.dek, { tag: 'textarea', rows: 2 }) + '</p>' +
      '</div></article>';
  }

  function sectionHead(section) {
    var si = sectionIndex(section.id);
    var p = 'sections.' + si + '.';
    return '<header class="sec-head">' +
      (section.eyebrow || editing ? '<p class="eyebrow">' + field(p + 'eyebrow', section.eyebrow) + '</p>' : '') +
      '<h1 class="sec-title">' + field(p + 'title', section.title, { tag: 'textarea', rows: 1, cls: 'fld-display' }) + '</h1>' +
      (section.standfirst || editing ? '<p class="standfirst">' + field(p + 'standfirst', section.standfirst, { tag: 'textarea', rows: 2 }) + '</p>' : '') +
      '</header>';
  }

  function moreStories(sectionId, excludeId, limit) {
    var list = storiesIn(sectionId).filter(function (s) { return s.id !== excludeId; }).slice(0, limit || 3);
    if (!list.length) return '';
    return '<section class="more"><div class="more-head"><h2>More from ' + esc(sectionLabel(sectionId)) + '</h2>' +
      '<a class="all-link" href="#/' + esc(sectionId) + '">All stories →</a></div>' +
      '<div class="card-grid">' + list.map(card).join('') + '</div></section>';
  }

  /* ---------- header / footer ---------- */

  function header(path) {
    var navItems = (content.nav.items || []).map(function (item, i) {
      var active = item.href === '#' + path || (path === '/' && item.href === '#/');
      var wide = Math.max(7, String(item.label).length + 2);
      var label = editing
        ? '<input class="fld fld-nav" style="width:calc(' + wide + 'ch + 20px)" data-edit="nav.items.' + i + '.label" value="' + esc(item.label) + '">'
        : esc(item.label);
      return '<li' + (active ? ' class="is-active"' : '') + '><a href="' + esc(item.href) + '">' + label + '</a></li>';
    }).join('');

    return '<div class="topbar"><div class="wrap topbar-in">' +
      '<span class="topbar-left">' + inlineField('site.school', content.site.school) + '</span>' +
      '<span class="topbar-right">' + inlineField('site.issue', content.site.issue) + ' · ' + inlineField('site.issueDate', content.site.issueDate) + '</span>' +
      '</div></div>' +
      '<header class="masthead"><div class="wrap masthead-in">' +
      (editing
        ? '<div class="wordmark wordmark-edit">' + field('site.title', content.site.title, { cls: 'fld-wordmark' }) + '</div>'
        : '<a class="wordmark" href="#/">' + esc(content.site.title) + '</a>') +
      '<p class="tagline">' + inlineField('site.tagline', content.site.tagline) + '</p>' +
      '</div></header>' +
      '<nav class="nav" aria-label="Sections"><div class="wrap"><ul class="nav-list">' + navItems + '</ul></div></nav>';
  }

  function footer() {
    var cols = (content.footer.columns || []).map(function (col, ci) {
      var links = (col.links || []).map(function (l, li) {
        var label = editing
          ? field('footer.columns.' + ci + '.links.' + li + '.label', l.label, { cls: 'fld-footlink' })
          : esc(l.label);
        return '<li><a href="' + esc(l.href) + '">' + label + '</a></li>';
      }).join('');
      return '<div class="foot-col"><h4>' + field('footer.columns.' + ci + '.title', col.title) + '</h4><ul>' + links + '</ul></div>';
    }).join('');

    return '<footer class="site-foot"><div class="wrap foot-grid">' +
      '<div class="foot-brand">' +
      '<p class="foot-wordmark">' + esc(content.site.title) + '</p>' +
      '<p class="foot-note">' + field('site.footerNote', content.site.footerNote, { tag: 'textarea', rows: 2 }) + '</p>' +
      '<p class="foot-note foot-note-muted">' + field('site.description', content.site.description, { tag: 'textarea', rows: 3 }) + '</p>' +
      '</div>' + cols +
      '<div class="foot-col foot-meta">' +
      '<h4>' + field('footer.issueTitle', content.footer.issueTitle || 'The issue') + '</h4>' +
      '<p>' + field('site.issue', content.site.issue) + '</p>' +
      '<p>' + field('site.issueDate', content.site.issueDate) + '</p>' +
      '<button type="button" class="edit-toggle" data-action="toggle-edit">' + (editing ? 'Done editing' : 'Edit') + '</button>' +
      '</div></div>' +
      '<div class="wrap foot-bottom"><span>' + field('site.copyright', content.site.copyright) + '</span>' +
      '<span class="foot-built">' + field('footer.builtLine', content.footer.builtLine || 'Built by the Newspaper Club · Room 214') + '</span></div>' +
      '</footer>';
  }

  function editBar() {
    if (!editing) return '';
    return '<div class="editbar"><div class="wrap editbar-in">' +
      '<div class="editbar-left"><span class="edit-dot"></span><strong>Edit mode</strong>' +
      '<span id="hp-status" class="hp-status">Saved in this browser</span></div>' +
      '<div class="editbar-actions">' +
      '<button type="button" class="ebtn ebtn-primary" data-action="export">Export content.json</button>' +
      '<button type="button" class="ebtn" data-action="import">Import</button>' +
      '<button type="button" class="ebtn" data-action="reset">Reset</button>' +
      '<button type="button" class="ebtn ebtn-done" data-action="toggle-edit">Done</button>' +
      '</div></div>' +
      '<div class="wrap editbar-note">Changes save in this browser only. To make them permanent for everyone, replace <code>content.json</code> with the exported file — or use <strong>Import</strong> after choosing your file. Every headline, paragraph, name and image can be edited by clicking it.</div>' +
      '</div>';
  }

  /* ---------- views ---------- */

  function viewHome() {
    var h = content.home;
    var lead = storyById(h.leadStoryId) || (content.stories || [])[0];
    if (!lead) return '<div class="wrap"><p class="empty">No stories yet. Turn on Edit to add the first one.</p></div>';
    var leadIndex = content.stories.indexOf(lead);
    var leadSecIdx = sectionIndex(lead.section);

    var wireIds = h.wire.storyIds || [];
    var wireItems = wireIds.map(function (id, i) {
      var s = storyById(id);
      if (!s) return '';
      var wi = content.stories.indexOf(s);
      return '<li class="wire-item"><span class="wire-num">' + ('0' + (i + 1)).slice(-2) + '</span>' +
        '<div class="wire-text"><h3>' + (editing ? '' : '<a href="#/stories/' + esc(s.id) + '">') +
        field('stories.' + wi + '.title', s.title, { tag: 'textarea', rows: 2, cls: 'fld-title' }) +
        (editing ? '' : '</a>') + '</h3>' +
        '<p class="wire-meta">' + esc(sectionLabel(s.section)) + ' <span class="dot">·</span> ' + esc(s.date) + '</p></div></li>';
    }).join('');

    var news = storiesIn('school-news', 3);
    var sports = storiesIn('sports', 3);
    var interviews = storiesIn('interviews');
    var feats = interviews.slice(0, 1);
    var restInterviews = interviews.slice(1, 2);
    var staff = (content.staff.members || []).slice(0, 4);

    var leadImg = lead.heroImage
      ? '<img src="' + esc(lead.heroImage) + '" alt="' + esc(lead.heroAlt || '') + '">'
      : '<div class="img-blank img-blank-lead"></div>';

    var html = '<div class="wrap">';

    html += '<section class="front">' +
      '<div class="front-main">' +
      '<div class="kicker-row">' +
      '<span class="kicker kicker-solid">' + field('home.leadLabel', h.leadLabel, { cls: 'fld-lead-label' }) + '</span>' +
      (editing
        ? '<span class="kicker">' + field('sections.' + leadSecIdx + '.label', sectionLabel(lead.section), { cls: 'fld-kicker' }) + '</span>'
        : '<a class="kicker" href="#/' + esc(lead.section) + '">' + esc(sectionLabel(lead.section)) + '</a>') +
      '<span class="dot">·</span>' +
      (editing
        ? field('stories.' + leadIndex + '.date', lead.date, { cls: 'fld-kicker fld-kicker-date', ph: 'Nov 27, 2026' })
        : '<time class="kicker-date">' + esc(lead.date) + '</time>') +
      '</div>' +
      '<h1 class="lead-title">' + (editing ? '' : '<a href="#/stories/' + esc(lead.id) + '">') +
      field('stories.' + leadIndex + '.title', lead.title, { tag: 'textarea', rows: 2, cls: 'fld-display' }) +
      (editing ? '' : '</a>') + '</h1>' +
      '<p class="lead-dek">' + field('stories.' + leadIndex + '.dek', lead.dek, { tag: 'textarea', rows: 2, cls: 'fld-dek' }) + '</p>' +
      '<p class="byline">' + metaLine(lead, true) + '</p>' +
      readMore('home.leadReadLabel', h.leadReadLabel, '#/stories/' + lead.id) +
      '</div>' +
      '<figure class="front-fig"><a href="#/stories/' + esc(lead.id) + '">' + leadImg + '</a>' +
      (editing ? imageField(lead, 'stories.' + leadIndex + '.heroImage') : '') +
      '</figure>' +
      '</section>';

    html += '<section class="wire-sec"><div class="wire-head"><h2>' +
      field('home.wire.title', h.wire.title, { cls: 'fld-blocktitle' }) + '</h2>' +
      '<span class="wire-issue">' + field('home.wire.issue', h.wire.issue) + '</span></div>' +
      '<ol class="wire-list">' + wireItems + '</ol></section>';

    /* school news */
    html += '<section class="block"><div class="block-head"><div><p class="eyebrow">' + field('home.newsEyebrow', h.newsEyebrow) + '</p>' +
      '<h2 class="block-title">' + field('home.newsTitle', h.newsTitle, { cls: 'fld-blocktitle' }) + '</h2></div>' +
      allLink('home.newsAllLabel', h.newsAllLabel, '#/school-news') + '</div>' +
      '<div class="card-grid">' + news.map(card).join('') + '</div></section>';

    /* sports */
    html += '<section class="block"><div class="block-head"><div><p class="eyebrow">' + field('home.sportsEyebrow', h.sportsEyebrow) + '</p>' +
      '<h2 class="block-title">' + field('home.sportsTitle', h.sportsTitle, { cls: 'fld-blocktitle' }) + '</h2></div>' +
      allLink('home.sportsAllLabel', h.sportsAllLabel, '#/sports') + '</div>' +
      '<div class="card-grid">' + sports.map(card).join('') + '</div></section>';

    /* interviews feature */
    var feat = feats[0];
    if (feat) {
      var fIdx = content.stories.indexOf(feat);
      var quote = '';
      (feat.body || []).some(function (b) { if (b.type === 'quote') { quote = b.text; return true; } return false; });
      if (!quote) quote = feat.dek;
      html += '<section class="block interview-block"><div class="block-head"><div><p class="eyebrow">' + field('home.interviewsEyebrow', h.interviewsEyebrow) + '</p>' +
        '<h2 class="block-title">' + field('home.interviewsTitle', h.interviewsTitle, { cls: 'fld-blocktitle' }) + '</h2></div>' +
        allLink('home.interviewsAllLabel', h.interviewsAllLabel, '#/interviews') + '</div>' +
        '<div class="feature">' +
        '<a class="feature-img" href="#/stories/' + esc(feat.id) + '">' +
        (feat.heroImage ? '<img src="' + esc(feat.heroImage) + '" alt="' + esc(feat.heroAlt || '') + '">' : '<div class="img-blank"></div>') +
        '</a>' +
        '<div class="feature-text">' +
        '<blockquote class="feature-quote">' + esc(quote) + '</blockquote>' +
        '<p class="feature-dek">' + field('stories.' + fIdx + '.dek', feat.dek, { tag: 'textarea', rows: 3, cls: 'fld-dek' }) + '</p>' +
        '<p class="byline">' + metaLine(feat, true) + '</p>' +
        readMore('home.interviewsLinkLabel', h.interviewsLinkLabel, '#/stories/' + feat.id) +
        '</div></div>' +
        (restInterviews.length ? '<ul class="mini-list">' + restInterviews.map(function (s) {
          var mi = content.stories.indexOf(s);
          return '<li>' + (editing ? '<span class="mini-kicker">' + esc(sectionLabel(s.section)) + ' · ' + esc(s.date) + '</span>' +
            field('stories.' + mi + '.title', s.title, { tag: 'textarea', rows: 2, cls: 'fld-mini-title' })
            : '<a href="#/stories/' + esc(s.id) + '"><span class="mini-kicker">' + esc(sectionLabel(s.section)) + ' · ' + esc(s.date) + '</span>' +
            '<span class="mini-title">' + esc(s.title) + '</span></a>') + '</li>';
        }).join('') + '</ul>' : '') +
        '</section>';
    }

    /* staff */
    html += '<section class="block"><div class="block-head"><div><p class="eyebrow">' + field('home.staffEyebrow', h.staffEyebrow) + '</p>' +
      '<h2 class="block-title">' + field('home.staffTitle', h.staffTitle, { cls: 'fld-blocktitle' }) + '</h2></div>' +
      allLink('home.staffAllLabel', h.staffAllLabel, '#/staff') + '</div>' +
      '<div class="staff-grid">' + staff.map(function (m) {
        var mi = content.staff.members.indexOf(m);
        return '<div class="staff-card"><span class="monogram">' + esc(initial(m.name)) + '</span>' +
          '<p class="staff-name">' + field('staff.members.' + mi + '.name', m.name, { cls: 'fld-staff' }) + '</p>' +
          '<p class="staff-role">' + field('staff.members.' + mi + '.role', m.role, { cls: 'fld-staff' }) + '</p></div>';
      }).join('') + '</div></section>';

    /* join */
    html += '<section class="join-band"><div class="join-in"><div>' +
      '<p class="eyebrow eyebrow-light">' + field('home.joinEyebrow', h.joinEyebrow) + '</p>' +
      '<h2 class="join-title">' + field('home.joinTitle', h.joinTitle, { cls: 'fld-blocktitle' }) + '</h2>' +
      '<p class="join-body">' + field('home.joinBody', h.joinBody, { tag: 'textarea', rows: 2 }) + '</p></div>' +
      (editing
        ? '<span class="btn-light">' + field('home.joinLabel', h.joinLabel, { cls: 'fld-btn' }) + '</span>'
        : '<a class="btn-light" href="#/join">' + esc(h.joinLabel) + '</a>') +
      '</div></section>';

    html += '</div>';
    return html;
  }

  function viewSection(section) {
    var si = sectionIndex(section.id);
    var sp = 'sections.' + si + '.';
    var list = storiesIn(section.id);
    if (!list.length) {
      return '<div class="wrap">' + sectionHead(section) +
        '<p class="empty">Nothing filed under ' + esc(section.label) + ' yet.</p>' +
        editBtn('+ Add a story', 'add-story', { section: section.id }, 'edit-chip-lg') + '</div>';
    }
    var lead = list[0];
    var rest = list.slice(1);
    var leadIdx = content.stories.indexOf(lead);

    var html = '<div class="wrap">' + sectionHead(section);
    if (editing) {
      html += '<div class="sec-tools">' + editBtn('+ Add a story', 'add-story', { section: section.id }) + '</div>';
    }
    html += '<article class="sec-lead">' +
      '<a class="sec-lead-img" href="#/stories/' + esc(lead.id) + '">' +
      (lead.heroImage ? '<img src="' + esc(lead.heroImage) + '" alt="' + esc(lead.heroAlt || '') + '">' : '<div class="img-blank"></div>') +
      '</a>' +
      '<div class="sec-lead-text">' +
      '<p class="latest-line"><span class="latest-label">' + field(sp + 'latestLabel', section.latestLabel || 'Latest') + '</span>' +
      '<span class="dot">·</span>' +
      (editing ? field('stories.' + leadIdx + '.date', lead.date, { cls: 'fld-kicker fld-kicker-date' }) : '<time>' + esc(lead.date) + '</time>') +
      '</p>' +
      '<h2 class="sec-lead-title">' + (editing ? '' : '<a href="#/stories/' + esc(lead.id) + '">') +
      field('stories.' + leadIdx + '.title', lead.title, { tag: 'textarea', rows: 2, cls: 'fld-title-lg' }) +
      (editing ? '' : '</a>') + '</h2>' +
      '<p class="sec-lead-dek">' + field('stories.' + leadIdx + '.dek', lead.dek, { tag: 'textarea', rows: 2, cls: 'fld-dek' }) + '</p>' +
      '<p class="byline">' + metaLine(lead, true) + '</p>' +
      '</div></article>';

    if (rest.length) {
      html += '<div class="story-rows">' + rest.map(function (s) {
        var idx = content.stories.indexOf(s);
        return '<article class="story-row">' +
          '<a class="row-img" href="#/stories/' + esc(s.id) + '">' +
          (s.heroImage ? '<img src="' + esc(s.heroImage) + '" alt="' + esc(s.heroAlt || '') + '" loading="lazy">' : '<div class="img-blank"></div>') +
          '</a>' +
          '<div class="row-text">' + kickerRow(s) +
          '<h3 class="row-title">' + (editing ? '' : '<a href="#/stories/' + esc(s.id) + '">') +
          field('stories.' + idx + '.title', s.title, { tag: 'textarea', rows: 2, cls: 'fld-title' }) +
          (editing ? '' : '</a>') + '</h3>' +
          '<p class="row-dek">' + field('stories.' + idx + '.dek', s.dek, { tag: 'textarea', rows: 2 }) + '</p>' +
          '<p class="byline byline-sm">' + metaLine(s, true) + '</p>' +
          '</div>' +
          (editing ? '<div class="row-tools">' + editBtn('Delete', 'del-story', { id: s.id }, 'edit-chip-danger') + '</div>' : '') +
          '</article>';
      }).join('') + '</div>';
    }
    if (editing) {
      html += '<div class="del-lead">' + editBtn('Delete this lead story', 'del-story', { id: lead.id }, 'edit-chip-danger') + '</div>';
    }
    html += '</div>';
    return html;
  }

  function viewStory(story) {
    var idx = content.stories.indexOf(story);
    var section = sectionById(story.section);
    var hero = story.heroImage
      ? '<img src="' + esc(story.heroImage) + '" alt="' + esc(story.heroAlt || '') + '">'
      : '<div class="img-blank img-blank-lead"></div>';

    var body = (story.body || []).map(function (b, i) {
      var p = 'stories.' + idx + '.body.' + i + '.text';
      if (b.type === 'quote') {
        return '<blockquote class="pull-quote">' + field(p, b.text, { tag: 'textarea', rows: 2 }) + '</blockquote>' +
          (editing ? '<div class="block-tools">' + editBtn('Delete quote', 'del-block', { story: story.id, index: i }, 'edit-chip-danger') + '</div>' : '');
      }
      var isFirst = i === 0;
      return '<p class="body-p' + (isFirst && !editing ? ' dropcap' : '') + '">' + field(p, b.text, { tag: 'textarea', rows: 4 }) + '</p>' +
        (editing ? '<div class="block-tools">' +
          '<select class="fld fld-blocktype" data-blocktype="' + i + '" data-story="' + esc(story.id) + '">' +
          '<option value="p"' + (b.type === 'p' ? ' selected' : '') + '>Paragraph</option>' +
          '<option value="quote"' + (b.type === 'quote' ? ' selected' : '') + '>Pull quote</option>' +
          '</select>' +
          editBtn('Delete', 'del-block', { story: story.id, index: i }, 'edit-chip-danger') +
          '</div>' : '');
    }).join('');

    var html = '<div class="wrap story-wrap">';
    html += '<article class="story">' +
      '<header class="story-head">' +
      '<a class="kicker kicker-link" href="#/' + esc(story.section) + '">' + esc(sectionLabel(story.section)) + '</a>' +
      '<h1 class="story-title">' + field('stories.' + idx + '.title', story.title, { tag: 'textarea', rows: 2, cls: 'fld-display' }) + '</h1>' +
      '<p class="story-dek">' + field('stories.' + idx + '.dek', story.dek, { tag: 'textarea', rows: 2, cls: 'fld-dek' }) + '</p>' +
      '<p class="story-meta byline">' + metaLine(story, true) + '</p>' +
      '</header>' +
      '<figure class="story-hero">' + hero +
      '<figcaption>' + (editing ? field('stories.' + idx + '.heroAlt', story.heroAlt, { ph: 'Photo caption / alt text' }) : esc(story.heroAlt || '')) + '</figcaption>' +
      '</figure>' +
      (editing ? imageField(story, 'stories.' + idx + '.heroImage') : '') +
      '<div class="story-body">' + body + '</div>' +
      (editing ? '<div class="story-body-tools">' +
        editBtn('+ Paragraph', 'add-block', { story: story.id, type: 'p' }) +
        editBtn('+ Pull quote', 'add-block', { story: story.id, type: 'quote' }) +
        '</div>' : '') +
      '</article>';

    if (editing) {
      html += storyMetaPanel(story, idx);
    }

    html += moreStories(story.section, story.id, 3);
    html += '</div>';
    return html;
  }

  function storyMetaPanel(story, idx) {
    var opts = (content.sections || []).map(function (s) { return { value: s.id, label: s.label }; });
    var p = 'stories.' + idx + '.';
    return '<aside class="meta-panel"><h2>Story settings</h2>' +
      '<p class="meta-url">Page address: <code>#/stories/' + esc(story.id) + '</code></p>' +
      '<div class="meta-grid">' +
      '<label>Section' + field(p + 'section', story.section, { tag: 'select', options: opts }) + '</label>' +
      '<label>Date on page' + field(p + 'date', story.date, { ph: 'Nov 27, 2026' }) + '</label>' +
      '<label>Sort date' + field(p + 'sortDate', story.sortDate, { ph: '2026-11-27' }) + '</label>' +
      '<label>Read time' + field(p + 'readTime', story.readTime, { ph: '4 min read' }) + '</label>' +
      '<label>Author' + field(p + 'author', story.author, { ph: 'Maya Chen' }) + '</label>' +
      '<label>Author grade' + field(p + 'authorGrade', story.authorGrade, { ph: '8th grade' }) + '</label>' +
      '</div>' +
      '<p class="meta-actions">' + editBtn('Delete this story', 'del-story', { id: story.id }, 'edit-chip-danger') + '</p>' +
      '</aside>';
  }

  function viewStaff() {
    var st = content.staff;
    var members = st.members || [];
    return '<div class="wrap">' +
      '<header class="sec-head"><p class="eyebrow">' + field('staff.eyebrow', st.eyebrow) + '</p>' +
      '<h1 class="sec-title">' + field('staff.title', st.title, { tag: 'textarea', rows: 1, cls: 'fld-display' }) + '</h1>' +
      '<p class="standfirst">' + field('staff.intro', st.intro, { tag: 'textarea', rows: 2 }) + '</p>' +
      '<p class="slots-line">' + members.length + ' ' + field('staff.slotSuffix', st.slotSuffix) + '</p>' +
      (editing ? '<div class="sec-tools">' + editBtn('+ Add a staff member', 'add-staff') + '</div>' : '') +
      '</header>' +
      '<div class="staff-grid staff-grid-lg">' + members.map(function (m, i) {
        return '<div class="staff-card staff-card-lg">' +
          '<span class="monogram monogram-lg">' + esc(initial(m.name)) + '</span>' +
          '<p class="staff-name">' + field('staff.members.' + i + '.name', m.name, { cls: 'fld-staff-name' }) + '</p>' +
          '<p class="staff-role">' + field('staff.members.' + i + '.role', m.role, { cls: 'fld-staff-role' }) + '</p>' +
          (editing ? editBtn('Remove', 'del-staff', { index: i }, 'edit-chip-danger edit-chip-sm') : '') +
          '</div>';
      }).join('') + '</div>' +
      '<section class="cta-block"><div><h2>' + field('staff.ctaTitle', st.ctaTitle, { cls: 'fld-blocktitle' }) + '</h2>' +
      '<p>' + field('staff.ctaBody', st.ctaBody, { tag: 'textarea', rows: 2 }) + '</p></div>' +
      (editing
        ? '<span class="btn-dark">' + field('staff.ctaLabel', st.ctaLabel, { cls: 'fld-btn fld-btn-dark' }) + '</span>'
        : '<a class="btn-dark" href="#/join">' + esc(st.ctaLabel) + '</a>') +
      '</section>' +
      '</div>';
  }

  function viewEvents() {
    var ev = content.events;
    var items = ev.items || [];
    var html = '<div class="wrap">' +
      '<header class="sec-head"><p class="eyebrow">' + field('events.eyebrow', ev.eyebrow) + '</p>' +
      '<h1 class="sec-title">' + field('events.title', ev.title, { tag: 'textarea', rows: 1, cls: 'fld-display' }) + '</h1>' +
      '<p class="standfirst">' + field('events.intro', ev.intro, { tag: 'textarea', rows: 2 }) + '</p>' +
      (editing ? '<div class="sec-tools">' + editBtn('+ Add an event', 'add-event') + '</div>' : '') +
      '</header>';

    if (!items.length) {
      html += '<div class="empty-block"><p class="empty">' + field('events.emptyText', ev.emptyText, { tag: 'textarea', rows: 2 }) + '</p></div>';
    } else {
      html += '<ul class="event-list">' + items.map(function (item, i) {
        return '<li class="event-item">' +
          '<div class="event-date">' + (editing ? '<input class="fld fld-date" data-edit="events.items.' + i + '.date" value="' + esc(item.date) + '" placeholder="Dec 4">' : esc(item.date)) + '</div>' +
          '<div class="event-body"><h3>' + (editing ? '<input class="fld fld-event-title" data-edit="events.items.' + i + '.title" value="' + esc(item.title) + '" placeholder="Event title">' : esc(item.title)) + '</h3>' +
          '<p>' + (editing ? '<textarea class="fld" rows="2" data-edit="events.items.' + i + '.detail" placeholder="Details">' + esc(item.detail) + '</textarea>' : esc(item.detail)) + '</p>' +
          '</div>' +
          (editing ? '<div class="event-tools">' + editBtn('Delete', 'del-event', { index: i }, 'edit-chip-danger') + '</div>' : '') +
          '</li>';
      }).join('') + '</ul>';
    }
    html += '</div>';
    return html;
  }

  function viewJoin() {
    var j = content.join;
    var facts = (j.facts || []).map(function (f, i) {
      var isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.value || '').trim());
      var value = editing
        ? field('join.facts.' + i + '.value', f.value, { tag: 'textarea', rows: 2 })
        : (isEmail ? '<a class="fact-mail" href="mailto:' + esc(f.value) + '">' + esc(f.value) + '</a>' : esc(f.value));
      return '<div class="fact"><dt>' + field('join.facts.' + i + '.label', f.label) + '</dt><dd>' + value + '</dd></div>';
    }).join('');

    var gradeOpts = ['6th grade', '7th grade', '8th grade'].map(function (g) {
      return '<option>' + g + '</option>';
    }).join('');

    return '<div class="wrap">' +
      '<header class="sec-head sec-head-tight"><p class="eyebrow">' + field('join.eyebrow', j.eyebrow) + '</p>' +
      '<h1 class="sec-title sec-title-xl">' + field('join.title', j.title, { tag: 'textarea', rows: 1, cls: 'fld-display' }) + '</h1>' +
      '<p class="standfirst standfirst-lg">' + field('join.intro', j.intro, { tag: 'textarea', rows: 3 }) + '</p></header>' +
      '<div class="join-grid">' +
      '<dl class="fact-list">' + facts + '</dl>' +
      '<section class="form-card"><h2>' + field('join.formTitle', j.formTitle) + '</h2>' +
      '<p class="form-note">' + field('join.formNote', j.formNote, { tag: 'textarea', rows: 2 }) + '</p>' +
      '<form id="join-form" novalidate>' +
      '<label class="form-field"><span>' + field('join.fields.name', j.fields.name) + '</span><input type="text" name="name" autocomplete="name" required></label>' +
      '<label class="form-field"><span>' + field('join.fields.grade', j.fields.grade) + '</span><select name="grade">' + gradeOpts + '</select></label>' +
      '<label class="form-field"><span>' + field('join.fields.email', j.fields.email) + '</span><input type="email" name="email" autocomplete="email" required></label>' +
      '<label class="form-field"><span>' + field('join.fields.idea', j.fields.idea) + '</span><textarea name="idea" rows="3" placeholder="A club, a game, a person, a question…"></textarea></label>' +
      '<button type="submit" class="btn-dark btn-full">' + field('join.submitLabel', j.submitLabel, { cls: 'fld-btn fld-btn-dark' }) + '</button>' +
      '<p class="form-success" id="form-success" hidden>' + field('join.successMessage', j.successMessage, { tag: 'textarea', rows: 2 }) + '</p>' +
      '<p class="form-demo">' + field('join.demoNote', j.demoNote, { tag: 'textarea', rows: 3 }) + '</p>' +
      '</form></section>' +
      '</div></div>';
  }

  function viewMissing(what) {
    return '<div class="wrap notfound"><p class="eyebrow">404</p><h1>That page is not in this issue.</h1>' +
      '<p class="standfirst">' + esc(what) + ' The link may be from an older copy of the paper.</p>' +
      '<a class="read-more" href="#/">Back to the front page →</a></div>';
  }

  /* ---------- router ---------- */

  function currentPath() {
    var h = location.hash || '';
    if (!h || h === '#' || h === '#/') return '/';
    h = h.replace(/^#/, '');
    if (h.charAt(0) !== '/') h = '/' + h;
    return h.replace(/\/+$/, '') || '/';
  }

  function render() {
    var path = currentPath();
    var app = document.getElementById('app');
    var body = '';
    var pageTitle = content.site.title;

    if (path === '/') {
      body = viewHome();
      pageTitle = content.site.title + ' · ' + content.site.tagline;
    } else if (path.indexOf('/stories/') === 0) {
      var id = path.slice('/stories/'.length);
      var story = storyById(id);
      if (story) {
        body = viewStory(story);
        pageTitle = story.title + ' · ' + content.site.title;
      } else {
        body = viewMissing('We could not find a story with that id.');
        pageTitle = 'Story not found · ' + content.site.title;
      }
    } else {
      var key = path.slice(1);
      if (key === 'staff') {
        body = viewStaff();
        pageTitle = content.staff.title + ' · ' + content.site.title;
      } else if (key === 'events') {
        body = viewEvents();
        pageTitle = content.events.title + ' · ' + content.site.title;
      } else if (key === 'join') {
        body = viewJoin();
        pageTitle = content.join.title + ' · ' + content.site.title;
      } else {
        var section = sectionById(key);
        if (section) {
          body = viewSection(section);
          pageTitle = section.title + ' · ' + content.site.title;
        } else {
          body = viewMissing('There is no section at this address.');
          pageTitle = 'Not found · ' + content.site.title;
        }
      }
    }

    app.innerHTML = header(path) + '<main id="main">' + body + '</main>' + footer() + editBar();
    document.title = pageTitle;
    document.body.classList.toggle('is-editing', editing);

    if (editing) {
      autosizeAll();
      var form = document.getElementById('join-form');
      if (form) {
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var ok = document.getElementById('form-success');
          if (ok) ok.hidden = false;
          form.reset();
          toast('Sign-up form submitted (preview only).');
        });
      }
    } else {
      var f2 = document.getElementById('join-form');
      if (f2) {
        f2.addEventListener('submit', function (e) {
          e.preventDefault();
          var ok = document.getElementById('form-success');
          if (ok) ok.hidden = false;
          f2.reset();
        });
      }
    }
    window.scrollTo(0, 0);
  }

  function autosizeAll() {
    var els = document.querySelectorAll('textarea.fld');
    for (var i = 0; i < els.length; i++) autosize(els[i]);
  }

  function autosize(el) {
    el.style.height = 'auto';
    el.style.height = (el.scrollHeight + 2) + 'px';
  }

  /* ---------- model mutations ---------- */

  function addStory(section) {
    var s = {
      id: uid(),
      section: section || 'school-news',
      title: 'New story',
      dek: 'Add a one-sentence summary here.',
      date: todayLabel(),
      sortDate: isoToday(),
      author: content.staff.members.length ? content.staff.members[0].name : 'Staff writer',
      authorGrade: '',
      readTime: '2 min read',
      heroImage: '',
      heroAlt: '',
      body: [{ type: 'p', text: 'Write the story here.' }]
    };
    content.stories.unshift(s);
    saveNow();
    location.hash = '#/stories/' + s.id;
  }

  function deleteStory(id) {
    if (!window.confirm('Delete this story? This cannot be undone (but you can reset or re-import your file).')) return;
    content.stories = content.stories.filter(function (s) { return s.id !== id; });
    if (content.home.leadStoryId === id) {
      content.home.leadStoryId = content.stories.length ? content.stories[0].id : '';
    }
    content.home.wire.storyIds = (content.home.wire.storyIds || []).filter(function (w) { return w !== id; });
    saveNow();
    location.hash = '#/';
  }

  function addBlock(storyId, type) {
    var s = storyById(storyId);
    if (!s) return;
    s.body = s.body || [];
    s.body.push({ type: type || 'p', text: type === 'quote' ? '“Add the quote here.”' : 'New paragraph.' });
    saveNow();
    render();
  }

  function deleteBlock(storyId, index) {
    var s = storyById(storyId);
    if (!s || !s.body) return;
    s.body.splice(index, 1);
    saveNow();
    render();
  }

  function addEvent() {
    content.events.items = content.events.items || [];
    content.events.items.push({ date: 'Dec 4', title: 'New event', detail: 'Add the time, place and what happens.' });
    saveNow();
    render();
  }

  function addStaff() {
    content.staff.members.push({ name: 'New staff member', role: 'Writer' });
    saveNow();
    render();
  }

  /* ---------- export / import / images ---------- */

  function exportJson() {
    var blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'content.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('content.json downloaded. Replace the file in the site folder to publish.');
  }

  function importJson(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        if (!parsed || !parsed.site || !Array.isArray(parsed.stories)) throw new Error('Not a Harvest Park Press content file');
        content = parsed;
        if (!content.sections) content.sections = [];
        if (!content.staff) content.staff = { members: [] };
        if (!content.events) content.events = { items: [] };
        if (!content.home) content.home = { leadStoryId: '', wire: { storyIds: [] } };
        saveNow();
        editing = true;
        render();
        toast('Imported ' + content.stories.length + ' stories.');
      } catch (err) {
        toast('That file could not be read: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  function handleUpload(file, path) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1400;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        var data = canvas.toDataURL('image/jpeg', 0.82);
        setPath(content, path, data);
        saveNow();
        render();
        toast('Photo updated.');
      };
      img.onerror = function () { toast('That image could not be read.'); };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  /* ---------- events ---------- */

  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el.matches && el.matches('[data-edit]')) {
      setPath(content, el.getAttribute('data-edit'), el.value);
      scheduleSave();
      if (el.tagName === 'TEXTAREA') autosize(el);
      var p = el.getAttribute('data-edit') || '';
      if (/heroImage$/.test(p)) {
        var fig = el.closest('.front-fig, .story-hero, .meta-panel');
        var scope = fig ? fig.parentNode : document;
        var imgs = scope.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) if (imgs[i].src !== el.value) imgs[i].src = el.value;
      }
      return;
    }
    if (el.matches && el.matches('textarea')) autosize(el);
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches && el.matches('[data-kind="select"][data-edit]')) {
      setPath(content, el.getAttribute('data-edit'), el.value);
      saveNow();
      render();
      return;
    }
    if (el.matches && el.matches('[data-blocktype]')) {
      var s = storyById(el.getAttribute('data-story'));
      var bi = parseInt(el.getAttribute('data-blocktype'), 10);
      if (s && s.body && s.body[bi]) {
        s.body[bi].type = el.value;
        saveNow();
        render();
      }
      return;
    }
    if (el.matches && el.matches('[data-upload]')) {
      handleUpload(el.files && el.files[0], el.getAttribute('data-upload'));
      return;
    }
    if (el.id === 'import-file') {
      importJson(el.files && el.files[0]);
      el.value = '';
    }
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var d = btn.dataset || {};

    if (action === 'toggle-edit') {
      editing = !editing;
      if (editing) {
        var saved = loadSaved();
        if (saved) content = saved;
      }
      saveNow();
      var url = new URL(location.href);
      if (editing) url.searchParams.set('edit', '1'); else url.searchParams.delete('edit');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
      render();
      return;
    }
    if (action === 'export') { exportJson(); return; }
    if (action === 'import') {
      var input = document.getElementById('import-file');
      if (!input) {
        input = document.createElement('input');
        input.type = 'file';
        input.accept = 'application/json,.json';
        input.id = 'import-file';
        input.className = 'visually-hidden';
        document.body.appendChild(input);
      }
      input.click();
      return;
    }
    if (action === 'reset') {
      if (!window.confirm('Discard edits in this browser and go back to the published content.json?')) return;
      try { localStorage.removeItem(LS_KEY); } catch (err) {}
      location.href = location.pathname + (location.search.indexOf('edit=1') >= 0 ? '?edit=1' : '');
      return;
    }
    if (action === 'add-story') { addStory(d.section); return; }
    if (action === 'del-story') { deleteStory(d.id); return; }
    if (action === 'add-staff') { addStaff(); return; }
    if (action === 'del-staff') {
      content.staff.members.splice(parseInt(d.index, 10), 1);
      saveNow();
      render();
      return;
    }
    if (action === 'add-block') { addBlock(d.story, d.type); return; }
    if (action === 'del-block') { deleteBlock(d.story, parseInt(d.index, 10)); return; }
    if (action === 'add-event') { addEvent(); return; }
    if (action === 'del-event') {
      content.events.items.splice(parseInt(d.index, 10), 1);
      saveNow();
      render();
      return;
    }
  });

  window.addEventListener('hashchange', function () {
    render();
  });

  /* ---------- boot ---------- */

  function boot() {
    embedded = readEmbedded();
    var params = new URLSearchParams(location.search);
    editing = params.get('edit') === '1';

    var saved = loadSaved();

    function start(data) {
      content = data;
      if (editing && saved) content = saved;
      render();
    }

    if (saved && !editing) {
      start(saved);
      return;
    }

    if (location.protocol === 'file:') {
      if (!embedded) {
        document.getElementById('app').innerHTML = '<div class="wrap notfound"><h1>content.json could not be loaded.</h1><p class="standfirst">Open this folder from a local web server, or check that index.html still contains its built-in copy of the content.</p></div>';
        return;
      }
      start(clone(embedded));
      return;
    }

    fetch('content.json', { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) { start(data); })
      .catch(function () {
        if (embedded) start(clone(embedded));
        else {
          document.getElementById('app').innerHTML = '<div class="wrap notfound"><h1>content.json could not be loaded.</h1><p class="standfirst">Serve this folder over HTTP or check that content.json sits next to index.html.</p></div>';
        }
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const store = {
    get(key, fallback) { try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { toast('Could not save in this browser.'); } }
  };
  let savedItems = store.get('studytools-library', []);
  let tasks = store.get('studytools-tasks', []);
  let cards = [];
  let cardIndex = 0;
  let cardFlipped = false;
  let quiz = [];
  let quizIndex = 0;
  let selectedAnswer = null;
  let quizChecked = false;
  let quizScore = 0;
  let currentFilter = 'all';
  let latestNotes = null;
  let toastTimer;

  function toast(message) {
    const el = $('#toast'); if (!el) return;
    el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }
  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }
  function setView(name) {
    const target = $('#view-' + name);
    if (!target) return;
    $$('.page').forEach(page => page.classList.toggle('active', page === target));
    $$('.nav-link[data-view]').forEach(link => link.classList.toggle('active', link.dataset.view === name));
    const label = ({dashboard:'Dashboard',notes:'AI Notes',flashcards:'Flashcards',quiz:'Quiz Generator',planner:'Study Planner',library:'My Library',explore:'Explore tools',assistant:'Study assistant'})[name] || 'Dashboard';
    $('#pageCrumb').textContent = label;
    $('#sidebar').classList.remove('open');
    window.location.hash = name === 'dashboard' ? 'dashboard' : name;
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function renderRecent() {
    const recent = $('#recentItems');
    if (!savedItems.length) {
      recent.innerHTML = '<div class="empty-state compact"><span>▧</span><strong>Your library is ready</strong><p>Create notes or flashcards and they’ll appear here.</p></div>';
      return;
    }
    recent.innerHTML = savedItems.slice(0,3).map(item => `<div class="library-item"><div class="library-item-icon">${item.type === 'notes' ? '▤' : '▣'}</div><div class="library-item-main"><strong>${escapeHTML(item.title)}</strong><span>${item.type === 'notes' ? 'Study notes' : 'Flashcard deck'} · ${new Date(item.createdAt).toLocaleDateString()}</span></div></div>`).join('');
  }
  function renderLibrary() {
    $('#libraryCount').textContent = `${savedItems.length} saved item${savedItems.length === 1 ? '' : 's'}`;
    if (!savedItems.length) {
      $('#libraryItems').innerHTML = '<div class="empty-state"><span class="empty-illustration">▧</span><strong>Your library is empty</strong><p>Save your notes and flashcards to find them here.</p></div>';
      return;
    }
    $('#libraryItems').innerHTML = savedItems.map(item => `<div class="library-item"><div class="library-item-icon">${item.type === 'notes' ? '▤' : '▣'}</div><div class="library-item-main"><strong>${escapeHTML(item.title)}</strong><span>${item.type === 'notes' ? 'Study notes' : `${(item.cards || []).length} flashcards`} · ${new Date(item.createdAt).toLocaleString()}</span></div><div class="library-item-actions"><button class="library-open" data-open-item="${item.id}">Open</button><button class="library-delete" data-delete-item="${item.id}" aria-label="Delete saved item">×</button></div></div>`).join('');
  }
  function persistItems() { store.set('studytools-library', savedItems); renderRecent(); renderLibrary(); }
  function renderTasks() {
    const filtered = tasks.filter(task => currentFilter === 'all' || (currentFilter === 'done' ? task.done : !task.done)).sort((a,b) => a.date.localeCompare(b.date));
    const done = tasks.filter(task => task.done).length;
    const total = tasks.length;
    $('#plannerTotal').textContent = `${total} task${total === 1 ? '' : 's'}`;
    $('#taskProgress').textContent = done; $('#taskTotal').textContent = total;
    $('#progressBar').style.width = (total ? done / total * 100 : 0) + '%';
    $('#progressPercent').textContent = (total ? Math.round(done / total * 100) : 0) + '%';
    if (!filtered.length) {
      $('#taskList').innerHTML = '<div class="empty-state compact"><span>▦</span><strong>No tasks in this view</strong><p>Add a study task or switch the filter.</p></div>';
    } else {
      $('#taskList').innerHTML = filtered.map(task => `<div class="task-item ${task.done ? 'done' : ''}"><input class="task-check" type="checkbox" data-task-check="${task.id}" ${task.done ? 'checked' : ''} aria-label="Mark task complete"><div class="task-main"><strong>${escapeHTML(task.topic)}</strong><span>${escapeHTML(task.subject)} · ${new Date(task.date + 'T00:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}</span></div><span class="task-duration">${task.duration} min</span><button class="task-delete" data-task-delete="${task.id}" aria-label="Delete task">×</button></div>`).join('');
    }
  }
  function saveItem(item) {
    savedItems.unshift({...item, id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, createdAt: new Date().toISOString()});
    persistItems(); toast('Saved to your library.');
  }
  function structuredNotes(text, title, style) {
    const cleaned = text.replace(/\r/g,'').trim();
    const paragraphs = cleaned.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const chunks = paragraphs.length ? paragraphs : cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
    const summary = chunks.slice(0, style === 'detailed' ? 5 : 3);
    const keyPoints = cleaned.split(/\n|(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.length > 18).slice(0, style === 'detailed' ? 12 : 7);
    const heading = title || 'Untitled study notes';
    return { title: heading, html: `<article class="notes-result"><div class="note-meta">STRUCTURED STUDY SHEET · ${new Date().toLocaleDateString()}</div><h2>${escapeHTML(heading)}</h2><h3>${style === 'exam' ? 'Exam-focused overview' : style === 'detailed' ? 'Main sections' : 'Quick overview'}</h3>${summary.map(p => `<p>${escapeHTML(p)}</p>`).join('')}<h3>Key points to review</h3><ul>${keyPoints.map(point => `<li>${escapeHTML(point)}</li>`).join('')}</ul><h3>Self-check</h3><p>Can you explain each key point in your own words without looking at the source material?</p></article>`, plain: `${heading}\n\n${summary.join('\n\n')}\n\nKey points\n${keyPoints.map(p => '• ' + p).join('\n')}` };
  }
  function parseFlashcards(raw) {
    return raw.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
      const split = line.indexOf('|');
      return split > -1 ? {q:line.slice(0,split).trim(), a:line.slice(split+1).trim()} : null;
    }).filter(card => card && card.q && card.a);
  }
  function renderCard() {
    if (!cards.length) return;
    const card = cards[cardIndex];
    $('#deckCount').textContent = `${cards.length} card${cards.length === 1 ? '' : 's'} in this deck`;
    $('#cardPosition').textContent = `${cardIndex + 1} / ${cards.length}`;
    $('#flashcardStage').innerHTML = `<div class="flashcard" id="activeFlashcard" role="button" tabindex="0" aria-label="Flip flashcard"><span class="card-side">${cardFlipped ? 'ANSWER' : 'QUESTION'}</span><div class="card-content">${escapeHTML(cardFlipped ? card.a : card.q)}</div><span class="card-hint">Click to flip · ${cardFlipped ? 'Back to question' : 'Reveal answer'}</span></div>`;
    $('#activeFlashcard').addEventListener('click', flipCard);
    $('#activeFlashcard').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flipCard(); } });
  }
  function flipCard() { cardFlipped = !cardFlipped; renderCard(); }
  function parseQuiz(raw) {
    return raw.split(/\n\s*\n/).map(block => block.trim()).filter(Boolean).map(block => {
      const lines = block.split('\n').map(s => s.trim()).filter(Boolean);
      const question = lines[0] || '';
      const options = lines.filter(line => /^[A-D][.)]\s*/i.test(line)).map(line => ({key:line[0].toUpperCase(), text:line.replace(/^[A-D][.)]\s*/i,'')}));
      const answerLine = lines.find(line => /^answer\s*:/i.test(line));
      const answer = answerLine ? answerLine.split(':').slice(1).join(':').trim().charAt(0).toUpperCase() : '';
      return question && options.length >= 2 && options.some(option => option.key === answer) ? {question, options, answer} : null;
    }).filter(Boolean);
  }
  function renderQuiz() {
    if (quizIndex >= quiz.length) {
      $('#quizProgress').textContent = 'Session completed';
      $('#quizStage').innerHTML = `<div class="empty-state"><span class="empty-illustration">✦</span><strong>Practice complete</strong><p>You scored ${quizScore} out of ${quiz.length}. Review your source material and try again.</p></div>`;
      $('#quizControls').hidden = true; return;
    }
    const q = quiz[quizIndex];
    $('#quizProgress').textContent = `Question ${quizIndex+1} of ${quiz.length} · Score ${quizScore}`;
    $('#quizStage').innerHTML = `<div class="quiz-question">${escapeHTML(q.question)}</div>${q.options.map(opt => `<label class="quiz-option ${selectedAnswer === opt.key ? 'selected' : ''}"><input type="radio" name="quizAnswer" value="${opt.key}" ${selectedAnswer === opt.key ? 'checked' : ''} ${quizChecked ? 'disabled' : ''}><span><b>${opt.key}.</b> ${escapeHTML(opt.text)}</span></label>`).join('')}${quizChecked ? `<div class="quiz-feedback">${selectedAnswer === q.answer ? 'Correct — nice work.' : `Not quite. The correct answer is ${q.answer}.`} ${selectedAnswer === q.answer ? '' : 'Review this concept and try again.'}</div>` : ''}`;
    $$('#quizStage input[name="quizAnswer"]').forEach(input => input.addEventListener('change', () => { selectedAnswer = input.value; $$('.quiz-option').forEach(el => el.classList.remove('selected')); input.closest('.quiz-option').classList.add('selected'); $('#checkAnswer').disabled = false; }));
    $('#quizControls').hidden = false;
    $('#checkAnswer').hidden = quizChecked;
    $('#checkAnswer').disabled = !selectedAnswer;
    $('#nextQuestion').disabled = !quizChecked;
    $('#nextQuestion').textContent = quizIndex === quiz.length - 1 ? 'See results →' : 'Next question →';
  }
  function initialise() {
    const today = new Date();
    $('#todayDate').textContent = today.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
    $('#taskDate').value = today.toISOString().slice(0,10);
    $('#taskDate').min = today.toISOString().slice(0,10);
    $('#noteSource').addEventListener('input', () => { const words = $('#noteSource').value.trim().split(/\s+/).filter(Boolean).length; $('#wordCount').textContent = `${words} word${words === 1 ? '' : 's'}`; });
    $$('.nav-link[data-view], [data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
    $('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $('#themeToggle').addEventListener('click', () => { document.body.classList.toggle('theme-dark'); store.set('studytools-dark', document.body.classList.contains('theme-dark')); });
    if (store.get('studytools-dark', false)) document.body.classList.add('theme-dark');
    $('#generateNotes').addEventListener('click', () => {
      const source = $('#noteSource').value.trim();
      if (source.length < 20) return toast('Paste a little more study material first.');
      latestNotes = structuredNotes(source, $('#noteTitle').value.trim(), $('#noteStyle').value);
      $('#notesOutput').innerHTML = latestNotes.html;
      $('#noteStatus').textContent = 'READY'; $('#noteActions').hidden = false;
      toast('Your study sheet is ready.');
    });
    $('#copyNotes').addEventListener('click', async () => { if (!latestNotes) return; try { await navigator.clipboard.writeText(latestNotes.plain); toast('Notes copied.'); } catch { toast('Clipboard access is unavailable in this browser.'); } });
    $('#saveNotes').addEventListener('click', () => { if (latestNotes) saveItem({type:'notes',title:latestNotes.title,content:latestNotes.plain}); });
    $('#buildDeck').addEventListener('click', () => {
      const parsed = parseFlashcards($('#deckSource').value);
      if (!parsed.length) return toast('Add at least one valid Question | Answer line.');
      cards = parsed; cardIndex = 0; cardFlipped = false;
      $('#flashControls').hidden = false; $('#deckActions').hidden = false; renderCard(); toast(`${cards.length} flashcards created.`);
    });
    $('#flipCard').addEventListener('click', flipCard);
    $('#prevCard').addEventListener('click', () => { if (!cards.length) return; cardIndex = (cardIndex - 1 + cards.length) % cards.length; cardFlipped = false; renderCard(); });
    $('#nextCard').addEventListener('click', () => { if (!cards.length) return; cardIndex = (cardIndex + 1) % cards.length; cardFlipped = false; renderCard(); });
    $('#saveDeck').addEventListener('click', () => { if (cards.length) saveItem({type:'flashcards',title:$('#deckTitle').value.trim() || 'Untitled flashcard deck',cards:cards.slice()}); });
    $('#startQuiz').addEventListener('click', () => {
      const parsed = parseQuiz($('#quizSource').value);
      if (!parsed.length) return toast('Add at least one valid question with options A–D and an Answer: key.');
      quiz = parsed; quizIndex = 0; quizScore = 0; selectedAnswer = null; quizChecked = false; renderQuiz(); toast(`${quiz.length} questions ready.`);
    });
    $('#checkAnswer').addEventListener('click', () => { if (!selectedAnswer || quizChecked) return; quizChecked = true; if (selectedAnswer === quiz[quizIndex].answer) quizScore++; renderQuiz(); });
    $('#nextQuestion').addEventListener('click', () => { if (!quizChecked) return; quizIndex++; selectedAnswer = null; quizChecked = false; renderQuiz(); });
    $('#taskForm').addEventListener('submit', e => {
      e.preventDefault();
      tasks.push({id:`${Date.now()}-${Math.random().toString(16).slice(2)}`,subject:$('#taskSubject').value.trim(),topic:$('#taskTopic').value.trim(),date:$('#taskDate').value,duration:Number($('#taskDuration').value),done:false});
      store.set('studytools-tasks', tasks); e.target.reset(); $('#taskDate').value = today.toISOString().slice(0,10); renderTasks(); toast('Study task added.');
    });
    $$('.filter-chip').forEach(button => button.addEventListener('click', () => { currentFilter = button.dataset.filter; $$('.filter-chip').forEach(chip => chip.classList.toggle('active', chip === button)); renderTasks(); }));
    $('#taskList').addEventListener('change', e => { const id = e.target.dataset.taskCheck; if (!id) return; tasks = tasks.map(task => task.id === id ? {...task,done:e.target.checked} : task); store.set('studytools-tasks',tasks); renderTasks(); });
    $('#taskList').addEventListener('click', e => { const id = e.target.dataset.taskDelete; if (!id) return; tasks = tasks.filter(task => task.id !== id); store.set('studytools-tasks',tasks); renderTasks(); });
    $('#libraryItems').addEventListener('click', e => {
      const del = e.target.dataset.deleteItem;
      if (del) { savedItems = savedItems.filter(item => item.id !== del); persistItems(); toast('Item removed.'); return; }
      const open = e.target.dataset.openItem;
      if (open) { const item = savedItems.find(x => x.id === open); if (!item) return; if (item.type === 'notes') { setView('notes'); latestNotes = {title:item.title,plain:item.content,html:`<article class="notes-result"><h2>${escapeHTML(item.title)}</h2><p>${escapeHTML(item.content).replace(/\n/g,'<br>')}</p></article>`}; $('#notesOutput').innerHTML = latestNotes.html; $('#noteStatus').textContent='SAVED'; $('#noteActions').hidden=false; } else { setView('flashcards'); cards=item.cards || []; cardIndex=0; cardFlipped=false; $('#deckTitle').value=item.title; $('#flashControls').hidden=!cards.length; $('#deckActions').hidden=!cards.length; if(cards.length) renderCard(); } }
    });
    $('#clearLibrary').addEventListener('click', () => { if (!savedItems.length) return; if (!confirm('Delete all saved notes and flashcard decks from this browser?')) return; savedItems=[]; persistItems(); toast('Library cleared.'); });
    $('#globalSearch').addEventListener('input', e => {
      const term = e.target.value.toLowerCase().trim();
      if (!term) return;
      const match = [...$$('.tool-card')].find(card => card.textContent.toLowerCase().includes(term) && card.dataset.view);
      if (match) match.focus();
    });
    document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#globalSearch').focus(); } if (e.key === 'Escape') $('#sidebar').classList.remove('open'); });
    renderRecent(); renderLibrary(); renderTasks();
    const requested = location.hash.replace('#','');
    if (requested && $('#view-' + requested)) setView(requested);
  }
  document.addEventListener('DOMContentLoaded', initialise);
})();

(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SCREENS = ['loading', 'login', 'home', 'subject', 'quiz', 'result'];
  const DEVICE_KEY = 'kidsquiz_device_id';
  const IMAGE_FOLDER = '/images';   // question pictures live in public/images/
  const IMAGE_EXT = 'jpg';          // question 7 -> /images/7.jpg

  const SUBJECTS = [
    { key: 'English', icon: 'ABC', cls: 'english', blurb: 'Letters, spelling, words and reading' },
    { key: 'Mathematics', icon: '123', cls: 'maths', blurb: 'Counting, adding, shapes and more' },
  ];

  let username = '';
  let quizzes = [];       // list from the server
  let subject = null;     // subject being viewed
  let quiz = null;        // quiz being taken
  let current = 0;
  let answers = {};       // { questionId: 'A' | 'B' | 'C' | 'D' }
  let lastResult = null;

  /* ---------- Helpers ---------- */
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const imageUrl = (id) => `${IMAGE_FOLDER}/${id}.${IMAGE_EXT}`;

  function show(name) {
    SCREENS.forEach((s) => { $(`${s}-screen`).hidden = s !== name; });
    $('topbar').hidden = name === 'login' || name === 'loading';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function newDeviceId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // A random ID kept in this browser. The server uses it to allow one device per account.
  function deviceId() {
    let id = null;
    try { id = localStorage.getItem(DEVICE_KEY); } catch (_) { /* storage blocked */ }
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = newDeviceId();
      try { localStorage.setItem(DEVICE_KEY, id); } catch (_) { /* storage blocked */ }
    }
    return id;
  }

  function showLogin(message) {
    $('login-error').textContent = message || '';
    show('login');
  }

  async function api(url, options = {}) {
    const res = await fetch(url, { credentials: 'same-origin', ...options });
    let data = {};
    try { data = await res.json(); } catch (_) { /* ignore */ }
    if (res.status === 401 && url !== '/api/login') {
      showLogin(data.error);
      throw new Error(data.error || 'Please log in.');
    }
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  // Shows a question picture; hides it quietly if the file does not exist yet.
  function setPicture(img, id, altText) {
    img.hidden = true;
    img.onload = () => { img.hidden = false; };
    img.onerror = () => { img.hidden = true; };
    img.alt = altText;
    img.src = imageUrl(id);
  }

  /* ---------- Start-up: are we already logged in? ---------- */
  async function init() {
    show('loading');
    try {
      const res = await fetch('/api/me', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await enterApp(data.username);
      } else {
        showLogin(data.reason && data.reason !== 'none' ? data.error : '');
      }
    } catch (_) {
      showLogin('Could not reach the server. Check your internet connection.');
    }
  }

  async function enterApp(name) {
    username = name;
    $('who').textContent = `Signed in as ${username}`;
    await loadHome();
  }

  /* ---------- Login / logout ---------- */
  async function doLogin(e) {
    e.preventDefault();
    const btn = $('login-btn');
    btn.disabled = true;
    $('login-error').textContent = '';
    try {
      const data = await api('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: $('username').value,
          password: $('password').value,
          deviceId: deviceId(),
        }),
      });
      $('password').value = '';
      await enterApp(data.username);
    } catch (err) {
      $('login-error').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  }

  async function doLogout() {
    try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } catch (_) { /* ignore */ }
    quiz = null;
    $('username').value = '';
    showLogin('');
  }

  /* ---------- Home: two subject cards ---------- */
  async function fetchQuizzes() {
    const data = await api('/api/quizzes');
    quizzes = data.quizzes;
  }

  async function loadHome() {
    $('home-error').textContent = '';
    try {
      await fetchQuizzes();
      $('welcome').textContent = `Hello, ${username}!`;

      const box = $('subjects');
      box.replaceChildren();
      SUBJECTS.forEach((s) => {
        const list = quizzes.filter((q) => q.subject === s.key);
        const done = list.filter((q) => q.best !== null).length;

        const card = document.createElement('button');
        card.type = 'button';
        card.className = `subject-card ${s.cls}`;
        card.addEventListener('click', () => openSubject(s));

        const icon = document.createElement('span');
        icon.className = 'subject-icon';
        icon.textContent = s.icon;

        const name = document.createElement('span');
        name.className = 'subject-name';
        name.textContent = s.key;

        const blurb = document.createElement('span');
        blurb.className = 'subject-blurb';
        blurb.textContent = s.blurb;

        const bar = document.createElement('span');
        bar.className = 'mini-bar';
        const fill = document.createElement('span');
        fill.style.width = `${list.length ? (done / list.length) * 100 : 0}%`;
        bar.appendChild(fill);

        const progress = document.createElement('span');
        progress.className = 'subject-progress';
        progress.textContent = `${done} of ${list.length} quizzes done`;

        card.append(icon, name, blurb, bar, progress);
        box.appendChild(card);
      });
      show('home');
    } catch (err) {
      if ($('login-screen').hidden) {
        show('home');
        $('home-error').textContent = err.message;
      }
    }
  }

  /* ---------- Subject: list of quizzes ---------- */
  function openSubject(s) {
    subject = s;
    $('subject-title').textContent = `${s.key} quizzes`;
    $('subject-error').textContent = '';

    const list = $('quiz-list');
    list.replaceChildren();
    quizzes.filter((q) => q.subject === s.key).forEach((q) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quiz-btn ${s.cls}`;
      btn.addEventListener('click', () => startQuiz(q.id));

      const title = document.createElement('span');
      title.className = 'quiz-btn-title';
      title.textContent = `Quiz ${q.number}: ${q.name}`;

      const meta = document.createElement('span');
      meta.className = 'quiz-btn-meta';
      meta.textContent = `${q.subject} - ${q.count} questions`;

      const status = document.createElement('span');
      status.className = q.best === null ? 'chip' : 'chip done';
      status.textContent = q.best === null ? 'Not done yet' : `Done - best score ${q.best}/${q.total}`;

      btn.append(title, meta, status);
      list.appendChild(btn);
    });
    show('subject');
  }

  /* ---------- Taking a quiz ---------- */
  async function startQuiz(id) {
    try {
      quiz = await api(`/api/quiz?id=${encodeURIComponent(id)}`);
      subject = SUBJECTS.find((s) => s.key === quiz.subject) || subject;
      current = 0;
      answers = {};
      $('quiz-title').textContent = `Quiz ${quiz.number}: ${quiz.name}`;
      renderQuestion();
      show('quiz');
    } catch (err) {
      $('subject-error').textContent = err.message;
    }
  }

  function renderDots() {
    const dots = $('dots');
    dots.replaceChildren();
    quiz.questions.forEach((q, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dot';
      if (answers[q.id]) b.classList.add('answered');
      if (i === current) b.classList.add('current');
      b.textContent = String(i + 1);
      b.setAttribute('aria-label', `Question ${i + 1}${answers[q.id] ? ', answered' : ', not answered yet'}`);
      b.addEventListener('click', () => { current = i; renderQuestion(); });
      dots.appendChild(b);
    });
  }

  function renderQuestion() {
    const q = quiz.questions[current];
    const isLast = current === quiz.questions.length - 1;

    $('progress-text').textContent = `Question ${current + 1} of ${quiz.questions.length}`;
    $('progress-bar').style.width = `${((current + 1) / quiz.questions.length) * 100}%`;
    $('quiz-error').textContent = '';

    // Reading passage (Reading Comprehension quiz)
    $('passage').hidden = !q.passage;
    if (q.passage) {
      $('passage-title').textContent = q.passage.title;
      $('passage-text').textContent = q.passage.text;
    }

    $('q-text').textContent = q.question;
    setPicture($('q-image'), q.id, `Picture for question ${current + 1}`);

    const box = $('options');
    box.replaceChildren();
    Object.entries(q.options).forEach(([letter, text]) => {
      const label = document.createElement('label');
      label.className = 'option';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'option';
      input.value = letter;
      input.checked = answers[q.id] === letter;
      input.addEventListener('change', () => {
        answers[q.id] = letter;
        renderDots();
      });

      const badge = document.createElement('span');
      badge.className = 'letter';
      badge.textContent = letter;

      const content = document.createElement('span');
      content.textContent = text;

      label.append(input, badge, content);
      box.appendChild(label);
    });

    $('prev-btn').disabled = current === 0;
    $('next-btn').hidden = isLast;
    $('submit-btn').hidden = !isLast;
    renderDots();
  }

  function go(step) {
    current = Math.min(Math.max(current + step, 0), quiz.questions.length - 1);
    renderQuestion();
  }

  async function submitQuiz() {
    const left = quiz.questions.length - Object.keys(answers).length;
    const ask = left > 0
      ? `You have ${plural(left, 'question')} without an answer. Hand in your answers anyway?`
      : 'Ready to hand in your answers?';
    if (!confirm(ask)) return;

    const btn = $('submit-btn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    $('quiz-error').textContent = '';

    try {
      const data = await api('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quizId: quiz.id, answers }),
      });
      renderResults(data);
      show('result');
    } catch (err) {
      $('quiz-error').textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Submit answers';
    }
  }

  /* ---------- Results ---------- */
  function renderResults(data) {
    lastResult = data;
    $('result-title').textContent = `${username} - ${data.quizTitle}`;
    $('result-message').textContent = data.message;
    $('score-text').textContent = `${data.score} / ${data.total}`;
    $('score-percent').textContent = `${data.percent}%`;
    $('score-detail').textContent =
      `You scored ${data.score} out of ${data.total}. ` +
      `You answered ${plural(data.correct, 'question')} correctly and ${plural(data.incorrect, 'question')} incorrectly.`;
    $('only-wrong').checked = false;
    renderReview();
  }

  function renderReview() {
    const onlyWrong = $('only-wrong').checked;
    const review = $('review');
    review.replaceChildren();

    lastResult.results.forEach((r) => {
      if (onlyWrong && r.is_correct) return;

      const item = document.createElement('div');
      item.className = `review-item ${r.is_correct ? 'correct' : 'wrong'}`;

      const title = document.createElement('h3');
      title.textContent = `Question ${r.n}`;

      const question = document.createElement('p');
      question.className = 'review-q';
      question.textContent = r.question;

      const pic = document.createElement('img');
      pic.className = 'review-image';
      setPicture(pic, r.id, `Picture for question ${r.n}`);

      const status = document.createElement('p');
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = r.is_correct ? 'Correct!' : (r.selected ? 'Not quite' : 'No answer');
      status.append(tag);

      const yours = document.createElement('p');
      yours.textContent = `Your answer: ${r.selected ? `${r.selected}. ${r.selected_text}` : '-'}`;

      item.append(title, question, pic, status, yours);

      if (!r.is_correct) {
        const right = document.createElement('p');
        right.textContent = `Correct answer: ${r.correct}. ${r.correct_text}`;
        item.append(right);
      }

      const why = document.createElement('p');
      why.className = 'why';
      why.textContent = r.explanation;
      item.append(why);

      review.appendChild(item);
    });

    if (!review.children.length) {
      const none = document.createElement('p');
      none.className = 'muted';
      none.textContent = 'Nothing to show here.';
      review.appendChild(none);
    }
  }

  /* ---------- Back buttons ---------- */
  async function backToQuizzes() {
    try { await fetchQuizzes(); } catch (_) { return; }
    if (subject) openSubject(subject); else loadHome();
  }

  /* ---------- Events ---------- */
  $('login-form').addEventListener('submit', doLogin);
  $('logout-btn').addEventListener('click', doLogout);
  $('home-btn').addEventListener('click', () => {
    if (!$('quiz-screen').hidden && !confirm('Leave this quiz? Your answers so far will be lost.')) return;
    loadHome();
  });
  $('back-subjects-btn').addEventListener('click', loadHome);
  $('prev-btn').addEventListener('click', () => go(-1));
  $('next-btn').addEventListener('click', () => go(1));
  $('submit-btn').addEventListener('click', submitQuiz);
  $('only-wrong').addEventListener('change', renderReview);
  $('retry-btn').addEventListener('click', () => startQuiz(quiz.id));
  $('back-btn').addEventListener('click', backToQuizzes);

  init();
})();

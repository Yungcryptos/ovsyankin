const app = document.getElementById('app');
const nav = document.getElementById('navLinks');

const state = {
  data: null,
  currentSection: 'home',
  currentReleaseId: null,
  currentTrackIndex: 0,
  playerQueue: [],
  currentEntityForComments: null,
  comments: [],
  captcha: null
};

const audio = new Audio();
audio.preload = 'metadata';

const formatTime = (seconds) => {
  if (!Number.isFinite(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
};

const sectionedReleases = () => {
  const map = new Map();
  for (const section of state.data.sections) map.set(section.id, []);
  for (const release of state.data.releases) {
    if (map.has(release.section)) map.get(release.section).push(release);
  }
  return map;
};

const setActiveNav = () => {
  document.querySelectorAll('.nav-link').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.section === state.currentSection);
  });
};

const renderNav = () => {
  nav.innerHTML = '';
  const home = document.createElement('button');
  home.className = 'nav-link';
  home.dataset.section = 'home';
  home.textContent = 'Главная';
  home.onclick = () => navigate('home');
  nav.append(home);

  state.data.sections.forEach((section) => {
    const btn = document.createElement('button');
    btn.className = 'nav-link';
    btn.dataset.section = section.id;
    btn.textContent = section.name;
    btn.onclick = () => navigate(section.id);
    nav.append(btn);
  });

  setActiveNav();
};

const renderCards = (releases) => `
  <div class='release-grid'>
    ${releases
      .map(
        (release) => `
        <article class='card' data-release-id='${release.id}'>
          <img src='${release.cover}' alt='${release.title}' loading='lazy' />
          <h3>${release.title}</h3>
          <p>${release.year} • ${release.description}</p>
        </article>
      `
      )
      .join('')}
  </div>
`;

const renderHome = () => {
  const latest = state.data.releases.find((release) => release.id === state.data.latestReleaseId);
  const latestMarkup = latest ? renderCards([latest]) : '';

  app.innerHTML = `
    <section class='hero'>
      <p>альтернативный / абстрактный рэп</p>
      <h2>Ovsyankin</h2>
      <p>Стильная музыкальная платформа с атмосферой ночного города, минимализмом и тёплым шумом.</p>
      <button class='btn-primary' id='listenNow'>Слушать</button>
    </section>

    <h3 class='section-title'>Актуальный релиз</h3>
    ${latestMarkup}
  `;

  document.getElementById('listenNow')?.addEventListener('click', () => {
    if (latest) navigate('release', latest.id);
  });

  bindReleaseCardClicks();
};

const renderSection = (sectionId) => {
  const releases = sectionedReleases().get(sectionId) || [];
  if (sectionId === 'merch') {
    app.innerHTML = `
      <h2 class='section-title'>Мерч</h2>
      <div class='merch-grid'>
        ${state.data.merch
          .map(
            (item) => `
            <a class='card' href='${item.url}' target='_blank' rel='noopener noreferrer'>
              <img src='${item.image}' alt='${item.title}' loading='lazy' />
              <h3>${item.title}</h3>
              <p>${item.price}</p>
            </a>
          `
          )
          .join('')}
      </div>
    `;
    return;
  }

  app.innerHTML = `<h2 class='section-title'>${state.data.sections.find((s) => s.id === sectionId)?.name || ''}</h2>${renderCards(
    releases
  )}`;
  bindReleaseCardClicks();
};

const bindReleaseCardClicks = () => {
  document.querySelectorAll('[data-release-id]').forEach((card) => {
    card.addEventListener('click', () => navigate('release', card.dataset.releaseId));
  });
};

const loadCaptcha = async () => {
  const response = await fetch('/api/captcha');
  state.captcha = await response.json();
};

const loadComments = async () => {
  const { entityType, entityId } = state.currentEntityForComments;
  const response = await fetch(`/api/comments?entityType=${entityType}&entityId=${entityId}`);
  if (response.ok) state.comments = await response.json();
};

const postComment = async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  const payload = {
    entityType: state.currentEntityForComments.entityType,
    entityId: state.currentEntityForComments.entityId,
    nickname: formData.get('nickname'),
    message: formData.get('message'),
    captchaId: state.captcha.id,
    captchaAnswer: formData.get('captchaAnswer')
  };

  const response = await fetch('/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const err = await response.json();
    alert(err.error || 'Ошибка комментария');
  } else {
    event.target.reset();
    await Promise.all([loadCaptcha(), loadComments()]);
    renderCommentsSection();
  }
};

const renderCommentsSection = () => {
  const commentsEl = document.getElementById('comments');
  if (!commentsEl) return;

  commentsEl.innerHTML = `
    <div class='comment-box'>
      <h3>Комментарии</h3>
      <form id='commentForm'>
        <input name='nickname' placeholder='Имя (необязательно)' maxlength='24' />
        <textarea name='message' placeholder='Оставить комментарий...' minlength='3' maxlength='500' required></textarea>
        <label>Проверка: сколько будет ${state.captcha.question}?</label>
        <input name='captchaAnswer' inputmode='numeric' required />
        <button class='btn-primary' type='submit'>Отправить</button>
      </form>
      <div>
        ${state.comments
          .map(
            (comment) => `
            <article class='comment-item'>
              <strong>${comment.nickname}</strong><br/>
              <small>${new Date(comment.createdAt).toLocaleString('ru-RU')}</small>
              <p>${comment.message}</p>
            </article>
          `
          )
          .join('')}
      </div>
    </div>
  `;

  document.getElementById('commentForm').addEventListener('submit', postComment);
};

const renderRelease = async (releaseId) => {
  const release = state.data.releases.find((item) => item.id === releaseId);
  if (!release) return;

  state.currentReleaseId = releaseId;
  state.playerQueue = release.tracks.map((track) => ({ ...track, cover: release.cover }));
  state.currentEntityForComments = { entityType: 'release', entityId: release.id };

  await Promise.all([loadCaptcha(), loadComments()]);

  app.innerHTML = `
    <section class='release-page'>
      <article class='card'>
        <img src='${release.cover}' alt='${release.title}' loading='lazy' />
        <h2>${release.title}</h2>
        <p>${release.year} • ${release.description}</p>
      </article>
      <div>
        <h3 class='section-title'>Треклист</h3>
        ${release.tracks
          .map(
            (track, index) => `
            <div class='track ${index === state.currentTrackIndex ? 'active' : ''}' data-track-index='${index}'>
              <span>${track.title}</span>
              <span class='time'>${track.duration}</span>
            </div>
          `
          )
          .join('')}
      </div>
      <div id='comments'></div>
    </section>
  `;

  document.querySelectorAll('[data-track-index]').forEach((trackEl) => {
    trackEl.addEventListener('click', () => {
      state.currentTrackIndex = Number(trackEl.dataset.trackIndex);
      playCurrentTrack();
      renderRelease(releaseId);
    });
  });

  renderCommentsSection();
};

const ensurePlayer = () => {
  if (document.getElementById('player')) return;
  const player = document.createElement('section');
  player.id = 'player';
  player.className = 'player';
  player.innerHTML = `
    <div class='player-meta'>
      <img id='playerCover' alt='Текущий трек' />
      <div>
        <strong id='playerTitle'>Выберите трек</strong>
        <div class='time'><span id='currentTime'>0:00</span> / <span id='duration'>0:00</span></div>
      </div>
    </div>
    <div class='player-controls'>
      <button id='prevBtn' aria-label='Предыдущий'>◀</button>
      <button id='playBtn' aria-label='Play/Pause'>▶</button>
      <button id='nextBtn' aria-label='Следующий'>▶▶</button>
      <input id='seekBar' type='range' min='0' max='100' value='0' />
    </div>
  `;
  document.body.append(player);

  document.getElementById('playBtn').onclick = () => {
    if (!state.playerQueue.length) return;
    if (audio.paused) audio.play();
    else audio.pause();
    updatePlayButton();
  };

  document.getElementById('prevBtn').onclick = () => {
    if (!state.playerQueue.length) return;
    state.currentTrackIndex = (state.currentTrackIndex - 1 + state.playerQueue.length) % state.playerQueue.length;
    playCurrentTrack();
  };

  document.getElementById('nextBtn').onclick = () => {
    if (!state.playerQueue.length) return;
    state.currentTrackIndex = (state.currentTrackIndex + 1) % state.playerQueue.length;
    playCurrentTrack();
  };

  document.getElementById('seekBar').addEventListener('input', (event) => {
    if (audio.duration) {
      audio.currentTime = (Number(event.target.value) / 100) * audio.duration;
    }
  });

  audio.addEventListener('timeupdate', () => {
    document.getElementById('currentTime').textContent = formatTime(audio.currentTime);
    document.getElementById('duration').textContent = formatTime(audio.duration);
    const progress = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
    document.getElementById('seekBar').value = String(progress);
  });

  audio.addEventListener('ended', () => {
    document.getElementById('nextBtn').click();
  });

  audio.addEventListener('play', updatePlayButton);
  audio.addEventListener('pause', updatePlayButton);
};

const updatePlayButton = () => {
  const btn = document.getElementById('playBtn');
  if (btn) btn.textContent = audio.paused ? '▶' : '⏸';
};

const playCurrentTrack = () => {
  const track = state.playerQueue[state.currentTrackIndex];
  if (!track) return;

  audio.src = track.audioUrl;
  audio.play().catch(() => null);

  document.getElementById('playerCover').src = track.cover;
  document.getElementById('playerTitle').textContent = track.title;
  updatePlayButton();
};

const navigate = async (type, id) => {
  if (type === 'home') {
    state.currentSection = 'home';
    renderHome();
  } else if (type === 'release') {
    state.currentSection = '';
    await renderRelease(id);
  } else {
    state.currentSection = type;
    renderSection(type);
  }
  setActiveNav();
};

const init = async () => {
  const response = await fetch('/api/site-data');
  state.data = await response.json();

  ensurePlayer();
  renderNav();
  navigate('home');
};

init();

/* 45 Devocionais em Áudio — lógica do frontend (HTML/CSS/JS puro).
   Todo o conteúdo dos devocionais vem de data/days.json.
   Sessão do usuário e do admin guardadas em localStorage. */

(function () {
  'use strict';

  var NETWORK_ERROR = 'Não foi possível conectar. Tente novamente.';
  var NOT_RELEASED =
    'Esse número ainda não foi liberado. Se você já pagou, fale com a gente no WhatsApp.';
  var PAYMENT_PROCESSING =
    'Estamos confirmando seu pagamento. Aguarde alguns instantes e toque em Entrar novamente.';
  var CONFIRMING_PAYMENT =
    'Estamos confirmando seu pagamento com a Cakto. Só um instante…';
  var TOO_MANY_ATTEMPTS =
    'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
  var ADMIN_HASH = '#jasson-99a0f012';
  var TOKEN_KEY = 'dev45_token';
  var PHONE_KEY = 'dev45_phone';
  var ADMIN_TOKEN_KEY = 'dev45_admin_token';

  var STAGES = [
    { stage: 1, name: 'Etapa 1 — Fundação', range: 'Dias 1 a 15', from: 1, to: 15 },
    { stage: 2, name: 'Etapa 2 — Coração e caráter', range: 'Dias 16 a 30', from: 16, to: 30 },
    { stage: 3, name: 'Etapa 3 — Rumo à consagração', range: 'Dias 31 a 45', from: 31, to: 45 }
  ];

  var days = [];
  var completed = []; // array de números de dias concluídos
  var currentDay = null;
  var userToken = localStorage.getItem(TOKEN_KEY) || '';
  var fromPayment = false;
  var adminToken = localStorage.getItem(ADMIN_TOKEN_KEY) || '';
  var confirmTimer = null;   // nova tentativa automática após voltar do checkout
  var confirmTries = 0;      // máximo de 2 tentativas extras

  /* ---------- Atalhos de DOM ---------- */
  function $(id) { return document.getElementById(id); }

  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }

  function showError(el, msg) {
    el.textContent = msg;
    show(el);
  }
  function hideError(el) {
    el.textContent = '';
    hide(el);
  }

  /* ---------- Telas ---------- */
  var SCREENS = ['screen-login', 'screen-journey', 'screen-day', 'screen-celebration', 'screen-admin'];

  function animateScreen(id) {
    if (!window.gsap || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
    var screen = $(id);
    var targets;

    if (id === 'screen-journey') {
      targets = screen.querySelectorAll('.progress-wrap, .stage');
    } else if (id === 'screen-day') {
      targets = screen.querySelectorAll('#btn-back-journey, .day-card');
    } else {
      targets = screen.querySelectorAll('.card, .admin-top');
    }

    window.gsap.fromTo(targets,
      { autoAlpha: 0, y: 14 },
      { autoAlpha: 1, y: 0, duration: 0.48, stagger: 0.055, ease: 'power3.out', clearProps: 'transform,opacity,visibility' }
    );
  }

  function showScreen(id) {
    SCREENS.forEach(function (s) {
      if (s === id) { show($(s)); } else { hide($(s)); }
    });
    var onUserScreens = id === 'screen-journey' || id === 'screen-day' || id === 'screen-celebration';
    if (onUserScreens && userToken) { show($('btn-logout')); } else { hide($('btn-logout')); }
    window.scrollTo(0, 0);
    window.requestAnimationFrame(function () { animateScreen(id); });
  }

  /* ---------- Utilidades ---------- */
  function onlyDigits(value) { return (value || '').replace(/\D/g, ''); }

  function formatPhone(digits) {
    digits = onlyDigits(digits).slice(0, 11);
    if (digits.length === 0) { return ''; }
    if (digits.length <= 2) { return '(' + digits; }
    if (digits.length <= 6) { return '(' + digits.slice(0, 2) + ') ' + digits.slice(2); }
    if (digits.length <= 10) {
      return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 6) + '-' + digits.slice(6);
    }
    return '(' + digits.slice(0, 2) + ') ' + digits.slice(2, 7) + '-' + digits.slice(7);
  }

  function applyPhoneMask(input) {
    input.addEventListener('input', function () {
      var start = input.selectionStart;
      var before = input.value.length;
      input.value = formatPhone(input.value);
      var diff = input.value.length - before;
      try { input.setSelectionRange(start + diff, start + diff); } catch (e) { /* ignora */ }
      resetPaymentRetry();
    });
  }

  function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) { seconds = 0; }
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function isCompleted(day) { return completed.indexOf(day) !== -1; }

  function isAvailable(day) {
    if (day === 1) { return true; }
    return isCompleted(day - 1);
  }

  /* ---------- API ---------- */
  function apiFetch(path, options) {
    return fetch(path, options).catch(function () {
      throw new Error(NETWORK_ERROR);
    });
  }

  function authHeaders(token) {
    return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
  }

  /* ---------- Carregar days.json ---------- */
  function loadDays() {
    return fetch('data/days.json')
      .then(function (res) {
        if (!res.ok) { throw new Error(NETWORK_ERROR); }
        return res.json();
      })
      .then(function (data) {
        days = Array.isArray(data) ? data.slice().sort(function (a, b) { return a.day - b.day; }) : [];
      })
      .catch(function () {
        days = [];
        showError($('login-error'), NETWORK_ERROR);
      });
  }

  /* ---------- Login do usuário ---------- */
  function doLogin(phoneDigits) {
    var btn = $('btn-login');
    btn.disabled = true;
    hideError($('login-error'));
    return apiFetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phoneDigits })
    })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) {
          resetPaymentRetry();
          userToken = data.token;
          localStorage.setItem(TOKEN_KEY, userToken);
          localStorage.setItem(PHONE_KEY, data.phone || phoneDigits);
          completed = Array.isArray(data.completed) ? data.completed : [];
          renderJourney();
          showScreen('screen-journey');
        } else if (data && data.error === 'too_many_attempts') {
          resetPaymentRetry();
          showError($('login-error'), TOO_MANY_ATTEMPTS);
        } else if (fromPayment && schedulePaymentRetry(phoneDigits)) {
          showError($('login-error'), CONFIRMING_PAYMENT);
        } else if (fromPayment) {
          showError($('login-error'), PAYMENT_PROCESSING);
        } else {
          showError($('login-error'), NOT_RELEASED);
        }
      })
      .catch(function (err) {
        showError($('login-error'), err.message || NETWORK_ERROR);
      })
      .finally(function () { btn.disabled = false; });
  }

  // Enquanto o webhook da Cakto não chega, o login ainda responde "não liberado".
  // Em vez de pedir que a compradora toque em "Entrar" de novo, tentamos sozinhas
  // mais duas vezes, com folga para não esbarrar no limite de tentativas.
  function schedulePaymentRetry(phoneDigits) {
    if (confirmTimer || confirmTries >= 2) { return false; }
    confirmTries += 1;
    var delay = confirmTries === 1 ? 5000 : 8000;
    confirmTimer = setTimeout(function () {
      confirmTimer = null;
      if (onlyDigits($('input-phone').value) !== phoneDigits) { resetPaymentRetry(); return; }
      if (!document.getElementById('screen-login') || $('screen-login').classList.contains('hidden')) { return; }
      doLogin(phoneDigits);
    }, delay);
    return true;
  }

  function cancelPaymentRetry() {
    if (confirmTimer) { clearTimeout(confirmTimer); }
    confirmTimer = null;
  }

  function resetPaymentRetry() {
    cancelPaymentRetry();
    confirmTries = 0;
  }

  function refreshProgress() {
    return apiFetch('/api/progress', { headers: authHeaders(userToken) })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) {
          completed = Array.isArray(data.completed) ? data.completed : [];
          return true;
        }
        return false;
      })
      .catch(function () { return false; });
  }

  function logoutUser() {
    userToken = '';
    completed = [];
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(PHONE_KEY);
    stopAudio();
    showScreen('screen-login');
  }

  /* ---------- Jornada ---------- */
  function renderJourney() {
    var total = days.length || 45;
    var done = completed.length;
    $('progress-text').textContent = done + ' de ' + total + ' dias concluídos';
    $('progress-fill').style.width = total ? Math.round((done / total) * 100) + '%' : '0%';

    var wrap = $('journey-stages');
    wrap.innerHTML = '';

    STAGES.forEach(function (st) {
      var stageDiv = document.createElement('div');
      stageDiv.className = 'stage';

      var title = document.createElement('h2');
      title.className = 'stage-title';
      title.textContent = st.name;
      stageDiv.appendChild(title);

      var range = document.createElement('p');
      range.className = 'stage-range';
      range.textContent = st.range;
      stageDiv.appendChild(range);

      var grid = document.createElement('div');
      grid.className = 'days-grid';

      for (var d = st.from; d <= st.to; d++) {
        (function (dayNum) {
          var day = days.filter(function (x) { return x.day === dayNum; })[0];
          var btn = document.createElement('button');
          btn.type = 'button';
          var doneDay = isCompleted(dayNum);
          var avail = isAvailable(dayNum);
          btn.className = 'day-btn ' + (doneDay ? 'completed' : avail ? 'available' : 'locked');
          btn.disabled = !avail && !doneDay;

          var num = document.createElement('span');
          num.className = 'day-num';
          num.textContent = 'Dia ' + dayNum;
          btn.appendChild(num);

          var theme = document.createElement('span');
          theme.className = 'day-theme';
          theme.textContent = day ? day.theme : '';
          btn.appendChild(theme);

          var status = document.createElement('span');
          status.className = 'day-status';
          status.textContent = doneDay ? '✓ Concluído' : avail ? 'Disponível' : '🔒';
          btn.appendChild(status);

          if (avail || doneDay) {
            btn.addEventListener('click', function () { openDay(dayNum); });
          }
          grid.appendChild(btn);
        })(d);
      }

      stageDiv.appendChild(grid);
      wrap.appendChild(stageDiv);
    });
  }

  /* ---------- Tela do dia / player ---------- */
  var audio = null;

  function stopAudio() {
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    updatePlayPauseIcon(false);
  }

  function updatePlayPauseIcon(playing) {
    if (playing) {
      hide($('icon-play'));
      show($('icon-pause'));
    } else {
      show($('icon-play'));
      hide($('icon-pause'));
    }
  }

  function updateAudioTime() {
    var cur = audio.currentTime || 0;
    var dur = audio.duration || 0;
    $('audio-time').textContent = formatTime(cur) + ' / ' + formatTime(dur);
    var pct = dur > 0 ? (cur / dur) * 100 : 0;
    $('audio-progress-fill').style.width = pct + '%';
    $('audio-progress').setAttribute('aria-valuenow', String(Math.round(pct)));
  }

  function openDay(dayNum) {
    var day = days.filter(function (x) { return x.day === dayNum; })[0];
    if (!day) { return; }
    if (!isAvailable(dayNum) && !isCompleted(dayNum)) { return; }

    currentDay = dayNum;
    stopAudio();

    $('day-title').textContent = 'Dia ' + day.day + ' — ' + day.theme;
    $('day-welcome').textContent = day.welcome || '';
    $('day-verse-ref').textContent = day.verse_ref || '';
    $('day-verse-text').textContent = day.verse_text || '';
    $('day-prayer').textContent = day.prayer || '';
    $('day-challenge').textContent = day.challenge || '';

    var refl = $('day-reflection');
    refl.innerHTML = '';
    (day.reflection || []).forEach(function (para) {
      var p = document.createElement('p');
      p.textContent = para;
      refl.appendChild(p);
    });

    audio.src = day.audio;
    audio.playbackRate = parseFloat($('select-speed').value) || 1;
    audio.load();
    updateAudioTime();
    updatePlayPauseIcon(false);
    hideError($('day-error'));

    var btnComplete = $('btn-complete');
    if (isCompleted(dayNum)) {
      btnComplete.textContent = 'Dia ' + dayNum + ' concluído ✓';
      btnComplete.disabled = true;
    } else {
      btnComplete.disabled = false;
      btnComplete.textContent = dayNum === 45
        ? 'Concluir o propósito'
        : 'Concluir o Dia ' + dayNum + ' e desbloquear o Dia ' + (dayNum + 1);
    }

    var btnNext = $('btn-next-day');
    if (isCompleted(dayNum) && dayNum < 45 && isAvailable(dayNum + 1)) {
      btnNext.textContent = 'Ir para o Dia ' + (dayNum + 1);
      show(btnNext);
    } else {
      hide(btnNext);
    }

    showScreen('screen-day');
  }

  function togglePlayPause() {
    if (!audio || !audio.src) { return; }
    if (audio.paused) {
      audio.play().catch(function () {
        showError($('day-error'), NETWORK_ERROR);
      });
    } else {
      audio.pause();
    }
  }

  function seekAudio(seconds) {
    if (!audio || !isFinite(audio.duration)) { return; }
    audio.currentTime = Math.min(Math.max(0, audio.currentTime + seconds), audio.duration);
  }

  function seekFromBar(clientX) {
    if (!audio || !isFinite(audio.duration)) { return; }
    var bar = $('audio-progress');
    var rect = bar.getBoundingClientRect();
    var ratio = (clientX - rect.left) / rect.width;
    ratio = Math.min(Math.max(0, ratio), 1);
    audio.currentTime = ratio * audio.duration;
  }

  function completeDay() {
    if (currentDay === null) { return; }
    var dayNum = currentDay;
    var btn = $('btn-complete');
    btn.disabled = true;
    hideError($('day-error'));
    apiFetch('/api/complete', {
      method: 'POST',
      headers: authHeaders(userToken),
      body: JSON.stringify({ day: dayNum })
    })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) {
          completed = Array.isArray(data.completed) ? data.completed : completed;
          if (dayNum === 45) {
            renderJourney();
            showScreen('screen-celebration');
          } else {
            openDay(dayNum); // re-renderiza: botão concluído + "Ir para o Dia N+1"
            renderJourney();
          }
        } else if (data && data.error === 'out_of_order') {
          showError($('day-error'), 'Conclua os dias anteriores antes deste.');
          btn.disabled = false;
        } else {
          showError($('day-error'), 'Não foi possível concluir o dia. Tente novamente.');
          btn.disabled = false;
        }
      })
      .catch(function (err) {
        showError($('day-error'), err.message || NETWORK_ERROR);
        btn.disabled = false;
      });
  }

  /* ---------- Celebração / recomeçar ---------- */
  function restartJourney() {
    if (!window.confirm('Tem certeza que deseja recomeçar a jornada do Dia 1? Seu progresso será zerado.')) {
      return;
    }
    hideError($('restart-error'));
    apiFetch('/api/restart', { method: 'POST', headers: authHeaders(userToken) })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) {
          completed = [];
          renderJourney();
          showScreen('screen-journey');
        } else {
          showError($('restart-error'), 'Não foi possível recomeçar. Tente novamente.');
        }
      })
      .catch(function (err) {
        showError($('restart-error'), err.message || NETWORK_ERROR);
      });
  }

  /* ---------- Admin ---------- */
  function openAdmin() {
    showScreen('screen-admin');
    if (adminToken) {
      loadBuyers();
    } else {
      show($('admin-pin-view'));
      hide($('admin-panel-view'));
    }
  }

  function closeAdmin() {
    // Limpa o hash do endereço ao sair da área do admin.
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (userToken) {
      renderJourney();
      showScreen('screen-journey');
    } else {
      showScreen('screen-login');
    }
  }

  function adminLogin(pin) {
    hideError($('admin-pin-error'));
    apiFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: pin })
    })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok && data.adminToken) {
          adminToken = data.adminToken;
          localStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
          loadBuyers();
        } else {
          showError($('admin-pin-error'), 'PIN incorreto. Tente novamente.');
        }
      })
      .catch(function (err) {
        showError($('admin-pin-error'), err.message || NETWORK_ERROR);
      });
  }

  function loadBuyers() {
    hideError($('admin-error'));
    apiFetch('/api/admin/buyers', { headers: authHeaders(adminToken) })
      .then(function (res) {
        if (res.status === 401 || res.status === 403) {
          adminToken = '';
          localStorage.removeItem(ADMIN_TOKEN_KEY);
          show($('admin-pin-view'));
          hide($('admin-panel-view'));
          return null;
        }
        return res.json().catch(function () { return {}; });
      })
      .then(function (data) {
        if (!data) { return; }
        if (data.ok) {
          show($('admin-panel-view'));
          hide($('admin-pin-view'));
          renderBuyers(Array.isArray(data.buyers) ? data.buyers : []);
        } else {
          showError($('admin-error'), 'Não foi possível carregar as compradoras.');
        }
      })
      .catch(function (err) {
        showError($('admin-error'), err.message || NETWORK_ERROR);
      });
  }

  function renderBuyers(buyers) {
    var list = $('buyers-list');
    list.innerHTML = '';
    if (buyers.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'empty-list';
      empty.textContent = 'Nenhuma compradora liberada ainda.';
      list.appendChild(empty);
      return;
    }

    buyers.forEach(function (b) {
      var card = document.createElement('div');
      card.className = 'card buyer-card';

      var phoneEl = document.createElement('p');
      phoneEl.className = 'buyer-phone';
      phoneEl.textContent = formatPhone(b.phone) || b.phone;
      card.appendChild(phoneEl);

      if (b.name) {
        var nameEl = document.createElement('p');
        nameEl.className = 'buyer-name';
        nameEl.textContent = b.name;
        card.appendChild(nameEl);
      }

      var meta = document.createElement('p');
      meta.className = 'buyer-meta';
      var count = (typeof b.completed_count === 'number') ? b.completed_count : 0;
      meta.textContent = count + ' de 45 dias concluídos — ';
      var status = document.createElement('span');
      status.className = 'buyer-status ' + (b.paused ? 'paused' : 'active');
      status.textContent = b.paused ? 'Pausada' : 'Liberada';
      meta.appendChild(status);
      card.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'buyer-actions';

      var btnPause = document.createElement('button');
      btnPause.type = 'button';
      btnPause.className = 'btn btn-secondary btn-small';
      btnPause.textContent = b.paused ? 'Retomar acesso' : 'Pausar acesso';
      btnPause.addEventListener('click', function () {
        buyerAction(b.phone, b.paused ? 'unpause' : 'pause');
      });
      actions.appendChild(btnPause);

      var btnReset = document.createElement('button');
      btnReset.type = 'button';
      btnReset.className = 'btn btn-secondary btn-small';
      btnReset.textContent = 'Reiniciar progresso';
      btnReset.addEventListener('click', function () {
        if (window.confirm('Reiniciar o progresso desta compradora? Os dias concluídos serão zerados.')) {
          buyerAction(b.phone, 'reset');
        }
      });
      actions.appendChild(btnReset);

      var btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'btn btn-secondary btn-small';
      btnCopy.textContent = 'Copiar mensagem do WhatsApp';
      btnCopy.addEventListener('click', function () { copyBuyerMessage(b.phone, btnCopy); });
      actions.appendChild(btnCopy);

      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  function buyerAction(phone, action) {
    hideError($('admin-error'));
    apiFetch('/api/admin/buyers/action', {
      method: 'POST',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ phone: phone, action: action })
    })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) { loadBuyers(); }
        else { showError($('admin-error'), 'Não foi possível concluir a ação. Tente novamente.'); }
      })
      .catch(function (err) {
        showError($('admin-error'), err.message || NETWORK_ERROR);
      });
  }

  function copyBuyerMessage(phone, btn) {
    var msg = 'Olá! Seu acesso aos 45 Devocionais em Áudio está liberado! ' +
      'Para entrar, abra o link da plataforma: ' + window.location.origin +
      ' e digite o seu número de WhatsApp: ' + phone +
      '. Comece hoje pelo Dia 1. Deus te abençoe!';
    var done = function () {
      var original = btn.textContent;
      btn.textContent = 'Mensagem copiada ✓';
      setTimeout(function () { btn.textContent = original; }, 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(done, function () { fallbackCopy(msg, done); });
    } else {
      fallbackCopy(msg, done);
    }
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignora */ }
    document.body.removeChild(ta);
    done();
  }

  function createBuyer(phoneDigits, name) {
    hideError($('new-buyer-error'));
    hide($('new-buyer-ok'));
    apiFetch('/api/admin/buyers', {
      method: 'POST',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ phone: phoneDigits, name: name || '' })
    })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok) {
          $('input-buyer-phone').value = '';
          $('input-buyer-name').value = '';
          var ok = $('new-buyer-ok');
          ok.textContent = 'Compradora liberada com sucesso!';
          show(ok);
          loadBuyers();
        } else {
          showError($('new-buyer-error'), 'Não foi possível liberar a compradora. Verifique o número e tente novamente.');
        }
      })
      .catch(function (err) {
        showError($('new-buyer-error'), err.message || NETWORK_ERROR);
      });
  }

  /* ---------- Acesso secreto ao admin: hash ou 5 toques no título ---------- */
  function checkAdminHash() {
    if (window.location.hash === ADMIN_HASH) {
      openAdmin();
      return true;
    }
    return false;
  }

  var titleTaps = 0;
  var titleTapTimer = null;
  function onTitleTap() {
    titleTaps += 1;
    if (titleTapTimer) { clearTimeout(titleTapTimer); }
    titleTapTimer = setTimeout(function () { titleTaps = 0; }, 2500);
    if (titleTaps >= 5) {
      titleTaps = 0;
      openAdmin();
    }
  }

  /* ---------- Inicialização ---------- */
  function init() {
    audio = $('audio-player');
    applyPhoneMask($('input-phone'));
    applyPhoneMask($('input-buyer-phone'));

    // Quem volta do checkout chega em "/?pagamento=1" (a InfinitePay acrescenta
    // order_nsu, slug, receipt_url, etc.) ou direto de pay.cakto.com.br.
    // Mostra o aviso e limpa esses parâmetros da URL, para não repetir o
    // aviso ao recarregar nem deixar o link do comprovante na barra.
    try {
      var params = new URLSearchParams(window.location.search);
      var fromCheckout =
        params.get('pagamento') === '1' ||
        (params.has('order_nsu') && params.has('receipt_url')) ||
        /(^|\.)cakto\.com\.br$/i.test(referrerHost());
      if (fromCheckout) {
        fromPayment = true;
        $('paid-notice').classList.remove('hidden');
        $('input-phone').focus();
        ['pagamento', 'order_nsu', 'slug', 'receipt_url', 'capture_method', 'transaction_nsu'].forEach(function (key) {
          params.delete(key);
        });
        var query = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
      }
    } catch (err) {
      // Navegador antigo ou URL estranha: segue sem o aviso.
    }

    function referrerHost() {
      try { return new URL(document.referrer).hostname; } catch (e) { return ''; }
    }

    $('form-login').addEventListener('submit', function (e) {
      e.preventDefault();
      cancelPaymentRetry();
      var digits = onlyDigits($('input-phone').value);
      if (digits.length < 10 || digits.length > 11) {
        showError($('login-error'), 'Digite o número de WhatsApp com DDD (10 ou 11 dígitos).');
        return;
      }
      doLogin(digits);
    });

    $('btn-logout').addEventListener('click', logoutUser);
    $('btn-back-journey').addEventListener('click', function () {
      stopAudio();
      renderJourney();
      showScreen('screen-journey');
    });

    $('btn-playpause').addEventListener('click', togglePlayPause);
    $('btn-rewind').addEventListener('click', function () { seekAudio(-15); });
    $('btn-forward').addEventListener('click', function () { seekAudio(15); });
    audio.addEventListener('play', function () { updatePlayPauseIcon(true); });
    audio.addEventListener('pause', function () { updatePlayPauseIcon(false); });
    audio.addEventListener('ended', function () { updatePlayPauseIcon(false); });
    audio.addEventListener('timeupdate', updateAudioTime);
    audio.addEventListener('loadedmetadata', updateAudioTime);

    $('audio-progress').addEventListener('click', function (e) { seekFromBar(e.clientX); });
    $('audio-progress').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { seekAudio(-15); }
      if (e.key === 'ArrowRight') { seekAudio(15); }
    });

    $('select-speed').addEventListener('change', function () {
      audio.playbackRate = parseFloat($('select-speed').value) || 1;
    });

    $('btn-complete').addEventListener('click', completeDay);
    $('btn-next-day').addEventListener('click', function () {
      if (currentDay !== null && currentDay < 45) { openDay(currentDay + 1); }
    });

    $('btn-celebration-journey').addEventListener('click', function () {
      renderJourney();
      showScreen('screen-journey');
    });
    $('btn-restart').addEventListener('click', restartJourney);

    $('form-admin-pin').addEventListener('submit', function (e) {
      e.preventDefault();
      adminLogin($('input-pin').value);
    });
    $('btn-admin-logout').addEventListener('click', function () {
      adminToken = '';
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      closeAdmin();
    });
    $('form-new-buyer').addEventListener('submit', function (e) {
      e.preventDefault();
      var digits = onlyDigits($('input-buyer-phone').value);
      if (digits.length < 10 || digits.length > 11) {
        showError($('new-buyer-error'), 'Digite o número de WhatsApp com DDD (10 ou 11 dígitos).');
        return;
      }
      createBuyer(digits, $('input-buyer-name').value.trim());
    });

    $('app-title').addEventListener('click', onTitleTap);
    window.addEventListener('hashchange', function () { checkAdminHash(); });

    loadDays().then(function () {
      if (checkAdminHash()) { return; }
      if (userToken) {
        refreshProgress().then(function (ok) {
          if (ok) {
            renderJourney();
            showScreen('screen-journey');
          } else {
            userToken = '';
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(PHONE_KEY);
            showScreen('screen-login');
          }
        });
      } else {
        showScreen('screen-login');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();

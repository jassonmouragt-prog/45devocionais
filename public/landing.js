(function () {
  'use strict';

  function formatTime(value) {
    if (!isFinite(value)) return '0:00';
    var minutes = Math.floor(value / 60);
    var seconds = Math.floor(value % 60);
    return minutes + ':' + (seconds < 10 ? '0' : '') + seconds;
  }

  var audio = document.getElementById('audio');
  var playBtn = document.getElementById('play-btn');
  var playIcon = document.getElementById('play-icon');
  var pauseIcon = document.getElementById('pause-icon');
  var seek = document.getElementById('seek');
  var fill = document.getElementById('audio-fill');
  var time = document.getElementById('time');
  var duration = document.getElementById('duration');

  function setPlaying(playing) {
    playIcon.hidden = playing;
    pauseIcon.hidden = !playing;
    playBtn.setAttribute('aria-label', playing ? 'Pausar o Dia 1' : 'Reproduzir o Dia 1');
  }

  playBtn.addEventListener('click', function () {
    if (audio.paused) audio.play().catch(function () {}); else audio.pause();
  });
  audio.addEventListener('play', function () { setPlaying(true); });
  audio.addEventListener('pause', function () { setPlaying(false); });
  audio.addEventListener('ended', function () { setPlaying(false); });
  audio.addEventListener('loadedmetadata', function () { duration.textContent = formatTime(audio.duration); });
  audio.addEventListener('timeupdate', function () {
    var pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
    seek.value = pct;
    fill.style.width = pct + '%';
    time.textContent = formatTime(audio.currentTime);
  });
  seek.addEventListener('input', function () {
    if (audio.duration) audio.currentTime = (Number(seek.value) / 100) * audio.duration;
  });

  var form = document.getElementById('checkout-form');
  var phoneInput = document.getElementById('checkout-phone');
  var submit = document.getElementById('checkout-submit');
  var error = document.getElementById('checkout-error');
  var submitHtml = submit.innerHTML;
  function digits(value) { return (value || '').replace(/\D/g, ''); }
  function normalizePhone(value) {
    var d = digits(value);
    if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
    return d.slice(0, 11);
  }
  function mask(value) {
    var d = normalizePhone(value);
    if (!d) return '';
    if (d.length <= 2) return '(' + d;
    if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
    if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  }
  function showError(message) { error.textContent = message; error.hidden = false; }
  function clearError() { error.textContent = ''; error.hidden = true; }
  phoneInput.addEventListener('input', function () { phoneInput.value = mask(phoneInput.value); clearError(); });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearError();
    var phone = normalizePhone(phoneInput.value);
    if (phone.length < 10 || phone.length > 11) {
      showError('Digite seu WhatsApp com DDD (10 ou 11 dígitos).');
      phoneInput.focus();
      return;
    }
    submit.disabled = true;
    submit.textContent = 'Abrindo pagamento…';
    fetch('/api/checkout/infinitepay', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: phone })
    })
      .then(function (response) { return response.json().catch(function () { return {}; }); })
      .then(function (data) {
        if (data && data.ok && data.url) { window.location.href = data.url; return; }
        throw new Error((data && data.message) || 'Não foi possível abrir o pagamento. Tente novamente.');
      })
      .catch(function (err) {
        submit.disabled = false;
        submit.innerHTML = submitHtml;
        showError((err && err.message) || 'Não foi possível abrir o pagamento. Tente novamente.');
      });
  });

  var mobileCta = document.getElementById('mobile-cta');
  var offer = document.getElementById('preco');
  var heroAction = document.querySelector('.hero-actions');
  if ('IntersectionObserver' in window) {
    var heroVisible = true;
    var offerVisible = false;
    function updateMobileCta() { mobileCta.classList.toggle('is-visible', !heroVisible && !offerVisible); }
    new IntersectionObserver(function (entries) { heroVisible = entries[0].isIntersecting; updateMobileCta(); }).observe(heroAction);
    new IntersectionObserver(function (entries) { offerVisible = entries[0].isIntersecting; updateMobileCta(); }).observe(offer);
  }

  if (!window.gsap || !window.ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  var mm = gsap.matchMedia();
  mm.add({ reduce: '(prefers-reduced-motion: reduce)', desktop: '(min-width: 780px)' }, function (context) {
    if (context.conditions.reduce) return;
    gsap.timeline({ defaults: { ease: 'power3.out' } })
      .from('.nav-inner', { autoAlpha: 0, y: -10, duration: 0.5 })
      .from('[data-hero]', { autoAlpha: 0, y: 22, duration: 0.65, stagger: 0.08 }, '-=0.18')
      .from('[data-visual]', { autoAlpha: 0, y: 22, scale: 0.975, duration: 0.75 }, '-=0.48');
    gsap.utils.toArray('.reveal').forEach(function (el) {
      gsap.from(el, { autoAlpha: 0, y: 26, duration: 0.72, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 84%', once: true } });
    });
    ScrollTrigger.batch('.reveal-card', {
      start: 'top 88%', once: true,
      onEnter: function (batch) { gsap.from(batch, { autoAlpha: 0, y: 22, duration: 0.62, stagger: 0.07, ease: 'power3.out' }); }
    });
    if (context.conditions.desktop) {
      gsap.to('.ritual-card', { y: -22, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 } });
    }
  });
})();

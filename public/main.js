/* ХРУМ — жизнь персонажа: смена настроений, реплики, слежение за курсором,
   моргание, реакция на тык. */

(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const template = document.getElementById('char-template');

  // Лица, между которыми существо переключается само, когда его не трогают.
  const IDLE_MOODS = ['idle', 'smile', 'hmm', 'silly'];
  const IDLE_MIN = 2200;
  const IDLE_MAX = 4200;

  // Пороги раздражения по числу кликов подряд.
  const RAGE_AT = 7;
  const RAGE_HARD = 10;

  // Сколько нужно НЕ трогать существо, чтобы оно остыло. Пока по нему кликают,
  // таймер сбрасывается на каждом клике — состояние держится, а не тикает
  // от первого нажатия.
  const COOLDOWN_SOFT = 1800;
  const COOLDOWN_RAGE = 3200;

  // Когда предложить кликнуть, если посетитель ещё ни разу не трогал.
  const HINT_AFTER = 3500;

  // Насколько далеко зрачок может уехать от центра белка: доля от свободного
  // места между краем зрачка и краем белка. Меньше 1, чтобы зрачок никогда
  // не касался края даже в крайнем положении.
  const TRAVEL = 0.86;

  // Дистанция в px, на которой взгляд выкручивается на максимум.
  const FULL_LOOK_AT = 240;

  function createChar(host, { clickable, speech }) {
    if (!host || !template) return null;

    host.prepend(template.content.cloneNode(true));

    const figure = host.querySelector('.char-figure');
    const bubble = speech ? host.querySelector(speech) : null;
    const bubbleText = bubble ? bubble.querySelector('span') : null;
    const faces = new Map(
      [...host.querySelectorAll('.char-body')].map((img) => [img.dataset.mood, img]),
    );
    const eyes = [...host.querySelectorAll('.eye')].map((eye) => ({
      el: eye,
      pupil: eye.querySelector('.pupil'),
      lid: eye.querySelector('.lid'),
    }));

    let mood = 'idle';
    let idleTimer = null;
    let cooldownTimer = null;
    let hintTimer = null;
    let clicks = 0;
    let everClicked = false;

    function setFace(next) {
      if (next === mood || !faces.has(next)) return;
      faces.get(mood).classList.remove('is-active');
      faces.get(next).classList.add('is-active');
      mood = next;
    }

    function say(text, { cross = false, hint = false } = {}) {
      if (!bubble) return;
      bubbleText.textContent = text;
      bubble.classList.toggle('is-cross', cross);
      bubble.classList.toggle('is-hint', hint);
      bubble.classList.add('is-visible');
    }

    function hush() {
      if (!bubble) return;
      bubble.classList.remove('is-visible', 'is-hint', 'is-cross');
    }

    // «Мешок»: лица тасуются и разбираются по одному, пока не кончатся.
    // Чистый random давал перекос — одно лицо выпадало через раз,
    // другое не появлялось минутами.
    let bag = [];

    function nextIdleMood() {
      if (!bag.length) {
        bag = IDLE_MOODS.filter((m) => m !== mood);
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [bag[i], bag[j]] = [bag[j], bag[i]];
        }
      }
      return bag.pop();
    }

    function scheduleIdle(delay) {
      clearTimeout(idleTimer);
      if (reduced) return;
      const wait = delay ?? IDLE_MIN + Math.random() * (IDLE_MAX - IDLE_MIN);
      idleTimer = setTimeout(() => {
        setFace(nextIdleMood());
        scheduleIdle();
      }, wait);
    }

    // Отойти можно только в тишине: вызывается, когда по существу
    // перестали кликать на достаточно долгий срок.
    function cooldown() {
      clicks = 0;
      hush();
      setFace('idle');
      scheduleIdle();
    }

    function lookAt(x, y) {
      for (const eye of eyes) {
        const box = eye.el.getBoundingClientRect();
        if (!box.width) continue;

        const pupilBox = eye.pupil.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;

        // Ход считается по каждой оси отдельно: белки не круглые, общий
        // радиус выпустил бы зрачок за край по вертикали.
        const maxX = ((box.width - pupilBox.width) / 2) * TRAVEL;
        const maxY = ((box.height - pupilBox.height) / 2) * TRAVEL;

        const angle = Math.atan2(y - cy, x - cx);
        const reach = Math.min(Math.hypot(x - cx, y - cy) / FULL_LOOK_AT, 1);

        eye.pupil.style.transform =
          `translate(${Math.cos(angle) * maxX * reach}px, ` +
          `${Math.sin(angle) * maxY * reach}px)`;
      }
    }

    function setMood(next) {
      host.classList.remove('is-eager', 'is-sad');
      if (next === 'eager') host.classList.add('is-eager');
      if (next === 'sad') host.classList.add('is-sad');
    }

    function blink() {
      for (const eye of eyes) {
        eye.lid.classList.add('is-blinking');
        setTimeout(() => eye.lid.classList.remove('is-blinking'), 150);
      }
      setTimeout(blink, 3000 + Math.random() * 4000);
    }

    function burst(event, symbols) {
      const rect = host.getBoundingClientRect();
      const originX = event.clientX - rect.left;
      const originY = event.clientY - rect.top;

      for (let i = 0; i < 5; i++) {
        const particle = document.createElement('span');
        particle.className = 'particle';
        particle.textContent = symbols[i % symbols.length];
        particle.style.left = `${originX}px`;
        particle.style.top = `${originY}px`;
        particle.style.setProperty('--dx', `${(Math.random() - 0.5) * 140}px`);
        particle.style.animationDelay = `${i * 40}ms`;
        host.appendChild(particle);
        setTimeout(() => particle.remove(), 1200);
      }
    }

    function poke(event) {
      figure.classList.remove('is-poked');
      void figure.offsetWidth; // рестарт анимации
      figure.classList.add('is-poked');

      everClicked = true;
      clearTimeout(hintTimer);
      clicks += 1;

      // Ротация настроений на паузе, пока с существом взаимодействуют.
      clearTimeout(idleTimer);
      clearTimeout(cooldownTimer);

      let wait = COOLDOWN_SOFT;

      if (clicks >= RAGE_HARD) {
        setFace('annoyed');
        say('Эй, хватит :(', { cross: true });
        burst(event, ['😤', '💢']);
        wait = COOLDOWN_RAGE;
      } else if (clicks >= RAGE_AT) {
        setFace('annoyed');
        say('Достаточно', { cross: true });
        burst(event, ['💢']);
        wait = COOLDOWN_RAGE;
      } else {
        setFace('shy');
        hush();
        burst(event, ['❤️', '✨', '🍪']);
      }

      cooldownTimer = setTimeout(cooldown, wait);
    }

    if (!reduced) {
      setTimeout(blink, 1200 + Math.random() * 2000);
      scheduleIdle();
    }

    if (clickable) {
      host.addEventListener('click', poke);
      if (bubble) {
        hintTimer = setTimeout(() => {
          if (!everClicked) say('Кликни на меня', { hint: true });
        }, HINT_AFTER);
      }
    }

    return {
      host,
      figure,
      lookAt,
      setMood,
      setFace,
      say,
      hush,
      getMood: () => mood,
      getClicks: () => clicks,
    };
  }

  const chars = [
    createChar(document.getElementById('hero-char'), {
      clickable: true,
      speech: '#hero-speech',
    }),
    createChar(document.getElementById('form-char'), { clickable: false }),
  ].filter(Boolean);

  if (!coarse && !reduced) {
    window.addEventListener(
      'mousemove',
      (event) => {
        for (const char of chars) char.lookAt(event.clientX, event.clientY);
      },
      { passive: true },
    );
  }

  window.hrumChars = chars;
})();

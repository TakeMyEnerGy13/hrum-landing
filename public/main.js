/* ХРУМ — жизнь персонажа: смена настроений, слежение за курсором,
   моргание, реакция на тык. */

(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const template = document.getElementById('char-template');

  // Лица, между которыми существо переключается само, когда его не трогают.
  const IDLE_MOODS = ['idle', 'smile', 'hmm', 'silly'];
  const IDLE_MIN = 4500;
  const IDLE_MAX = 8500;

  // Сколько кликов подряд превращают смущение в раздражение,
  // и за какое время счётчик успокаивается.
  const RAGE_AT = 7;
  const RAGE_WINDOW = 2500;

  // Насколько далеко зрачок может уехать от центра белка: доля от свободного
  // места между краем зрачка и краем белка. Меньше 1, чтобы зрачок никогда
  // не касался края даже в крайнем положении.
  const TRAVEL = 0.86;

  // Дистанция в px, на которой взгляд выкручивается на максимум.
  const FULL_LOOK_AT = 240;

  function createChar(host, { clickable }) {
    if (!host || !template) return null;

    host.prepend(template.content.cloneNode(true));

    const figure = host.querySelector('.char-figure');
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
    let clicks = 0;
    let rageTimer = null;

    function setFace(next) {
      if (next === mood || !faces.has(next)) return;
      faces.get(mood).classList.remove('is-active');
      faces.get(next).classList.add('is-active');
      mood = next;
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

    // Задержать реакцию на экране, потом вернуться к спокойной ротации.
    function holdThenIdle(ms) {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        setFace('idle');
        scheduleIdle();
      }, ms);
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

      clicks += 1;
      clearTimeout(rageTimer);
      rageTimer = setTimeout(() => { clicks = 0; }, RAGE_WINDOW);

      if (clicks >= RAGE_AT) {
        setFace('annoyed');
        burst(event, ['💢', '😤']);
        holdThenIdle(2600);
      } else {
        setFace('shy');
        burst(event, ['❤️', '✨', '🍪']);
        holdThenIdle(1600);
      }
    }

    if (!reduced) {
      setTimeout(blink, 1200 + Math.random() * 2000);
      scheduleIdle();
    }

    if (clickable) {
      host.addEventListener('click', poke);
    }

    return { host, figure, lookAt, setMood, setFace, getMood: () => mood };
  }

  const chars = [
    createChar(document.getElementById('hero-char'), { clickable: true }),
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

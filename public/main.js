/* ХРУМ — жизнь персонажа: слежение за курсором, моргание, реакция на тык. */

(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  // Насколько далеко зрачок может уехать от центра белка: доля от свободного
  // места между краем зрачка и краем белка. Меньше 1, чтобы зрачок никогда
  // не касался края даже в крайнем положении.
  const TRAVEL = 0.86;

  // Дистанция в px, на которой взгляд выкручивается на максимум.
  const FULL_LOOK_AT = 240;

  function createChar(root) {
    if (!root) return null;

    const eyes = [...root.querySelectorAll('.eye')].map((eye) => ({
      el: eye,
      pupil: eye.querySelector('.pupil'),
      lid: eye.querySelector('.lid'),
    }));

    function lookAt(x, y) {
      for (const eye of eyes) {
        const box = eye.el.getBoundingClientRect();
        if (!box.width) continue;

        const pupilBox = eye.pupil.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;

        // Ход считается по каждой оси отдельно: белки у персонажа не круглые
        // и разного размера, общий радиус выпустил бы зрачок за край.
        const maxX = ((box.width - pupilBox.width) / 2) * TRAVEL;
        const maxY = ((box.height - pupilBox.height) / 2) * TRAVEL;

        const angle = Math.atan2(y - cy, x - cx);
        const reach = Math.min(Math.hypot(x - cx, y - cy) / FULL_LOOK_AT, 1);

        eye.pupil.style.transform =
          `translate(${Math.cos(angle) * maxX * reach}px, ` +
          `${Math.sin(angle) * maxY * reach}px)`;
      }
    }

    function setMood(mood) {
      root.classList.remove('is-eager', 'is-sad');
      if (mood === 'eager') root.classList.add('is-eager');
      if (mood === 'sad') root.classList.add('is-sad');
    }

    function blink() {
      for (const eye of eyes) {
        eye.lid.classList.add('is-blinking');
        setTimeout(() => eye.lid.classList.remove('is-blinking'), 150);
      }
      setTimeout(blink, 3000 + Math.random() * 4000);
    }

    function poke(event) {
      root.classList.remove('is-poked');
      void root.offsetWidth; // рестарт анимации
      root.classList.add('is-poked');

      const rect = root.getBoundingClientRect();
      const originX = event.clientX - rect.left;
      const originY = event.clientY - rect.top;

      for (let i = 0; i < 5; i++) {
        const particle = document.createElement('span');
        particle.className = 'particle';
        particle.textContent = ['❤️', '✨', '🍪'][i % 3];
        particle.style.left = `${originX}px`;
        particle.style.top = `${originY}px`;
        particle.style.setProperty('--dx', `${(Math.random() - 0.5) * 140}px`);
        particle.style.animationDelay = `${i * 40}ms`;
        root.appendChild(particle);
        setTimeout(() => particle.remove(), 1200);
      }
    }

    if (!reduced) {
      setTimeout(blink, 1200 + Math.random() * 2000);
      root.addEventListener('click', poke);
    }

    return { root, lookAt, setMood };
  }

  const chars = [
    createChar(document.getElementById('hero-char')),
    createChar(document.getElementById('form-char')),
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

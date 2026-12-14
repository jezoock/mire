// Site de Mire : aperçus des palettes et boutons « Copier ». La page reste lisible sans ce script.
{
  const picker = document.querySelector('.picker');
  const gallery = document.querySelector('.gallery');
  const figures = gallery ? [...gallery.querySelectorAll('figure')] : [];
  const buttons = picker ? [...picker.querySelectorAll('button')] : [];
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const mark = (index) => {
    buttons.forEach((button, i) => button.setAttribute('aria-current', String(i === index)));
  };

  // Faire défiler la galerie elle-même : scrollIntoView ferait aussi défiler la page.
  const show = (index) => {
    const figure = figures[index];
    if (!figure) return;
    gallery.scrollTo({ left: figure.offsetLeft - gallery.offsetLeft, behavior: calm ? 'auto' : 'smooth' });
    mark(index);
  };

  buttons.forEach((button, i) => button.addEventListener('click', () => show(i)));

  if (picker) {
    picker.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      const current = buttons.indexOf(document.activeElement);
      if (!step || current < 0) return;
      event.preventDefault();
      const next = (current + step + buttons.length) % buttons.length;
      buttons[next].focus();
      show(next);
    });
  }

  if (gallery) {
    gallery.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const current = Math.round(gallery.scrollLeft / gallery.clientWidth);
      show(Math.min(Math.max(current + step, 0), figures.length - 1));
    });
  }

  // Le bouton actif suit aussi le défilement au doigt ou à la souris.
  if (gallery && 'IntersectionObserver' in window) {
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) mark(figures.indexOf(entry.target));
      },
      { root: gallery, threshold: 0.6 },
    );
    figures.forEach((figure) => seen.observe(figure));
  }

  for (const copy of document.querySelectorAll('.copy')) {
    const label = copy.textContent;
    copy.addEventListener('click', async () => {
      const text = copy.parentElement.querySelector('pre').textContent;
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = copy.dataset.done;
        setTimeout(() => (copy.textContent = label), 1800);
      } catch {
        // Presse-papiers refusé : sélectionner le texte pour une copie à la main.
        const range = document.createRange();
        range.selectNodeContents(copy.parentElement.querySelector('pre'));
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    });
  }
}

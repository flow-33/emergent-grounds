/*
 * Line-drawn avatars, one per identity. 24 × 24, stroked in currentColor, so they take the
 * colour of the text around them. EG.avatar(slug) returns an <svg> element; add the class
 * "is-drawing" to draw its lines in.
 */
(function () {
  'use strict';

  const PATHS = {
    // three currents, the middle one longest
    'flowing-stream': [
      'M3 8c2.2-1.6 4.1-1.6 6 0s3.8 1.6 6 0 3.8-1.6 6 0',
      'M3 12.5c2.2-1.6 4.1-1.6 6 0s3.8 1.6 6 0 3.8-1.6 6 0',
      'M6 17c1.7-1.2 3.3-1.2 5 0s3.3 1.2 5 0'
    ],
    // an upright stone on the ground
    'standing-stone': [
      'M8.5 20.5 7.6 9.2C7.4 6 9.4 3.5 12.2 3.5s4.6 2.6 4.3 5.9l-1 11.1',
      'M3.5 20.5h17',
      'M10.5 9.5c.6-1 1.6-1.6 2.6-1.4'
    ],
    // a drop of dew above the horizon
    'morning-dew': [
      'M12 3.5c2.8 3.6 4.8 6.6 4.8 9.1a4.8 4.8 0 0 1-9.6 0c0-2.5 2-5.5 4.8-9.1Z',
      'M10 13.5c.2 1 .9 1.8 1.9 2.1',
      'M3.5 20.5h17'
    ],
    // a broad crown on a short trunk, roots spreading
    'ancient-oak': [
      'M12 14.5c-4.6 0-7.5-2.2-7.5-5.2 0-2.6 2.1-4.3 4.2-4.1C9.5 3.9 10.6 3.2 12 3.2s2.5.7 3.3 2c2.1-.2 4.2 1.5 4.2 4.1 0 3-2.9 5.2-7.5 5.2Z',
      'M12 14.5v5.5',
      'M8.5 20.5c1.4-.2 2.6-.8 3.5-1.8.9 1 2.1 1.6 3.5 1.8'
    ],
    // three strokes of wind, curling at the end
    'gentle-breeze': [
      'M3.5 9h10.2a2.6 2.6 0 1 0-2.5-3.2',
      'M3.5 13h14a2.8 2.8 0 1 1-2.7 3.5',
      'M3.5 17h6'
    ],
    // two peaks, the near one snow-lined
    'steady-mountain': [
      'M2.5 19.5 9.2 7.5l4 7',
      'M8.5 19.5 15 9l6.5 10.5Z',
      'M12.6 12.8l1.3 1.2 1.1-1.3 1.1 1.3 1.3-1.2'
    ],
    // mist lifting off water in uneven bands
    'rising-mist': [
      'M4 8.5h9.5M16 8.5h4',
      'M3 12.5h4.5M10 12.5h11',
      'M5 16.5h11.5M19 16.5h1.5',
      'M8 20.5h8'
    ],
    // a few blades of grass and a flower in a field
    'quiet-meadow': [
      'M3.5 20.5h17',
      'M7 20.5c-.4-3-1.4-5.2-3-6.8M9 20.5c0-3.8.7-6.6 2-8.5M14.5 20.5c.3-2.6 1.4-4.6 3.2-6',
      'M17 20.5V10.5',
      'M17 10.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z'
    ],
    // a fox's head, ears up, nose down
    'curious-fox': [
      'M5 4.5 7.8 10M19 4.5 16.2 10',
      'M5 4.5c-.6 4.6.6 8.4 3.6 11.1L12 19.5l3.4-3.9c3-2.7 4.2-6.5 3.6-11.1L15 8.5H9Z',
      'M9.6 12.3h.01M14.4 12.3h.01'
    ],
    // the curve of a brook between two banks, a stone in it
    'listening-brook': [
      'M5 3.5c3 3 3 5.5 0 8.5s-3 5.5 0 8.5',
      'M15 3.5c3 3 3 5.5 0 8.5s-3 5.5 0 8.5',
      'M10 9.5c1.2-.8 2.3-.8 3.5 0M9.5 15c1.2-.8 2.3-.8 3.5 0'
    ],
    // a crescent moon with a small star
    'patient-moon': [
      'M15.5 19.8A8.2 8.2 0 0 1 11.8 4.2a6.6 6.6 0 1 0 8.5 9.2 8.2 8.2 0 0 1-4.8 6.4Z',
      'M6 5v2.4M4.8 6.2h2.4'
    ],
    // a cloud and the path it has travelled
    'wandering-cloud': [
      'M7.5 15.5h10a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.5.9A3.1 3.1 0 0 0 7.5 15.5Z',
      'M3.5 19.5h2M8 19.5h2M12.5 19.5h2'
    ]
  };

  const NS = 'http://www.w3.org/2000/svg';

  function avatar(slug, { size = 24, label } = {}) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', size >= 32 ? '1' : '1.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('class', 'avatar');
    if (label) {
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', label);
    } else {
      svg.setAttribute('aria-hidden', 'true');
    }
    (PATHS[slug] || PATHS['wandering-cloud']).forEach((d, i) => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('pathLength', '1');
      path.style.setProperty('--i', String(i));
      svg.appendChild(path);
    });
    return svg;
  }

  window.EG = window.EG || {};
  window.EG.avatar = avatar;
  window.EG.AVATARS = Object.keys(PATHS);
})();

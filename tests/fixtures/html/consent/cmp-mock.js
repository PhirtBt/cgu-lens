/*
 * Comportement minimal des plateformes de consentement simulées par les maquettes de test :
 * - attache les Shadow DOM décrits par <template data-shadow-mode="open|closed">, comme le
 *   font les CMP qui créent leur interface par script ;
 * - fait basculer aria-checked des interrupteurs [role=switch] et [role=checkbox] au clic ;
 * - simule des cases « contrôlées » par un framework :
 *   data-controlled="click" : l'état interne suit l'événement click (comportement de React) ;
 *   data-controlled="refuse" : la page recoche toujours la case.
 * Aucune requête réseau, aucune dépendance.
 */
(function () {
  'use strict';

  var handled = new WeakSet();
  var state = new Map();
  var shadowRoots = new WeakMap();

  function onClick(event) {
    if (handled.has(event)) return;
    var target = event.composedPath()[0];
    if (!target || target.nodeType !== 1) return;
    var toggle = target.closest('[role="switch"], [role="checkbox"]');
    if (!toggle || toggle.tagName === 'INPUT') return;
    handled.add(event);
    if (toggle.getAttribute('aria-disabled') === 'true') return;
    var checked = toggle.getAttribute('aria-checked') === 'true';
    toggle.setAttribute('aria-checked', checked ? 'false' : 'true');
  }

  function setupControlled(root) {
    root.querySelectorAll('input[data-controlled]').forEach(function (input) {
      var key = input.id || input.name;
      var mode = input.getAttribute('data-controlled');
      state.set(key, input.checked);
      input.addEventListener('click', function () {
        if (mode === 'click') state.set(key, input.checked);
      });
      function restore() {
        setTimeout(function () {
          input.checked = mode === 'refuse' ? true : state.get(key);
        }, 0);
      }
      input.addEventListener('input', restore);
      input.addEventListener('change', restore);
    });
  }

  document.querySelectorAll('template[data-shadow-mode]').forEach(function (template) {
    var host = template.parentElement;
    if (!host) return;
    var mode = template.getAttribute('data-shadow-mode') === 'closed' ? 'closed' : 'open';
    var root = host.attachShadow({ mode: mode });
    root.append(template.content.cloneNode(true));
    template.remove();
    shadowRoots.set(host, root);
    root.addEventListener('click', onClick);
    setupControlled(root);
  });
  document.addEventListener('click', onClick);
  setupControlled(document);

  window.__cmpMock = {
    state: function (key) {
      return state.get(key);
    },
    shadowRootOf: function (host) {
      return shadowRoots.get(host) || null;
    },
  };
})();

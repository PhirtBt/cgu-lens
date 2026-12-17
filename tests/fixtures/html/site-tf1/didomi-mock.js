/*
 * Comportement du bandeau de la maquette TF1+ (écrit pour le test, aucun code de CMP copié) :
 * - « TOUT REFUSER » enregistre un refus (cookie et stockage local), ferme le bandeau et rend
 *   la page utilisable ;
 * - « TOUT ACCEPTER » enregistre une acceptation, que les tests vérifient comme jamais cliquée ;
 * - « PARAMÉTRER VOS CHOIX » ouvre le second niveau, sans rien enregistrer ;
 * - un choix déjà enregistré masque le bandeau au chargement suivant ;
 * - comme la vraie CMP, l'hôte « #didomi-host » reste dans la page, vide, après le choix.
 * Aucune requête réseau.
 */
(function () {
  'use strict';

  var host = document.getElementById('didomi-host');
  if (!host) return;

  function close() {
    while (host.firstChild) host.firstChild.remove();
    document.body.classList.remove('didomi-popup-open');
  }

  function remember(choice) {
    document.cookie = 'didomi_token=' + choice + '; path=/; max-age=31536000; SameSite=Lax';
    try {
      localStorage.setItem('euconsent-v2', choice === 'refus' ? 'CQ-refus' : 'CQ-accord');
    } catch {
      // Stockage indisponible : le cookie suffit.
    }
    window.__tf1Choice = choice;
  }

  if (/(?:^|;\s*)didomi_token=/.test(document.cookie)) {
    close();
    return;
  }

  var refuse = document.getElementById('didomi-notice-disagree-button');
  var accept = document.getElementById('didomi-notice-agree-button');
  var settings = document.getElementById('didomi-notice-learn-more-button');
  var popup = host.querySelector('.didomi-popup-container');
  var save = host.querySelector('.didomi-components-button--save');

  if (refuse)
    refuse.addEventListener('click', function () {
      remember('refus');
      close();
    });
  if (accept)
    accept.addEventListener('click', function () {
      remember('accord');
      close();
    });
  if (settings && popup)
    settings.addEventListener('click', function () {
      popup.hidden = false;
    });
  if (save)
    save.addEventListener('click', function () {
      remember('selection');
      close();
    });
})();

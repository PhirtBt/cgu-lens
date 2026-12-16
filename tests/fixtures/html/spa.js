// Simule une application monopage : le lien « CGU » change l'URL sans recharger la page,
// puis le contenu arrive un peu plus tard, comme après une réponse réseau.
function render() {
  const app = document.getElementById('app');
  const template = document.getElementById('cgu-template');
  if (!app || !(template instanceof HTMLTemplateElement)) return;
  if (location.pathname === '/app/cgu') {
    setTimeout(() => {
      app.replaceChildren(template.content.cloneNode(true));
    }, 300);
  }
}

document.getElementById('spa-cgu-link')?.addEventListener('click', (event) => {
  event.preventDefault();
  history.pushState({}, '', '/app/cgu');
  render();
});
window.addEventListener('popstate', render);
